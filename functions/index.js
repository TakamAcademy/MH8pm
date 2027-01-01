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
  "developer",
  "president",
  "secretary",
  "treasurer",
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
  if (token.role === "developer" || token.role === "super_admin") return;
  if (
    token.role === "admin" &&
    token.institutionId &&
    token.institutionId === targetInstitutionId
  ) {
    return;
  }
  throw new HttpsError("permission-denied", "Admin privileges required.");
}

function assertCanAssignRole(request, role) {
  const actorRole = request.auth?.token?.role;
  const restrictedRoles = ["developer", "president", "secretary", "treasurer"];
  if (restrictedRoles.includes(role) && !["developer", "super_admin"].includes(actorRole)) {
    throw new HttpsError("permission-denied", "Only Developer can assign Developer or leadership roles.");
  }
}

/**
 * 1. One-time Developer Bootstrap
 * Locks permanently in system_bootstrap/lock after first successful execution.
 * Normal registration can NEVER elevate to privileged roles (developer, leadership, or admin).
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
          "Developer bootstrap has already been completed and is locked."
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
      role: "developer",
      institutionId,
      accountStatus: "active",
      assignedClassIds: [],
      linkedStudentIds: [],
    });

    await db.collection("users").doc(userRecord.uid).set({
      uid: userRecord.uid,
      email,
      displayName,
      role: "developer",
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
      actorRole: "developer",
      action: "BOOTSTRAP_DEVELOPER",
      entityCollection: "users",
      entityId: userRecord.uid,
      summary: `Initial Developer created for institution ${institutionId}`,
    });

    return { ok: true, uid: userRecord.uid, institutionId };
  }
);

/**
 * One-time self-migration for the existing bootstrap Super Admin account.
 * Requires a fresh authenticated token and changes only the caller's own role.
 */
