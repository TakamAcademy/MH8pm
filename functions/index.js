const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const admin = require("firebase-admin");

admin.initializeApp();
const db = admin.firestore();
const auth = admin.auth();
const FieldValue = admin.firestore.FieldValue;

// Store BOOTSTRAP_SECRET in Firebase Secret Manager (NEVER in frontend code)
// Set via: firebase functions:secrets:set BOOTSTRAP_SECRET
const BOOTSTRAP_SECRET = defineSecret("BOOTSTRAP_SECRET");

const VALID_ROLES = [
  "admin",
  "teacher",
  "accountant",
  "guardian",
  "mushrif",
  "gatekeeper",
];

const VALID_ACCOUNT_STATUSES = ["pending", "active", "suspended", "disabled"];

/**
 * Append-only audit log writer (Admin SDK).
 */
async function writeAuditLog({
  institutionId,
  actorUid,
  actorRole,
  action,
  entityCollection,
  entityId,
  summary,
  before = null,
  after = null,
}) {
  await db.collection("audit_logs").add({
    institutionId: institutionId || "GLOBAL",
    actorUid,
    actorRole,
    action,
    entityCollection,
    entityId: entityId || null,
    summary,
    before,
    after,
    status: "logged",
    isDeleted: false,
    createdAt: FieldValue.serverTimestamp(),
    createdBy: actorUid,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: actorUid,
  });
}

function assertAdmin(request, targetInstitutionId) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Authentication required.");
  }
  const token = request.auth.token;
  if (token.accountStatus !== "active") {
    throw new HttpsError("permission-denied", "Account is not active.");
  }
  if (token.role === "super_admin") return;
  if (
    token.role === "admin" &&
    token.institutionId &&
    token.institutionId === targetInstitutionId
  ) {
    return;
  }
  throw new HttpsError("permission-denied", "Admin privileges required.");
}

/**
 * 1. One-time Super Admin Bootstrap
 * Locks permanently in system_bootstrap/lock after first successful execution.
 * Normal registration can NEVER elevate to admin/super_admin.
 */
