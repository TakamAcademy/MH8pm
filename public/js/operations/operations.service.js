/**
 * Phase 12: Post-Deployment Monitoring, Error Logs, Maintenance, Backup Monitoring,
 * Change Requests, Help Center & Release Management Service.
 *
 * ZERO FAKE DATA: Reads real Firestore documents scoped to institutionId.
 * When live Firebase isn't configured, clearly reports unverified live status.
 */
import {
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  updateDoc,
  query,
  where,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { db } from "../firebase-init.js";
import { isFirebaseConfigured } from "../firebase-config.js";
import { writeAuditLog } from "../audit-service.js";

export const FUTURE_ROADMAP = Object.freeze([
  { id: "adv_analytics", name: "Advanced Student Analytics", status: "planned_future" },
  { id: "adv_exam", name: "Advanced Examination Management", status: "planned_future" },
  { id: "parent_teacher_chat", name: "Parent-Teacher Direct Messaging", status: "planned_future" },
  { id: "online_admission", name: "Online Admission Portal", status: "planned_future" },
  { id: "payment_gateway", name: "Online Fee Payment Gateway (SSLCommerz/bKash/Nagad)", status: "planned_future" },
  { id: "sms_gateway", name: "SMS Gateway Integration", status: "planned_future" },
  { id: "email_integration", name: "Email SMTP / API Integration", status: "planned_future" },
  { id: "adv_qr", name: "Advanced QR Scanner & Gate Automation", status: "planned_future" },
  { id: "mobile_app", name: "Native Android/iOS Mobile App", status: "planned_future" },
  { id: "adv_fin_analytics", name: "Advanced Financial Analytics", status: "planned_future" },
  { id: "multi_branch", name: "Multi-Branch Management", status: "planned_future" },
  { id: "multi_lang", name: "Additional Language Support (English/Arabic)", status: "planned_future" },
]);

function instIdOf(session) {
  if (!session?.institutionId) throw new Error("প্রতিষ্ঠান আইডি পাওয়া যায়নি।");
  return session.institutionId;
}

function assertSuperAdmin(session) {
  const instId = instIdOf(session);
  if (!["developer", "super_admin"].includes(session.role)) {
    throw new Error("অননুমোদিত অ্যাক্সেস: এই অপারেশনটি কেবল Super Admin-এর জন্য সংরক্ষিত।");
  }
  return instId;
}

function sanitizeErrorText(raw) {
  // Never store passwords, bearer tokens, or private keys in error logs
  return String(raw || "")
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, "[REDACTED_KEY]")
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
    .replace(/(password|secret|token)\s*[:=]\s*\S+/gi, "$1=[REDACTED]")
    .slice(0, 600);
}