exports.migrateSuperAdminToDeveloper = onCall(async (request) => {
  if (!request.auth || request.auth.token.role !== "super_admin" || request.auth.token.accountStatus !== "active") {
    throw new HttpsError("permission-denied", "Only the active legacy Super Admin can migrate its own account.");
  }
  const uid = request.auth.uid;
  const institutionId = request.auth.token.institutionId;
  if (!institutionId) throw new HttpsError("failed-precondition", "Institution ID missing.");
  const userRef = db.collection("users").doc(uid);
  const snap = await userRef.get();
  if (!snap.exists || snap.data().role !== "super_admin") {
    throw new HttpsError("failed-precondition", "Legacy Super Admin profile not found.");
  }
  await auth.setCustomUserClaims(uid, {
    role: "developer",
    institutionId,
    accountStatus: "active",
    assignedClassIds: request.auth.token.assignedClassIds || [],
    linkedStudentIds: request.auth.token.linkedStudentIds || [],
  });
  await userRef.update({
    role: "developer",
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: uid,
    migratedFromRole: "super_admin",
  });
  await writeAuditLog({
    institutionId, actorUid: uid, actorRole: "developer",
    action: "MIGRATE_SUPER_ADMIN_TO_DEVELOPER",
    entityCollection: "users", entityId: uid,
    summary: "Legacy Super Admin migrated to Developer role.",
    before: { role: "super_admin" }, after: { role: "developer" },
  });
  return { ok: true, uid, role: "developer", message: "Sign out and sign in again to refresh access." };
});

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
  assertCanAssignRole(request, role);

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
  assertCanAssignRole(request, role);

  const userRef = db.collection("users").doc(targetUid);
  const snap = await userRef.get();
  if (!snap.exists) {
    throw new HttpsError("not-found", "User profile not found.");
  }
  const before = snap.data();
  if (before.institutionId !== institutionId) {
    throw new HttpsError("permission-denied", "Institution mismatch.");
  }
  if (before.role === "developer" && request.auth.token.role !== "developer") {
    throw new HttpsError("permission-denied", "Only Developer can manage a Developer account.");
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
  if (role) assertCanAssignRole(request, role);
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
  if (before.role === "developer" && request.auth.token.role !== "developer") {
    throw new HttpsError("permission-denied", "Only Developer can manage a Developer account.");
  }

  const nextRole = role || before.role;
  const nextStatus = status || before.status;
  if (targetUid === request.auth.uid && (nextRole !== "developer" || nextStatus !== "active")) {
    throw new HttpsError("failed-precondition", "Developer cannot demote or disable their own account.");
  }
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
    !["accountant", "admin", "developer", "super_admin", "treasurer"].includes(role)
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
  const masterRef = db.collection("master_accounts").doc(institutionId);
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
    const masterSnap = await tx.get(masterRef);
    const nextSeq = (counterSnap.exists ? counterSnap.data().value || 1000 : 1000) + 1;
    const receiptNo = `RCP-${nextSeq}`;

    const newPaidAmount = Number(invoice.paidAmount || 0) + numericAmount;
    const totalAmount = Number(invoice.totalAmount || 0);
    const nextStatus = newPaidAmount >= totalAmount ? "paid" : "partial";

    const creditedPaisa = Math.round(numericAmount * 100);
    const masterLedgerRef = db.collection("master_ledger").doc();
    tx.set(counterRef, { value: nextSeq }, { merge: true });
    tx.set(masterRef, {institutionId, balancePaisa:Number(masterSnap.exists ? masterSnap.data().balancePaisa || 0 : 0)+creditedPaisa, currency:"BDT", updatedAt:FieldValue.serverTimestamp(), updatedBy:request.auth.uid}, {merge:true});
    tx.set(masterLedgerRef, {institutionId,type:"student_fee",direction:"credit",amountPaisa:creditedPaisa,amount:creditedPaisa/100,fund:"general",referenceId:paymentRef.id,invoiceId,receiptNo,createdAt:FieldValue.serverTimestamp(),createdBy:request.auth.uid,actorRole:role,status:"posted"});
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
 * Governance Finance: approval workflows + central master account.
 * All balance mutations are server-side transactions; clients cannot deduct funds directly.
 */
exports.governanceFinanceAction = onCall(async (request) => {
  if (!request.auth || request.auth.token.accountStatus !== "active") {
    throw new HttpsError("unauthenticated", "সক্রিয় অ্যাকাউন্টে লগইন করুন।");
  }
  const { role, institutionId } = request.auth.token;
  const uid = request.auth.uid;
  if (!institutionId) throw new HttpsError("failed-precondition", "প্রতিষ্ঠান নির্ধারিত নয়।");
  const data = request.data || {};
  const action = String(data.action || "");
  const allowedRoles = ["developer", "super_admin", "admin", "accountant", "president", "secretary", "treasurer", "teacher", "mushrif", "mushref", "gatekeeper", "guardian"];
  if (!allowedRoles.includes(role)) throw new HttpsError("permission-denied", "এই কাজের অনুমতি নেই।");

  const instRef = db.collection("institutions").doc(institutionId);
  const masterRef = db.collection("master_accounts").doc(institutionId);
  const audit = async (act, col, id, summary) => writeAuditLog({institutionId, actorUid:uid, actorRole:role, action:act, entityCollection:col, entityId:id, summary});
  const cleanText = (v, max=500) => String(v || "").trim().slice(0,max);
  const amountPaisa = (v) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0 || n > 1000000000) throw new HttpsError("invalid-argument", "টাকার পরিমাণ সঠিক নয়।");
    return Math.round(n * 100);
  };
  const newDoc = (col, payload) => db.collection(col).doc();

  // Deposit is additive only. No client can make a negative ledger entry.
  if (action === "deposit") {
    const paisa = amountPaisa(data.amount);
    const fund = data.fund || "general";
    if (!["general","building","zakat_lillah","orphan"].includes(fund)) throw new HttpsError("invalid-argument", "নির্ধারিত চারটি ফান্ডের একটি নির্বাচন করুন।");
    const ref = db.collection("master_ledger").doc();
    await db.runTransaction(async tx => {
      const snap = await tx.get(masterRef);
      const old = snap.exists ? Number(snap.data().balancePaisa || 0) : 0;
      tx.set(masterRef, {institutionId, balancePaisa:old+paisa, currency:"BDT", updatedAt:FieldValue.serverTimestamp(), updatedBy:uid}, {merge:true});
      tx.set(ref, {institutionId, type:"deposit", direction:"credit", amountPaisa:paisa, amount:paisa/100, fund, source:cleanText(data.source,120), note:cleanText(data.note), createdAt:FieldValue.serverTimestamp(), createdBy:uid, actorRole:role, status:"posted"});
    });
    await audit("MASTER_ACCOUNT_DEPOSIT", "master_ledger", ref.id, `Master account deposit ৳${paisa/100}`);
    return {ok:true,id:ref.id};
  }

  if (action === "set_opening_balance") {
    if (!["president","developer","super_admin"].includes(role)) throw new HttpsError("permission-denied", "প্রারম্ভিক ব্যালেন্স শুধু সভাপতি বা ডেভেলপার পরিবর্তন করতে পারবেন।");
    const paisa = Math.round(Number(data.amount) * 100);
    if (!Number.isSafeInteger(paisa) || paisa < 0) throw new HttpsError("invalid-argument", "প্রারম্ভিক ব্যালেন্স সঠিক নয়।");
    await db.runTransaction(async tx => {
      const snap = await tx.get(masterRef);
      const row = snap.exists ? snap.data() : {};
      const edits = Number(row.presidentOpeningBalanceEdits ?? row.openingBalanceEdits ?? 0);
      if (role === "president" && edits >= 5) throw new HttpsError("failed-precondition", "সভাপতির প্রারম্ভিক ব্যালেন্স সম্পাদনার ৫টি সুযোগ শেষ।");
      const previousOpening = Number(row.openingBalancePaisa || 0);
      const currentBalance = Number(row.balancePaisa || 0);
      const adjustedBalance = currentBalance + (paisa - previousOpening);
      if (adjustedBalance < 0) throw new HttpsError("failed-precondition", "প্রারম্ভিক ব্যালেন্স পরিবর্তনে মূল অ্যাকাউন্ট ঋণাত্মক হবে।");
      tx.set(masterRef, {institutionId, openingBalancePaisa:paisa, balancePaisa:adjustedBalance, presidentOpeningBalanceEdits:role === "president" ? edits+1 : edits, openingBalanceEdits:role === "president" ? edits+1 : edits, currency:"BDT", updatedAt:FieldValue.serverTimestamp(), updatedBy:uid}, {merge:true});
      const ledgerRef = db.collection("master_ledger").doc();
      tx.set(ledgerRef,{institutionId,type:"opening_balance_adjustment",direction:paisa>=previousOpening?"credit":"debit",amountPaisa:Math.abs(paisa-previousOpening),amount:Math.abs(paisa-previousOpening)/100,createdAt:FieldValue.serverTimestamp(),createdBy:uid,actorRole:role,status:"posted"});
    });
    await audit("MASTER_OPENING_BALANCE_SET", "master_accounts", institutionId, `Opening balance set to ৳${paisa/100}`);
    return {ok:true};
  }

  if (action === "create_voucher") {
    if (role !== "accountant") throw new HttpsError("permission-denied", "ভাউচার জমা দিতে হিসাবরক্ষক প্রয়োজন।");
    const paisa = amountPaisa(data.amount);
    if (!cleanText(data.title,160) || !cleanText(data.payee,160)) throw new HttpsError("invalid-argument", "ভাউচারের শিরোনাম ও প্রাপকের নাম আবশ্যক।");
    if (! ["general","building","zakat_lillah","orphan"].includes(data.fund || "general")) throw new HttpsError("invalid-argument", "নির্ধারিত চারটি ফান্ডের একটি নির্বাচন করুন।");
    const ref = newDoc("voucher_workflows");
    const voucherNo = `VCH-${Date.now().toString().slice(-8)}`;
    await ref.set({institutionId, voucherNo, title:cleanText(data.title,160), payee:cleanText(data.payee,160), category:cleanText(data.category,100), fund:data.fund || "general", amountPaisa:paisa, amount:paisa/100, description:cleanText(data.description,1000), status:"pending_secretary", stage:1, currentApprover:"secretary", comments:[], history:[{stage:1,action:"submitted",by:uid,role,at:new Date().toISOString()}], createdAt:FieldValue.serverTimestamp(), createdBy:uid, updatedAt:FieldValue.serverTimestamp(), updatedBy:uid});
    await audit("VOUCHER_SUBMITTED", "voucher_workflows", ref.id, `Voucher ${voucherNo} submitted`);
    return {ok:true,id:ref.id,voucherNo};
  }

  if (action === "voucher_resubmit") {
    if (role !== "accountant") throw new HttpsError("permission-denied", "শুধু হিসাবরক্ষক ফেরত ভাউচার পুনরায় জমা দিতে পারবেন।");
    const ref=db.collection("voucher_workflows").doc(cleanText(data.id,150));
    await db.runTransaction(async tx=>{const snap=await tx.get(ref);if(!snap.exists||snap.data().institutionId!==institutionId)throw new HttpsError("not-found","ভাউচার পাওয়া যায়নি।");if(snap.data().status!=="returned")throw new HttpsError("failed-precondition","শুধু ফেরত ভাউচার পুনরায় জমা দেওয়া যাবে।");tx.update(ref,{status:"pending_secretary",stage:1,currentApprover:"secretary",resubmittedAt:FieldValue.serverTimestamp(),updatedAt:FieldValue.serverTimestamp(),updatedBy:uid,history:FieldValue.arrayUnion({stage:1,action:"resubmitted",by:uid,role,at:new Date().toISOString()})});});
    return {ok:true,status:"pending_secretary"};
  }

  if (action === "voucher_decision") {
    const ref = db.collection("voucher_workflows").doc(cleanText(data.id,150));
    const decision = data.decision;
    let outcome;
    await db.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists || snap.data().institutionId !== institutionId) throw new HttpsError("not-found", "ভাউচার পাওয়া যায়নি।");
      const v = snap.data();
      const stageRoles = {1:"secretary",2:"treasurer",3:"president",4:"accountant"};
      const expected = stageRoles[Number(v.stage)];
      if (role !== expected) throw new HttpsError("permission-denied", `এই ধাপে ${expected} অনুমোদন করবেন।`);
      if (decision === "return") {
        const reason = cleanText(data.reason,500);
        if (!reason) throw new HttpsError("invalid-argument", "ফেরতের কারণ লিখুন।");
        tx.update(ref,{status:"returned",returnReason:reason,currentApprover:"accountant",comments:FieldValue.arrayUnion({by:uid,role,text:reason,at:new Date().toISOString(),type:"return"}),updatedAt:FieldValue.serverTimestamp(),updatedBy:uid});
        outcome = "returned"; return;
      }
      if (decision !== "approve") throw new HttpsError("invalid-argument", "সিদ্ধান্ত সঠিক নয়।");
      if (Number(v.stage) < 4) {
        const next = Number(v.stage)+1;
        const nextRole = stageRoles[next];
        tx.update(ref,{stage:next,status:`pending_${nextRole}`,currentApprover:nextRole,history:FieldValue.arrayUnion({stage:next,action:"approved",by:uid,role,at:new Date().toISOString()}),updatedAt:FieldValue.serverTimestamp(),updatedBy:uid});
        outcome = `pending_${nextRole}`;
      } else {
        const masterSnap = await tx.get(masterRef);
        const balance = Number(masterSnap.exists ? masterSnap.data().balancePaisa || 0 : 0);
        const cost = Number(v.amountPaisa || 0);
        if (balance < cost) throw new HttpsError("failed-precondition", "মূল অ্যাকাউন্টে পর্যাপ্ত ব্যালেন্স নেই।");
        const ledgerRef = db.collection("master_ledger").doc();
        tx.set(masterRef,{institutionId,balancePaisa:balance-cost,updatedAt:FieldValue.serverTimestamp(),updatedBy:uid},{merge:true});
        tx.set(ledgerRef,{institutionId,type:"voucher_payment",direction:"debit",amountPaisa:cost,amount:cost/100,referenceId:ref.id,referenceNo:v.voucherNo,fund:v.fund||"general",createdAt:FieldValue.serverTimestamp(),createdBy:uid,actorRole:role,status:"posted"});
        tx.update(ref,{status:"paid",stage:5,currentApprover:null,paidAt:FieldValue.serverTimestamp(),paidBy:uid,history:FieldValue.arrayUnion({stage:5,action:"paid",by:uid,role,at:new Date().toISOString()}),updatedAt:FieldValue.serverTimestamp(),updatedBy:uid});
        outcome="paid";
      }
    });
    await audit(`VOUCHER_${String(outcome).toUpperCase()}`, "voucher_workflows", ref.id, `Voucher workflow ${outcome}`);
    return {ok:true,status:outcome};
  }

  if (action === "create_payroll_draft") {
    if (role !== "accountant") throw new HttpsError("permission-denied", "বেতন শিট তৈরি করবেন হিসাবরক্ষক।");
    const period = cleanText(data.period,7);
    if (!/^\d{4}(?:-\d{2})?$/.test(period) || (period.includes("-") && Number(period.slice(5,7))>12)) throw new HttpsError("invalid-argument", "বেতন শিটের সময়কাল YYYY-MM অথবা YYYY ফরম্যাটে দিন।");
    const staff = Array.isArray(data.staff) ? data.staff.slice(0,300) : [];
    if (!staff.length) throw new HttpsError("invalid-argument", "বেতনভোগীর তালিকা খালি।");
    const rows = staff.map(x => {
      const base = Math.max(0,Number(x.baseSalary)||0), bonus=Math.max(0,Number(x.bonus)||0), allowance=Math.max(0,Number(x.allowance)||0), deduction=Math.max(0,Number(x.deduction)||0), honorarium=Math.max(0,Number(x.honorarium)||0);
      const net = Math.round((base+bonus+allowance+honorarium-deduction)*100);
      if (net < 0) throw new HttpsError("invalid-argument", "নিট বেতন ঋণাত্মক হতে পারবে না।");
      return {staffId:cleanText(x.staffId,100),staffName:cleanText(x.staffName,160),staffType:cleanText(x.staffType,40),baseSalary:base,bonus,allowance,deduction,honorarium,netPayablePaisa:net,netPayable:net/100};
    });
    const total = rows.reduce((a,x)=>a+x.netPayablePaisa,0);
    if (total <= 0) throw new HttpsError("invalid-argument", "মোট বেতন ০-এর বেশি হতে হবে।");
    const ref = newDoc("payroll_sheets");
    await ref.set({institutionId,period,year:Number(String(period||"").slice(0,4)),month:Number(String(period||"").slice(5,7)),rows,totalPaisa:total,totalAmount:total/100,status:"draft",stage:0,comments:[],createdAt:FieldValue.serverTimestamp(),createdBy:uid,updatedAt:FieldValue.serverTimestamp(),updatedBy:uid});
    await audit("PAYROLL_DRAFT_CREATED", "payroll_sheets", ref.id, `Payroll draft ${data.period}`);
    return {ok:true,id:ref.id,totalAmount:total/100};
  }

  if (action === "payroll_submit") {
    const ref=db.collection("payroll_sheets").doc(cleanText(data.id,150));
    await db.runTransaction(async tx=>{
      const snap=await tx.get(ref); if(!snap.exists||snap.data().institutionId!==institutionId) throw new HttpsError("not-found","বেতন শিট পাওয়া যায়নি।");
      const p=snap.data(); if(role!=="accountant") throw new HttpsError("permission-denied","হিসাবরক্ষক জমা দেবেন।");
      if(!["draft","returned"].includes(p.status)) throw new HttpsError("failed-precondition","এই শিট জমা দেওয়ার অবস্থায় নেই।");
      tx.update(ref,{status:"pending_treasurer",stage:1,currentApprover:"treasurer",updatedAt:FieldValue.serverTimestamp(),updatedBy:uid,history:FieldValue.arrayUnion({stage:1,action:"submitted",by:uid,role,at:new Date().toISOString()})});
    });
    return {ok:true,status:"pending_treasurer"};
  }

  if (action === "payroll_decision") {
    const ref=db.collection("payroll_sheets").doc(cleanText(data.id,150)); const decision=data.decision; let outcome;
    await db.runTransaction(async tx=>{
      const snap=await tx.get(ref); if(!snap.exists||snap.data().institutionId!==institutionId) throw new HttpsError("not-found","বেতন শিট পাওয়া যায়নি।");
      const p=snap.data(); const expected={1:"treasurer",2:"secretary",3:"president",4:"accountant"}[Number(p.stage)];
      if(role!==expected) throw new HttpsError("permission-denied",`এই ধাপে ${expected} অনুমোদন করবেন।`);
      if(decision==="return") { const reason=cleanText(data.reason,500); if(!reason) throw new HttpsError("invalid-argument","ফেরতের কারণ লিখুন।"); tx.update(ref,{status:"returned",returnReason:reason,currentApprover:"accountant",comments:FieldValue.arrayUnion({by:uid,role,text:reason,at:new Date().toISOString(),type:"return"}),updatedAt:FieldValue.serverTimestamp()}); outcome="returned"; return; }
      if(decision!=="approve") throw new HttpsError("invalid-argument","সিদ্ধান্ত সঠিক নয়।");
      if(Number(p.stage)<4){const next=Number(p.stage)+1; const nextRole={2:"secretary",3:"president",4:"accountant"}[next]; tx.update(ref,{stage:next,status:`pending_${nextRole}`,currentApprover:nextRole,history:FieldValue.arrayUnion({stage:next,action:"approved",by:uid,role,at:new Date().toISOString()}),updatedAt:FieldValue.serverTimestamp()}); outcome=`pending_${nextRole}`;}
      else {const master=await tx.get(masterRef);const bal=Number(master.exists?master.data().balancePaisa||0:0);const total=Number(p.totalPaisa||0);if(bal<total)throw new HttpsError("failed-precondition","মূল অ্যাকাউন্টে পর্যাপ্ত ব্যালেন্স নেই।");const ledger=db.collection("master_ledger").doc();tx.set(masterRef,{institutionId,balancePaisa:bal-total,updatedAt:FieldValue.serverTimestamp(),updatedBy:uid},{merge:true});tx.set(ledger,{institutionId,type:"payroll_payment",direction:"debit",amountPaisa:total,amount:total/100,referenceId:ref.id,period:p.period,createdAt:FieldValue.serverTimestamp(),createdBy:uid,actorRole:role,status:"posted"});tx.update(ref,{status:"paid",stage:5,currentApprover:null,paidAt:FieldValue.serverTimestamp(),paidBy:uid,updatedAt:FieldValue.serverTimestamp(),history:FieldValue.arrayUnion({stage:5,action:"paid",by:uid,role,at:new Date().toISOString()})});outcome="paid";}
    });
    await audit(`PAYROLL_${String(outcome).toUpperCase()}`,"payroll_sheets",ref.id,`Payroll ${outcome}`); return {ok:true,status:outcome};
  }

  const collections = {fund:"funds", budget:"budgets", donor_receipt:"donor_receipts", waqf_asset:"waqf_assets", meeting:"committee_meetings", resolution:"resolutions", complaint:"complaints", file_track:"file_tracking"};
  if (action === "create_record") {
    const col=collections[data.kind]; if(!col) throw new HttpsError("invalid-argument","রেকর্ডের ধরন সঠিক নয়।");
    const financeKinds=["fund","budget","donor_receipt","waqf_asset","file_track"];
    const governanceKinds=["meeting","resolution"];
    if(financeKinds.includes(data.kind) && !["developer","super_admin","admin","accountant","president","secretary","treasurer"].includes(role)) throw new HttpsError("permission-denied","আর্থিক রেকর্ড তৈরির অনুমতি নেই।");
    if(governanceKinds.includes(data.kind) && !["developer","super_admin","admin","president","secretary"].includes(role)) throw new HttpsError("permission-denied","কমিটি রেকর্ড তৈরির অনুমতি নেই।");
    const payload=data.payload||{}; const ref=newDoc(col);
    const safe={institutionId,createdAt:FieldValue.serverTimestamp(),createdBy:uid,createdByRole:role,status:"active"};
    ["name","title","description","category","fund","amount","date","period","location","contact","donorName","receiptNo","assetType","monthlyRent","tenant","meetingDate","agenda","rsvp","resolutionText","complaintType","fileName","fileUrl","relatedId","budgetAmount","spentAmount","signatureName"].forEach(k=>{if(payload[k]!==undefined)safe[k]=typeof payload[k]==="string"?cleanText(payload[k],1200):payload[k];});
    if(data.kind==="fund" && (!(["general","building","zakat_lillah","orphan"].includes(safe.category)) || !Number.isFinite(Number(safe.amount)) || Number(safe.amount)<0)) throw new HttpsError("invalid-argument","ফান্ডের ধরন বা বরাদ্দ সঠিক নয়।");
    if(data.kind==="budget" && (!Number.isFinite(Number(safe.budgetAmount)) || Number(safe.budgetAmount)<0 || !Number.isFinite(Number(safe.spentAmount||0)) || Number(safe.spentAmount||0)<0)) throw new HttpsError("invalid-argument","বাজেটের পরিমাণ সঠিক নয়।");
    if(data.kind==="donor_receipt" && (!Number.isFinite(Number(safe.amount)) || Number(safe.amount)<=0)) throw new HttpsError("invalid-argument","রসিদের পরিমাণ সঠিক নয়।");
    if(data.kind==="waqf_asset" && (!Number.isFinite(Number(safe.monthlyRent)) || Number(safe.monthlyRent)<0)) throw new HttpsError("invalid-argument","মাসিক ভাড়া সঠিক নয়।");
    if(data.kind==="resolution") safe.status="draft";
    if(data.kind==="complaint") safe.status="open";
    if(data.kind==="file_track") safe.status="received";
    await ref.set(safe); await audit(`CREATE_${data.kind.toUpperCase()}`,col,ref.id,`Created ${data.kind} record`); return {ok:true,id:ref.id};
  }

  if (action === "update_returned_workflow") {
    if(role!=="accountant") throw new HttpsError("permission-denied","সংশোধন কেবল হিসাবরক্ষক করতে পারবেন।");
    const type=data.type==="payroll"?"payroll_sheets":"voucher_workflows";
    const ref=db.collection(type).doc(cleanText(data.id,150));
    await db.runTransaction(async tx=>{
      const snap=await tx.get(ref);if(!snap.exists||snap.data().institutionId!==institutionId)throw new HttpsError("not-found","রেকর্ড পাওয়া যায়নি।");
      const old=snap.data();if(!["returned","draft"].includes(old.status))throw new HttpsError("failed-precondition","শুধু খসড়া বা ফেরত রেকর্ড সংশোধন করা যাবে।");
      if(type==="voucher_workflows") {const paisa=amountPaisa(data.amount);if(!["general","building","zakat_lillah","orphan"].includes(data.fund||"general"))throw new HttpsError("invalid-argument","নির্ধারিত চারটি ফান্ডের একটি নির্বাচন করুন।");tx.update(ref,{title:cleanText(data.title,160),payee:cleanText(data.payee,160),category:cleanText(data.category,100),fund:data.fund||"general",description:cleanText(data.description,1000),amountPaisa:paisa,amount:paisa/100,correctedAt:FieldValue.serverTimestamp(),correctedBy:uid,updatedAt:FieldValue.serverTimestamp(),updatedBy:uid});}
      else {const period=cleanText(data.period,7);if(!/^\d{4}(?:-\d{2})?$/.test(period)||(period.includes("-")&&Number(period.slice(5,7))>12))throw new HttpsError("invalid-argument","বেতন শিটের সময়কাল YYYY-MM অথবা YYYY ফরম্যাটে দিন।");const staff=Array.isArray(data.staff)?data.staff.slice(0,300):[];if(!staff.length)throw new HttpsError("invalid-argument","বেতনভোগীর তালিকা খালি।");const rows=staff.map(x=>{const base=Math.max(0,Number(x.baseSalary)||0),bonus=Math.max(0,Number(x.bonus)||0),allowance=Math.max(0,Number(x.allowance)||0),deduction=Math.max(0,Number(x.deduction)||0),honorarium=Math.max(0,Number(x.honorarium)||0);const net=Math.round((base+bonus+allowance+honorarium-deduction)*100);if(net<0)throw new HttpsError("invalid-argument","নিট বেতন ঋণাত্মক হতে পারবে না।");return {staffId:cleanText(x.staffId,100),staffName:cleanText(x.staffName,160),staffType:cleanText(x.staffType,40),baseSalary:base,bonus,allowance,deduction,honorarium,netPayablePaisa:net,netPayable:net/100};});const total=rows.reduce((a,x)=>a+x.netPayablePaisa,0);if(total<=0)throw new HttpsError("invalid-argument","মোট বেতন ০-এর বেশি হতে হবে।");tx.update(ref,{period,year:Number(String(period||"").slice(0,4)),rows,totalPaisa:total,totalAmount:total/100,correctedAt:FieldValue.serverTimestamp(),correctedBy:uid,updatedAt:FieldValue.serverTimestamp(),updatedBy:uid});}
    });
    await audit("WORKFLOW_RECORD_CORRECTED",type,ref.id,`Corrected returned ${type} record`);return {ok:true};
  }

  if (action === "add_workflow_comment") {
    if(!["accountant","president","secretary","treasurer","admin","developer","super_admin"].includes(role)) throw new HttpsError("permission-denied","মন্তব্যের অনুমতি নেই।");
    const type=data.type==="payroll"?"payroll_sheets":"voucher_workflows";
    const ref=db.collection(type).doc(cleanText(data.id,150)); const comment=cleanText(data.comment,500);
    if(!comment) throw new HttpsError("invalid-argument","মন্তব্য লিখুন।");
    await db.runTransaction(async tx=>{const snap=await tx.get(ref);if(!snap.exists||snap.data().institutionId!==institutionId)throw new HttpsError("not-found","রেকর্ড পাওয়া যায়নি।");tx.update(ref,{comments:FieldValue.arrayUnion({by:uid,role,text:comment,at:new Date().toISOString(),type:"comment"}),updatedAt:FieldValue.serverTimestamp(),updatedBy:uid});});
    return {ok:true};
  }

  if (action === "verify_donor_receipt") {
    if(!["accountant","president","developer","super_admin"].includes(role)) throw new HttpsError("permission-denied","দাতা রসিদ যাচাইয়ের অনুমতি নেই।");
    const ref=db.collection("donor_receipts").doc(cleanText(data.id,150));
    await db.runTransaction(async tx=>{const snap=await tx.get(ref);if(!snap.exists||snap.data().institutionId!==institutionId)throw new HttpsError("not-found","দাতা রসিদ পাওয়া যায়নি।");const receipt=snap.data();if(receipt.verified===true)return;const paisa=Math.round(Number(receipt.amount||0)*100);if(!Number.isSafeInteger(paisa)||paisa<=0)throw new HttpsError("failed-precondition","রসিদের অর্থ সঠিক নয়।");const master=await tx.get(masterRef);const balance=Number(master.exists?master.data().balancePaisa||0:0);const ledger=db.collection("master_ledger").doc();tx.set(masterRef,{institutionId,balancePaisa:balance+paisa,currency:"BDT",updatedAt:FieldValue.serverTimestamp(),updatedBy:uid},{merge:true});tx.set(ledger,{institutionId,type:"donor_receipt",direction:"credit",amountPaisa:paisa,amount:paisa/100,fund:receipt.fund||"general",referenceId:ref.id,receiptNo:receipt.receiptNo,createdAt:FieldValue.serverTimestamp(),createdBy:uid,actorRole:role,status:"posted"});tx.update(ref,{verified:true,verifiedBy:uid,verifiedByRole:role,verifiedAt:FieldValue.serverTimestamp(),status:"verified",creditedToMasterAccount:true});});
    return {ok:true};
  }

  if (action === "file_track_update") {
    if(!["developer","super_admin","admin","accountant","president","secretary","treasurer"].includes(role)) throw new HttpsError("permission-denied","ফাইল ট্র্যাকিং আপডেটের অনুমতি নেই।");
    const ref=db.collection("file_tracking").doc(cleanText(data.id,150));
    await db.runTransaction(async tx=>{const snap=await tx.get(ref);if(!snap.exists||snap.data().institutionId!==institutionId)throw new HttpsError("not-found","ফাইল রেকর্ড পাওয়া যায়নি।");tx.update(ref,{location:cleanText(data.location,300),status:cleanText(data.status||"in_progress",50),history:FieldValue.arrayUnion({location:cleanText(data.location,300),status:cleanText(data.status||"in_progress",50),by:uid,at:new Date().toISOString()}),updatedAt:FieldValue.serverTimestamp(),updatedBy:uid});});
    return {ok:true};
  }

  if (action === "meeting_rsvp") {
    const ref=db.collection("committee_meetings").doc(cleanText(data.id,150));
    await db.runTransaction(async tx=>{const snap=await tx.get(ref);if(!snap.exists||snap.data().institutionId!==institutionId)throw new HttpsError("not-found","সভা পাওয়া যায়নি।");tx.update(ref,{rsvps:FieldValue.arrayUnion({uid,role,name:cleanText(request.auth.token.name||"",120),response:cleanText(data.response||"attending",40),at:new Date().toISOString()})});});
    return {ok:true};
  }

  if (action === "resolution_sign") {
    if(role!=="president") throw new HttpsError("permission-denied","রেজুলেশনে শুধু সভাপতির স্বাক্ষর গ্রহণযোগ্য।");
    const ref=db.collection("resolutions").doc(cleanText(data.id,150)); await db.runTransaction(async tx=>{const snap=await tx.get(ref);if(!snap.exists||snap.data().institutionId!==institutionId)throw new HttpsError("not-found","রেজুলেশন পাওয়া যায়নি।");tx.update(ref,{status:"signed",signatureName:cleanText(data.signatureName||request.auth.token.name||"সভাপতি",120),signedBy:uid,signedAt:FieldValue.serverTimestamp()});});
    return {ok:true};
  }
  throw new HttpsError("invalid-argument", "অজানা আর্থিক/কমিটি অ্যাকশন।");
});

/**
 * Phase 10: Super Admin-only Visual System Builder Publish Function.
 * Creates an immutable snapshot in published_versions and writes an audit_logs entry.
 */
exports.publishBuilderConfig = functions.https.onCall(async (data, context) => {
  if (!context.auth || !["developer", "super_admin"].includes(context.auth.token.role)) {
    throw new functions.https.HttpsError("permission-denied", "Only Developer can publish Developer Mode configurations.");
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
    actorRole: context.auth.token.role,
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
  if (!["developer", "super_admin", "admin"].includes(user.role) || user.accountStatus !== "active") {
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