exports.bootstrapSuperAdmin = onCall(
  { secrets: [BOOTSTRAP_SECRET] },
  async (request) => {
    const {
      bootstrapKey,
      email,
      password,
      displayName,
      institutionId,
      institutionName,
    } = request.data || {};

    if (!bootstrapKey || bootstrapKey !== BOOTSTRAP_SECRET.value()) {
      throw new HttpsError("permission-denied", "Invalid bootstrap secret.");
    }
    if (!email || !password || !displayName || !institutionId || !institutionName) {
      throw new HttpsError("invalid-argument", "Missing required bootstrap fields.");
    }

    const lockRef = db.collection("system_bootstrap").doc("lock");
    await db.runTransaction(async (tx) => {
      const lockSnap = await tx.get(lockRef);
      if (lockSnap.exists && lockSnap.data().locked === true) {
        throw new HttpsError(
          "already-exists",
          "Super Admin bootstrap has already been completed and is locked."
        );
      }

      const instRef = db.collection("institutions").doc(institutionId);
      tx.set(instRef, {
        institutionId,
        name: institutionName,
        status: "active",
        isDeleted: false,
        createdAt: FieldValue.serverTimestamp(),
        createdBy: "system_bootstrap",
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: "system_bootstrap",
      });

      tx.set(lockRef, {
        locked: true,
        institutionId,
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    const userRecord = await auth.createUser({
      email,
      password,
      displayName,
      emailVerified: true,
    });

    await auth.setCustomUserClaims(userRecord.uid, {
      role: "super_admin",
      institutionId,
      accountStatus: "active",
      assignedClassIds: [],
      linkedStudentIds: [],
    });

    await db.collection("users").doc(userRecord.uid).set({
      uid: userRecord.uid,
      email,
      displayName,
      role: "super_admin",
      institutionId,
      assignedClassIds: [],
      linkedStudentIds: [],
      status: "active",
      isDeleted: false,
      createdAt: FieldValue.serverTimestamp(),
      createdBy: userRecord.uid,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: userRecord.uid,
    });

    await writeAuditLog({
      institutionId,
      actorUid: userRecord.uid,
      actorRole: "super_admin",
      action: "BOOTSTRAP_SUPER_ADMIN",
      entityCollection: "users",
      entityId: userRecord.uid,
      summary: `Initial Super Admin created for institution ${institutionId}`,
    });

    return { ok: true, uid: userRecord.uid, institutionId };
  }
);

/**
 * 2. Admin Created Account (Auth + Firestore + Reset/Invite Link)
 */
exports.createManagedUser = onCall(async (request) => {
  const {
    email,
    displayName,
    phone = "",
    role,
    institutionId,
    assignedClassIds = [],
    linkedStudentIds = [],
    tempPassword,
  } = request.data || {};

  assertAdmin(request, institutionId);

  if (!email || !displayName || !VALID_ROLES.includes(role)) {
    throw new HttpsError("invalid-argument", "Invalid email, name, or role.");
  }

  const userRecord = await auth.createUser({
    email,
    displayName,
    ...(tempPassword ? { password: tempPassword } : {}),
  });

  const claims = {
    role,
    institutionId,
    accountStatus: "active",
    assignedClassIds: Array.isArray(assignedClassIds) ? assignedClassIds : [],
    linkedStudentIds: Array.isArray(linkedStudentIds) ? linkedStudentIds : [],
  };

  await auth.setCustomUserClaims(userRecord.uid, claims);

  const userData = {
    uid: userRecord.uid,
    email,
    displayName,
    phone,
    role,
    institutionId,
    assignedClassIds: claims.assignedClassIds,
    linkedStudentIds: claims.linkedStudentIds,
    status: "active",
    isDeleted: false,
    createdAt: FieldValue.serverTimestamp(),
    createdBy: request.auth.uid,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: request.auth.uid,
  };

  await db.collection("users").doc(userRecord.uid).set(userData);

  const passwordResetLink = await auth.generatePasswordResetLink(email);

  await writeAuditLog({
    institutionId,
    actorUid: request.auth.uid,
    actorRole: request.auth.token.role,
    action: "CREATE_MANAGED_USER",
    entityCollection: "users",
    entityId: userRecord.uid,
    summary: `Admin created ${role} account for ${email}`,
    after: { role, status: "active", email },
  });

  return {
    ok: true,
    uid: userRecord.uid,
    passwordResetLink,
  };
});

/**
 * 3. Approve Pending Self-Registered User
 */
exports.approvePendingUser = onCall(async (request) => {
  const {
    targetUid,
    institutionId,
    role,
    assignedClassIds = [],
    linkedStudentIds = [],
  } = request.data || {};

  assertAdmin(request, institutionId);

  if (!targetUid || !VALID_ROLES.includes(role)) {
    throw new HttpsError("invalid-argument", "Invalid targetUid or role.");
  }

  const userRef = db.collection("users").doc(targetUid);
  const snap = await userRef.get();
  if (!snap.exists) {
    throw new HttpsError("not-found", "User profile not found.");
  }
  const before = snap.data();
  if (before.institutionId !== institutionId) {
    throw new HttpsError("permission-denied", "Institution mismatch.");
  }

  await auth.setCustomUserClaims(targetUid, {
    role,
    institutionId,
    accountStatus: "active",
    assignedClassIds,
    linkedStudentIds,
  });

  await auth.updateUser(targetUid, { disabled: false });

  await userRef.update({
    role,
    status: "active",
    assignedClassIds,
    linkedStudentIds,
    approvedBy: request.auth.uid,
    approvedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: request.auth.uid,
  });

  await writeAuditLog({
    institutionId,
    actorUid: request.auth.uid,
    actorRole: request.auth.token.role,
    action: "APPROVE_USER",
    entityCollection: "users",
    entityId: targetUid,
    summary: `Approved pending user ${before.email} as ${role}`,
    before: { role: before.role, status: before.status },
    after: { role, status: "active" },
  });

  return { ok: true, uid: targetUid, role, status: "active" };
});

/**
 * 4. Admin Update User Role / Status (Active, Suspended, Disabled)
 */
exports.updateUserRoleAndStatus = onCall(async (request) => {
  const {
    targetUid,
    institutionId,
    role,
    status,
    assignedClassIds,
    linkedStudentIds,
  } = request.data || {};

  assertAdmin(request, institutionId);

  if (!targetUid) {
    throw new HttpsError("invalid-argument", "targetUid is required.");
  }
  if (role && !VALID_ROLES.includes(role)) {
    throw new HttpsError("invalid-argument", "Invalid role.");
  }
  if (status && !VALID_ACCOUNT_STATUSES.includes(status)) {
    throw new HttpsError("invalid-argument", "Invalid account status.");
  }

  const userRef = db.collection("users").doc(targetUid);
  const snap = await userRef.get();
  if (!snap.exists) {
    throw new HttpsError("not-found", "User profile not found.");
  }
  const before = snap.data();
  if (before.institutionId !== institutionId) {
    throw new HttpsError("permission-denied", "Institution mismatch.");
  }

  const nextRole = role || before.role;
  const nextStatus = status || before.status;
  const nextClasses = Array.isArray(assignedClassIds)
    ? assignedClassIds
    : before.assignedClassIds || [];
  const nextStudents = Array.isArray(linkedStudentIds)
    ? linkedStudentIds
    : before.linkedStudentIds || [];

  await auth.setCustomUserClaims(targetUid, {
    role: nextRole,
    institutionId,
    accountStatus: nextStatus,
    assignedClassIds: nextClasses,
    linkedStudentIds: nextStudents,
  });

  await auth.updateUser(targetUid, {
    disabled: nextStatus === "disabled" || nextStatus === "suspended",
  });

  await userRef.update({
    role: nextRole,
    status: nextStatus,
    assignedClassIds: nextClasses,
    linkedStudentIds: nextStudents,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: request.auth.uid,
  });

  await writeAuditLog({
    institutionId,
    actorUid: request.auth.uid,
    actorRole: request.auth.token.role,
    action: "UPDATE_USER_ROLE_STATUS",
    entityCollection: "users",
    entityId: targetUid,
    summary: `Updated user ${before.email}: role=${nextRole}, status=${nextStatus}`,
    before: { role: before.role, status: before.status },
    after: { role: nextRole, status: nextStatus },
  });

  return { ok: true, uid: targetUid, role: nextRole, status: nextStatus };
});

/**
 * 5. Atomic Financial Payment Transaction
 * Guarantees no duplicate receipt / stale invoice balance.
 */
exports.recordFinancialPayment = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Authentication required.");
  }
  const { role, institutionId, accountStatus } = request.auth.token;
  if (
    accountStatus !== "active" ||
    !["accountant", "admin", "super_admin"].includes(role)
  ) {
    throw new HttpsError("permission-denied", "Accountant or Admin required.");
  }

  const { invoiceId, amount, paymentMethod, transactionRef, idempotencyKey } =
    request.data || {};
  const numericAmount = Number(amount);

  if (!invoiceId || !Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw new HttpsError("invalid-argument", "Invalid invoiceId or amount.");
  }
  if (!idempotencyKey) {
    throw new HttpsError("invalid-argument", "idempotencyKey is required.");
  }

  const paymentRef = db.collection("payments").doc(idempotencyKey);
  const invoiceRef = db.collection("invoices").doc(invoiceId);
  const counterRef = db
    .collection("institutions")
    .doc(institutionId)
    .collection("counters")
    .doc("receipts");

  const result = await db.runTransaction(async (tx) => {
    const existingPay = await tx.get(paymentRef);
    if (existingPay.exists) {
      return { duplicate: true, paymentId: paymentRef.id, receiptNo: existingPay.data().receiptNo };
    }

    const invSnap = await tx.get(invoiceRef);
    if (!invSnap.exists) {
      throw new HttpsError("not-found", "Invoice not found.");
    }
    const invoice = invSnap.data();
    if (invoice.institutionId !== institutionId) {
      throw new HttpsError("permission-denied", "Institution mismatch.");
    }

    const counterSnap = await tx.get(counterRef);
    const nextSeq = (counterSnap.exists ? counterSnap.data().value || 1000 : 1000) + 1;
    const receiptNo = `RCP-${nextSeq}`;

    const newPaidAmount = Number(invoice.paidAmount || 0) + numericAmount;
    const totalAmount = Number(invoice.totalAmount || 0);
    const nextStatus = newPaidAmount >= totalAmount ? "paid" : "partial";

    tx.set(counterRef, { value: nextSeq }, { merge: true });
    tx.set(paymentRef, {
      institutionId,
      invoiceId,
      studentId: invoice.studentId,
      receiptNo,
      amount: numericAmount,
      paymentMethod: paymentMethod || "cash",
      transactionRef: transactionRef || null,
      paidAt: FieldValue.serverTimestamp(),
      status: "completed",
      isDeleted: false,
      createdAt: FieldValue.serverTimestamp(),
      createdBy: request.auth.uid,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: request.auth.uid,
    });

    tx.update(invoiceRef, {
      paidAmount: newPaidAmount,
      dueAmount: Math.max(0, totalAmount - newPaidAmount),
      status: nextStatus,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: request.auth.uid,
    });

    return { duplicate: false, paymentId: paymentRef.id, receiptNo, nextStatus };
  });

  if (!result.duplicate) {
    await writeAuditLog({
      institutionId,
      actorUid: request.auth.uid,
      actorRole: role,
      action: "RECORD_PAYMENT",
      entityCollection: "payments",
      entityId: result.paymentId,
      summary: `Recorded payment ${numericAmount} for invoice ${invoiceId} (${result.receiptNo})`,
      after: { receiptNo: result.receiptNo, amount: numericAmount, invoiceId },
    });
  }

  return { ok: true, ...result };
});


/**
 * Phase 10: Super Admin-only Visual System Builder Publish Function.
 * Creates an immutable snapshot in published_versions and writes an audit_logs entry.
 */
exports.publishBuilderConfig = functions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.role !== "super_admin") {
    throw new functions.https.HttpsError("permission-denied", "Only Super Admin can publish Developer Mode configurations.");
  }
  const instId = context.auth.token.institutionId;
  const allowedCols = [
    "module_configs",
    "form_schemas",
    "page_layouts",
    "menu_configs",
    "permission_configs",
    "workflow_configs",
    "notification_configs",
  ];
  const { colName, docId, changeSummary } = data || {};
  if (!instId || !allowedCols.includes(colName) || !docId) {
    throw new functions.https.HttpsError("invalid-argument", "Invalid collection or document ID.");
  }
  const ref = db.collection(colName).doc(docId);
  const snap = await ref.get();
  if (!snap.exists || snap.data().institutionId !== instId) {
    throw new functions.https.HttpsError("not-found", "Configuration not found in institution.");
  }
  const cur = snap.data();
  const nextVersion = Number(cur.versionNumber || 1) + (cur.status === "published" ? 1 : 0);

  await ref.update({
    status: "published",
    versionNumber: nextVersion,
    publishedBy: context.auth.uid,
    publishedAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedBy: context.auth.uid,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  const vRef = await db.collection("published_versions").add({
    institutionId: instId,
    configurationId: cur.configurationId || docId,
    schemaVersion: cur.schemaVersion || 1,
    targetCollection: colName,
    targetDocId: docId,
    versionNumber: nextVersion,
    changeSummary: String(changeSummary || "Published via Cloud Function").trim(),
    snapshotJson: JSON.stringify({ ...cur, status: "published", versionNumber: nextVersion }),
    publishedBy: context.auth.uid,
    publishedAt: admin.firestore.FieldValue.serverTimestamp(),
    status: "published",
    createdBy: context.auth.uid,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedBy: context.auth.uid,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  await db.collection("audit_logs").add({
    institutionId: instId,
    actorUid: context.auth.uid,
    actorRole: "super_admin",
    action: "dev_config_published_server",
    targetCollection: colName,
    targetId: docId,
    details: { versionNumber: nextVersion, versionRecordId: vRef.id },
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  return { ok: true, versionNumber: nextVersion, versionRecordId: vRef.id };
});

// ============================================================================
// PHASE 14 — Cost-Controlled Idempotent Automation Cloud Functions (Max 2)
// Strictly NO auto-payment, NO auto-transfer, NO unapproved result publish.
// ============================================================================
const ALLOWED_SAFE_ACTIONS = new Set([
  "prepare_student_id",
  "queue_notification",
  "queue_reminder",
  "queue_alert",
  "generate_summary",
  "generate_report",
  "prepare_promotion_list",
  "prepare_fee_ledger",
  "prepare_salary_draft",
  "prepare_result_draft",
]);

exports.runAutomationJob = functions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError("unauthenticated", "Authentication required.");
  }
  const uid = context.auth.uid;
  const userSnap = await db.collection("users").doc(uid).get();
  if (!userSnap.exists) {
    throw new functions.https.HttpsError("permission-denied", "User profile not found.");
  }
  const user = userSnap.data();
  if (!["super_admin", "admin"].includes(user.role) || user.accountStatus !== "active") {
    throw new functions.https.HttpsError("permission-denied", "Only active Admin/Super Admin can run automations.");
  }

  const automationId = String(data?.automationId || "").trim();
  const dateBucket = String(data?.dateBucket || new Date().toISOString().slice(0, 10)).replace(/[^a-zA-Z0-9_-]/g, "_");
  const entityId = String(data?.entityId || "manual").replace(/[^a-zA-Z0-9_-]/g, "_");
  const retryOfId = data?.retryOfId ? String(data.retryOfId) : null;
  if (!automationId) {
    throw new functions.https.HttpsError("invalid-argument", "automationId is required.");
  }

  const autoRef = db.collection("automations").doc(automationId);
  const autoSnap = await autoRef.get();
  if (!autoSnap.exists || autoSnap.data().institutionId !== user.institutionId) {
    throw new functions.https.HttpsError("not-found", "Automation rule not found.");
  }
  const rule = autoSnap.data();
  if (!ALLOWED_SAFE_ACTIONS.has(rule.actionTemplate)) {
    throw new functions.https.HttpsError("failed-precondition", "Disallowed action template.");
  }

  const idemKey = retryOfId
    ? `${automationId}__retry__${Date.now()}`
    : `${automationId}__${String(rule.triggerEvent || "manual").replace(/[^a-zA-Z0-9_-]/g, "_")}__${dateBucket}__${entityId}`;
  const execRef = db.collection("automation_executions").doc(idemKey);

  return db.runTransaction(async (tx) => {
    const existing = await tx.get(execRef);
    if (existing.exists && !retryOfId) {
      return { status: "duplicate_skipped", idempotencyKey: idemKey, message: "Duplicate execution prevented." };
    }
    tx.set(execRef, {
      institutionId: user.institutionId,
      automationId,
      actionTemplate: rule.actionTemplate,
      requiresApproval: Boolean(rule.requiresApproval),
      status: rule.requiresApproval ? "pending" : "success",
      message: rule.requiresApproval
        ? "Prepared safely — awaiting authorized Admin/Accountant approval."
        : "Prepared safely by approved server-side template.",
      retryOfId,
      executedBy: uid,
      executedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    tx.update(autoRef, {
      executionCount: admin.firestore.FieldValue.increment(1),
      lastExecutedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    tx.set(db.collection("audit_logs").doc(), {
      institutionId: user.institutionId,
      actorUid: uid,
      action: retryOfId ? "automation.retried" : "automation.executed",
      targetCollection: "automation_executions",
      targetId: idemKey,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return { status: rule.requiresApproval ? "pending" : "success", idempotencyKey: idemKey };
  });
});

exports.scheduledDailyAutomationSweep = functions.pubsub
  .schedule("0 6 * * *")
  .timeZone("Asia/Dhaka")
  .onRun(async () => {
    const dayKey = new Date().toISOString().slice(0, 10);
    const snap = await db.collection("automations")
      .where("status", "==", "active")
      .where("schedule", "==", "daily")
      .limit(50)
      .get();

    const batch = db.batch();
    let queued = 0;
    for (const docSnap of snap.docs) {
      const rule = docSnap.data();
      if (!ALLOWED_SAFE_ACTIONS.has(rule.actionTemplate)) continue;
      const idemKey = `${docSnap.id}__daily__${dayKey}`;
      const execRef = db.collection("automation_executions").doc(idemKey);
      batch.set(execRef, {
        institutionId: rule.institutionId,
        automationId: docSnap.id,
        actionTemplate: rule.actionTemplate,
        requiresApproval: Boolean(rule.requiresApproval),
        status: "pending",
        message: "Queued by daily sweep (no financial/approval side effects).",
        executedBy: "scheduler",
        executedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: false });
      queued += 1;
    }
    if (queued > 0) await batch.commit().catch(() => {});
    return null;
  });