async function fetchByInst(colName, institutionId) {
  const q = query(collection(db, colName), where("institutionId", "==", institutionId));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

function sortDesc(rows) {
  return [...rows].sort((a, b) =>
    String(b?.createdAt?.seconds || b?.timestamp || "").localeCompare(
      String(a?.createdAt?.seconds || a?.timestamp || "")
    )
  );
}

// ============================================================================
// 1. Live System Monitoring Overview (Honest Real Status)
// ============================================================================
export async function loadOperationsOverview(session) {
  const instId = assertSuperAdmin(session);
  const configured = isFirebaseConfigured();

  const [errors, tasks, backups, requests, releases, audits] = await Promise.all([
    fetchByInst("system_errors", instId),
    fetchByInst("maintenance_tasks", instId),
    fetchByInst("backup_logs", instId),
    fetchByInst("change_requests", instId),
    fetchByInst("release_logs", instId),
    fetchByInst("audit_logs", instId),
  ]);

  const sortedBackups = sortDesc(backups);
  const lastBackup = sortedBackups[0] || null;
  const lastRestore = sortedBackups.find((b) => b.restoreTestStatus === "verified") || null;

  return {
    firebaseConfigured: configured,
    openCriticalErrors: errors.filter((e) => e.severity === "critical" && e.resolutionStatus !== "resolved").length,
    openErrorsTotal: errors.filter((e) => e.resolutionStatus !== "resolved").length,
    pendingMaintenance: tasks.filter((t) => t.status !== "completed").length,
    lastBackup,
    lastRestore,
    changeRequestsCount: requests.length,
    latestRelease: sortDesc(releases)[0] || null,
    recentSecurityAudits: sortDesc(audits).slice(0, 20),
    errors: sortDesc(errors).slice(0, 50),
    tasks: sortDesc(tasks).slice(0, 50),
    backups: sortedBackups.slice(0, 30),
    requests: sortDesc(requests).slice(0, 50),
    releases: sortDesc(releases).slice(0, 30),
  };
}

// ============================================================================
// 2. Error Log & Incident Management (Sanitized)
// ============================================================================
export async function logSystemError(session, payload) {
  const instId = instIdOf(session);
  const ref = await addDoc(collection(db, "system_errors"), {
    institutionId: instId,
    category: String(payload.category || "runtime").trim(),
    affectedModule: String(payload.affectedModule || "general").trim(),
    affectedPanel: String(payload.affectedPanel || session.role || "").trim(),
    severity: ["critical", "high", "medium", "low"].includes(payload.severity) ? payload.severity : "medium",
    description: sanitizeErrorText(payload.description),
    resolutionStatus: "open",
    resolutionNotes: "",
    reportedByUid: session.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function resolveSystemError(session, errorId, resolutionNotes) {
  const instId = assertSuperAdmin(session);
  const ref = doc(db, "system_errors", errorId);
  const snap = await getDoc(ref);
  if (!snap.exists() || snap.data().institutionId !== instId) throw new Error("Error লগ পাওয়া যায়নি।");
  await updateDoc(ref, {
    resolutionStatus: "resolved",
    resolutionNotes: String(resolutionNotes || "").trim(),
    resolvedByUid: session.uid,
    updatedAt: serverTimestamp(),
  });
  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "system_error_resolved",
    targetCollection: "system_errors",
    targetId: errorId,
  });
}

// ============================================================================
// 3. Maintenance Management
// ============================================================================
export async function createMaintenanceTask(session, payload) {
  const instId = assertSuperAdmin(session);
  if (!String(payload.title || "").trim()) throw new Error("কাজের শিরোনাম লিখুন।");
  const ref = await addDoc(collection(db, "maintenance_tasks"), {
    institutionId: instId,
    title: String(payload.title).trim(),
    category: String(payload.category || "routine").trim(),
    assignedTo: String(payload.assignedTo || "Super Admin").trim(),
    deadline: payload.deadline || "",
    completionNotes: "",
    status: "pending",
    createdBy: session.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "maintenance_task_created",
    targetCollection: "maintenance_tasks",
    targetId: ref.id,
  });
  return ref.id;
}

export async function completeMaintenanceTask(session, taskId, notes = "") {
  const instId = assertSuperAdmin(session);
  const ref = doc(db, "maintenance_tasks", taskId);
  const snap = await getDoc(ref);
  if (!snap.exists() || snap.data().institutionId !== instId) throw new Error("টাস্ক পাওয়া যায়নি।");
  await updateDoc(ref, {
    status: "completed",
    completionNotes: String(notes || "Completed").trim(),
    completedByUid: session.uid,
    updatedAt: serverTimestamp(),
  });
}

// ============================================================================
// 4. Backup Monitoring Log (Does NOT fake a live backup)
// ============================================================================
export async function recordBackupLog(session, payload) {
  const instId = assertSuperAdmin(session);
  const ref = await addDoc(collection(db, "backup_logs"), {
    institutionId: instId,
    backupType: payload.backupType || "manual_firestore_export",
    location: String(payload.location || "").trim(),
    backupStatus: ["completed", "failed", "pending"].includes(payload.backupStatus) ? payload.backupStatus : "pending",
    restoreTestStatus: ["verified", "failed", "not_tested"].includes(payload.restoreTestStatus) ? payload.restoreTestStatus : "not_tested",
    retentionDays: Number(payload.retentionDays || 30),
    notes: String(payload.notes || "").trim(),
    createdBy: session.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "backup_log_recorded",
    targetCollection: "backup_logs",
    targetId: ref.id,
    details: { backupStatus: payload.backupStatus, restoreTestStatus: payload.restoreTestStatus },
  });
  return ref.id;
}

// ============================================================================
// 5. Change Request & Feature Request System (Any authenticated role can submit)
// ============================================================================
export async function submitChangeRequest(session, payload) {
  const instId = instIdOf(session);
  if (!String(payload.title || "").trim() || !String(payload.description || "").trim()) {
    throw new Error("শিরোনাম ও বিবরণ লিখুন।");
  }
  const ref = await addDoc(collection(db, "change_requests"), {
    institutionId: instId,
    title: String(payload.title).trim(),
    description: String(payload.description).trim(),
    requestingUid: session.uid,
    panel: session.role || "unknown",
    module: String(payload.module || "general").trim(),
    priority: ["low", "medium", "high", "critical"].includes(payload.priority) ? payload.priority : "medium",
    status: "submitted",
    adminNotes: "",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "change_request_submitted",
    targetCollection: "change_requests",
    targetId: ref.id,
  });
  return ref.id;
}

export async function updateChangeRequestStatus(session, reqId, status, adminNotes = "") {
  const instId = assertSuperAdmin(session);
  const allowed = ["submitted", "under_review", "approved", "rejected", "in_development", "testing", "completed"];
  if (!allowed.includes(status)) throw new Error("অবৈধ স্ট্যাটাস।");
  const ref = doc(db, "change_requests", reqId);
  const snap = await getDoc(ref);
  if (!snap.exists() || snap.data().institutionId !== instId) throw new Error("অনুরোধ পাওয়া যায়নি।");
  await updateDoc(ref, {
    status,
    adminNotes: String(adminNotes || "").trim(),
    reviewedByUid: session.uid,
    updatedAt: serverTimestamp(),
  });
}

// ============================================================================
// 6. System Version & Release Management
// ============================================================================
export async function recordReleaseLog(session, payload) {
  const instId = assertSuperAdmin(session);
  if (!String(payload.version || "").trim()) throw new Error("ভার্সন নম্বর দিন (যেমন: 1.0.1)।");
  const ref = await addDoc(collection(db, "release_logs"), {
    institutionId: instId,
    version: String(payload.version).trim(),
    previousVersion: String(payload.previousVersion || "").trim(),
    changeLog: String(payload.changeLog || "").trim(),
    deploymentStatus: ["staging", "production", "rolled_back"].includes(payload.deploymentStatus) ? payload.deploymentStatus : "staging",
    backupVerified: Boolean(payload.backupVerified),
    stagingTested: Boolean(payload.stagingTested),
    createdBy: session.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "release_log_recorded",
    targetCollection: "release_logs",
    targetId: ref.id,
    details: { version: payload.version, deploymentStatus: payload.deploymentStatus },
  });
  return ref.id;
}

export function getRoleTrainingGuide(role) {
  const guides = {
    super_admin: ["Developer Mode (Module/Form/Page/Menu/Permission/Workflow/Notification)", "Monitoring ও Error Log", "Backup & Restore যাচাই", "Release Management"],
    admin: ["শিক্ষার্থী ভর্তি ও প্রোফাইল", "শিক্ষক/কর্মচারী ব্যবস্থাপনা", "ফলাফল অনুমোদন ও প্রকাশ", "ছুটি অনুমোদন ও রিপোর্ট"],
    teacher: ["উপস্থিতি এন্ট্রি", "পাঠ পরিকল্পনা ও হোমওয়ার্ক", "কুরআন, হিফজ ও নাজেরা", "পরীক্ষার নম্বর এন্ট্রি"],
    accountant: ["ফি ব্যবস্থাপনা ও অ্যাটমিক আদায়", "মানি রসিদ ও বকেয়া", "বেতন, দান ও ব্যয়", "ক্যাশবুক ও ব্যাংক লেনদেন (মাস্কড)"],
    guardian: ["একাধিক সন্তানের তথ্য দেখা", "উপস্থিতি ও পড়াশোনা", "প্রকাশিত ফলাফল ও ফি/রসিদ", "ছুটির আবেদন"],
    mushref: ["আবাসিক শিক্ষার্থী ও রুম/সিট বরাদ্দ", "৩-সেশন উপস্থিতি", "খাবার ও বাজার ক্রয়", "স্বাস্থ্য রেকর্ড ও ছুটি যাচাই"],
    gatekeeper: ["শিক্ষার্থী ও অভিভাবক যাচাই", "Entry/Exit ও Handover", "Return রেকর্ড ও Late Return", "ভিজিটর পাস ও জরুরি রিপোর্ট"],
  };
  return guides[role] || guides.guardian;
}
