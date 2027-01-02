/**
 * Guardian Panel Service (Phase 07)
 * Strictly scoped to session.institutionId and verified session.linkedStudentIds.
 * Reuses real Firestore collections from Phases 01–06 (zero fake data, zero hard deletes).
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
import { resolveClassDisplayName } from "../class-label.js";
import { writeAuditLog } from "../audit-service.js";
import { toPaisa, fromPaisa, formatBdt } from "../accountant/accountant.service.js";

export { toPaisa, fromPaisa, formatBdt };

/**
 * Online Payment Gateway flag.
 * MUST remain false until a verified server-side gateway + webhook/callback
 * (e.g., SSLCommerz / bKash Merchant / Nagad API) is deployed on Cloud Functions.
 */
export const ONLINE_PAYMENT_GATEWAY_ENABLED = false;

export function getVerifiedStudentIds(session) {
  const list = Array.isArray(session?.linkedStudentIds) ? session.linkedStudentIds : [];
  return [...new Set(list.filter((id) => typeof id === "string" && id.trim().length > 0))];
}

export function assertVerifiedChild(session, studentId) {
  const ids = getVerifiedStudentIds(session);
  if (!studentId || !ids.includes(studentId)) {
    throw new Error("অননুমোদিত অ্যাক্সেস: এই শিক্ষার্থী আপনার যাচাইকৃত সন্তান তালিকায় নেই।");
  }
  return true;
}

function instIdOf(session) {
  if (!session?.institutionId) throw new Error("প্রতিষ্ঠান আইডি পাওয়া যায়নি।");
  return session.institutionId;
}

async function fetchByInstitution(colName, institutionId, extraConstraints = []) {
  const q = query(
    collection(db, colName),
    where("institutionId", "==", institutionId),
    ...extraConstraints
  );
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((r) => r.status !== "deleted");
}

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sortByDateDesc(rows, field = "date") {
  return [...rows].sort((a, b) => String(b?.[field] || b?.createdAt?.seconds || "").localeCompare(String(a?.[field] || a?.createdAt?.seconds || "")));
}

// ============================================================================
// 1. Guardian Profile & Verified Student Link Requests
// ============================================================================
export async function loadGuardianProfile(session) {
  const instId = instIdOf(session);
  const rows = await fetchByInstitution("guardians", instId, [where("uid", "==", session.uid)]);
  if (rows.length) return rows[0];
  return {
    id: session.uid,
    uid: session.uid,
    fullNameBn: session.displayName || "",
    fullNameEn: session.displayName || "",
    phone: session.phone || "",
    email: session.email || "",
    status: session.status || "active",
    linkedStudentIds: getVerifiedStudentIds(session),
  };
}

export async function requestGuardianProfileUpdate(session, payload) {
  const instId = instIdOf(session);
  const docRef = await addDoc(collection(db, "workflows"), {
    institutionId: instId,
    type: "guardian_profile_update_request",
    requesterUid: session.uid,
    requesterRole: "guardian",
    requestedChanges: {
      fullNameBn: payload.fullNameBn || "",
      fullNameEn: payload.fullNameEn || "",
      phone: payload.phone || "",
      email: payload.email || "",
      address: payload.address || "",
      occupation: payload.occupation || "",
      emergencyContact: payload.emergencyContact || "",
      relationship: payload.relationship || "",
    },
    status: "pending_admin",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });

  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: "guardian",
    action: "guardian_profile_update_requested",
    targetCollection: "workflows",
    targetId: docRef.id,
    details: { fields: Object.keys(payload || {}) },
  });

  return docRef.id;
}

export async function requestStudentLinkVerification(session, { studentCode, relationship, note }) {
  const instId = instIdOf(session);
  const cleanCode = String(studentCode || "").trim();
  if (!cleanCode) throw new Error("শিক্ষার্থীর ID বা রোল নম্বর দিন।");

  const docRef = await addDoc(collection(db, "workflows"), {
    institutionId: instId,
    type: "guardian_student_link_request",
    requesterUid: session.uid,
    requesterRole: "guardian",
    requestedStudentCode: cleanCode,
    relationship: String(relationship || "অভিভাবক").trim(),
    note: String(note || "").trim(),
    status: "pending_admin",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });

  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: "guardian",
    action: "student_link_verification_requested",
    targetCollection: "workflows",
    targetId: docRef.id,
    details: { requestedStudentCode: cleanCode },
  });

  return docRef.id;
}

// ============================================================================
// 2. Verified Children (Strict Access Control)
// ============================================================================
export async function loadVerifiedChildren(session) {
  const instId = instIdOf(session);
  const verifiedIds = getVerifiedStudentIds(session);
  if (!verifiedIds.length) return [];

  const DEMO_CLASS_FALLBACK = {
    "01": "ইবতেদায়ী ১ম", "02": "ইবতেদায়ী ২য়", "03": "ইবতেদায়ী ৩য়", "04": "ইবতেদায়ী ৪র্থ", "05": "ইবতেদায়ী ৫ম",
    "06": "মিযান", "07": "নাহবেমীর", "08": "হেদায়াতুন্নাহু", "09": "কাফিয়া", "10": "শরহে বেকায়া",
    "11": "মেশকাত", "12": "দাওরায়ে হাদিস",
    "13": "মক্তব কায়দা", "14": "মক্তব আমপারা", "15": "মক্তব নাজেরা", "16": "মক্তব মাসনুনাহ",
    "17": "নাজেরা ১ম", "18": "নাজেরা ২য়", "19": "নাজেরা ৩য়",
    "20": "হিফজ ১ম গ্রুপ", "21": "হিফজ ২য় গ্রুপ", "22": "হিফজ ৩য় গ্রুপ",
    "23": "দাখিল ৬ষ্ঠ", "24": "দাখিল ৭ম", "25": "দাখিল ৮ম", "26": "দাখিল ৯ম",
  };

  // Resolve classId (e.g. demo_class_default_madrasa_01) to Bengali class name
  const classNameById = new Map();
  try {
    const classRows = await fetchByInstitution("classes", instId);
    for (const c of classRows) {
      const label = c.name || c.nameBn || c.className || c.title || "";
      if (label) classNameById.set(c.id, label);
    }
  } catch {
    // Non-fatal: fallback to direct doc lookup or DEMO_CLASS_FALLBACK
  }

  const resolveClassLabel = async (rawClassId, rawClassName) => {
    const cid = String(rawClassId || "").trim();
    const cname = String(rawClassName || "").trim();
    if (cname && cname !== cid && !/^demo_class_/i.test(cname)) return cname;
    if (cid && classNameById.has(cid)) return classNameById.get(cid);
    if (cid) {
      try {
        const cSnap = await getDoc(doc(db, "classes", cid));
        if (cSnap.exists()) {
          const cd = cSnap.data();
          const label = cd.name || cd.nameBn || cd.className || cd.title || "";
          if (label) {
            classNameById.set(cid, label);
            return label;
          }
        }
      } catch {
        // Non-fatal
      }
      const m = cid.match(/^demo_class_.*_(\d{2})$/i);
      if (m && DEMO_CLASS_FALLBACK[m[1]]) return DEMO_CLASS_FALLBACK[m[1]];
    }
    return resolveClassDisplayName(cid, cname, classNameById);
  };

  const results = [];
  for (const sid of verifiedIds) {
    const snap = await getDoc(doc(db, "students", sid));
    if (snap.exists()) {
      const data = snap.data();
      if (data.institutionId === instId && data.status !== "deleted") {
        const resolvedClassName = await resolveClassLabel(data.classId, data.className);
        results.push({
          id: snap.id,
          ...data,
          className: resolvedClassName || data.className || "",
        });
      }
    }
  }
  return results;
}

// ============================================================================
// 3. Child Attendance
// ============================================================================
export async function loadChildAttendance(session, studentId) {
  const instId = instIdOf(session);
  assertVerifiedChild(session, studentId);
  const rows = await fetchByInstitution("attendance", instId, [where("studentId", "==", studentId)]);
  const sorted = sortByDateDesc(rows, "date");

  const summary = { total: sorted.length, present: 0, absent: 0, late: 0, leave: 0, rate: 0 };
  for (const r of sorted) {
    const st = String(r.attendanceStatus || r.status || "").toLowerCase();
    if (st === "present") summary.present += 1;
    else if (st === "absent") summary.absent += 1;
    else if (st === "late") summary.late += 1;
    else if (st === "leave") summary.leave += 1;
  }
  summary.rate = summary.total > 0 ? Number((((summary.present + summary.late) / summary.total) * 100).toFixed(1)) : 0;
  return { records: sorted, summary };
}

// ============================================================================
// 4. Daily Learning Reports & Homework
// ============================================================================
export async function loadChildLessons(session, studentId, classId = "") {
  const instId = instIdOf(session);
  assertVerifiedChild(session, studentId);
  const all = await fetchByInstitution("lessons", instId);
  const filtered = all.filter((l) => {
    if (l.studentId && l.studentId === studentId) return true;
    if (classId && l.classId === classId) return true;
    return false;
  });
  return sortByDateDesc(filtered, "date");
}

// ============================================================================
// 5. Quran, Hifz & Nazera Progress
// ============================================================================
export async function loadChildQuranProgress(session, studentId) {
  const instId = instIdOf(session);
  assertVerifiedChild(session, studentId);
  const rows = await fetchByInstitution("academic_records", instId, [where("studentId", "==", studentId)]);
  const sorted = sortByDateDesc(rows, "date");
  return {
    all: sorted,
    hifz: sorted.filter((r) => String(r.track || r.category || "").toLowerCase().includes("hifz")),
    nazera: sorted.filter((r) => String(r.track || r.category || "").toLowerCase().includes("nazera")),
    others: sorted.filter((r) => {
      const t = String(r.track || r.category || "").toLowerCase();
      return !t.includes("hifz") && !t.includes("nazera");
    }),
  };
}

// ============================================================================
// 6. Published Examination Results Only
// ============================================================================
export async function loadChildPublishedResults(session, studentId) {
  const instId = instIdOf(session);
  assertVerifiedChild(session, studentId);
  const rows = await fetchByInstitution("results", instId, [where("studentId", "==", studentId)]);
  return rows.filter((r) => r.published === true || String(r.status || "").toLowerCase() === "published");
}

export async function loadChildRoutineAndCalendar(session, classId = "") {
  const instId = instIdOf(session);
  const [routines, exams, notices] = await Promise.all([
    fetchByInstitution("routines", instId),
    fetchByInstitution("exams", instId),
    fetchByInstitution("notices", instId),
  ]);
  const classRoutines = classId ? routines.filter((r) => r.classId === classId) : routines;
  const calendarNotices = notices.filter((n) => {
    const c = String(n.category || "").toLowerCase();
    return c.includes("holiday") || c.includes("calendar") || c.includes("exam") || c.includes("ছুটি") || c.includes("পরীক্ষা");
  });
  return {
    routines: classRoutines,
    exams: sortByDateDesc(exams, "startDate"),
    calendarNotices: sortByDateDesc(calendarNotices, "createdAt"),
  };
}

// ============================================================================
// 7. Fees, Invoices, Payments & Honest Online Payment Prep (Integer Paisa)
// ============================================================================
export async function loadChildFeesAndPayments(session, studentId) {
  const instId = instIdOf(session);
  assertVerifiedChild(session, studentId);
  const [invoices, payments, feeTypes] = await Promise.all([
    fetchByInstitution("invoices", instId, [where("studentId", "==", studentId)]),
    fetchByInstitution("payments", instId, [where("studentId", "==", studentId)]),
    fetchByInstitution("fee_types", instId),
  ]);

  const payablePaisa = invoices.reduce((acc, inv) => {
    const total = toPaisa(inv.totalAmount ?? inv.amount ?? 0);
    const disc = toPaisa(inv.discountAmount ?? 0);
    return acc + Math.max(0, total - disc);
  }, 0);
  const paidPaisa = payments.reduce((acc, p) => acc + toPaisa(p.amount ?? 0), 0);
  const duePaisa = Math.max(0, payablePaisa - paidPaisa);

  return {
    invoices: sortByDateDesc(invoices, "dueDate"),
    payments: sortByDateDesc(payments, "paidAt"),
    feeTypes,
    totals: {
      payable: fromPaisa(payablePaisa),
      paid: fromPaisa(paidPaisa),
      due: fromPaisa(duePaisa),
    },
  };
}

export async function prepareOnlinePaymentIntent(session, { studentId, invoiceId, amount, method }) {
  assertVerifiedChild(session, studentId);
  const amtPaisa = toPaisa(amount);
  if (amtPaisa <= 0) throw new Error("বৈধ পরিশোধযোগ্য পরিমাণ লিখুন।");

  if (!ONLINE_PAYMENT_GATEWAY_ENABLED) {
    return {
      ok: false,
      status: "gateway_not_configured",
      message:
        "অনলাইন পেমেন্ট গেটওয়ে এখনো সংযুক্ত করা হয়নি। কোনো পেমেন্ট সফল হিসেবে চিহ্নিত করা হয়নি। অনুগ্রহ করে মাদরাসা হিসাব বিভাগে Cash / Bank / MFS-এর মাধ্যমে পরিশোধ করুন।",
      amount: fromPaisa(amtPaisa),
      invoiceId,
      method,
    };
  }
  return { ok: false, status: "server_verification_required" };
}

// ============================================================================
// 8. Leave Application Workflow
//    Residential: Guardian -> Mushrif (pending_mushref) -> Admin -> Gatekeeper
//    Non-residential: Guardian -> Admin (pending_admin) -> Gatekeeper (if applicable)
// ============================================================================
export async function loadChildLeaves(session, studentId) {
  const instId = instIdOf(session);
  assertVerifiedChild(session, studentId);
  const rows = await fetchByInstitution("leave_requests", instId, [where("studentId", "==", studentId)]);
  return sortByDateDesc(rows, "startDate");
}

export async function submitLeaveApplication(session, payload) {
  const instId = instIdOf(session);
  assertVerifiedChild(session, payload.studentId);

  if (!payload.startDate || !payload.endDate) throw new Error("শুরু এবং শেষের তারিখ নির্বাচন করুন।");
  if (payload.endDate < payload.startDate) throw new Error("শেষের তারিখ শুরুর তারিখের আগে হতে পারবে না।");
  if (!String(payload.reason || "").trim()) throw new Error("ছুটির কারণ উল্লেখ করুন।");

  const initialStatus = "pending_teacher";
  const docRef = await addDoc(collection(db, "leave_requests"), {
    institutionId: instId,
    studentId: payload.studentId,
    studentName: payload.studentName || "",
    applicantUid: session.uid,
    applicantRole: "guardian",
    isResidential: Boolean(payload.isResidential),
    leaveType: payload.leaveType || "personal",
    startDate: payload.startDate,
    endDate: payload.endDate,
    reason: String(payload.reason).trim(),
    attachmentUrl: payload.attachmentUrl || "",
    status: initialStatus,
    workflowTrail: [
      { step: "guardian_submitted", by: session.uid, at: new Date().toISOString() },
    ],
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });

  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: "guardian",
    action: "guardian_leave_submitted",
    targetCollection: "leave_requests",
    targetId: docRef.id,
    details: { studentId: payload.studentId, initialStatus },
  });

  return { id: docRef.id, status: initialStatus };
}

// ============================================================================
// 9. Residential Info (Mushrif Integration)
// ============================================================================
export async function loadChildResidentialInfo(session, studentId) {
  const instId = instIdOf(session);
  assertVerifiedChild(session, studentId);
  const [resRows, meals, gateLogs, leaves] = await Promise.all([
    fetchByInstitution("residential", instId, [where("studentId", "==", studentId)]),
    fetchByInstitution("meals", instId),
    fetchByInstitution("gate_logs", instId, [where("studentId", "==", studentId)]),
    fetchByInstitution("leave_requests", instId, [where("studentId", "==", studentId)]),
  ]);

  let room = null;
  const activeRes = resRows[0] || null;
  if (activeRes?.roomId) {
    const rSnap = await getDoc(doc(db, "rooms", activeRes.roomId));
    if (rSnap.exists() && rSnap.data().institutionId === instId) room = { id: rSnap.id, ...rSnap.data() };
  }

  return {
    residential: activeRes,
    room,
    meals: sortByDateDesc(meals, "date").slice(0, 14),
    gateLogs: sortByDateDesc(gateLogs, "timestamp").slice(0, 20),
    approvedLeaves: leaves.filter((l) => String(l.status || "").toLowerCase() === "approved"),
  };
}

// ============================================================================
// 10. Notices, Notifications & Complaints
// ============================================================================
export async function loadNoticesAndNotifications(session) {
  const instId = instIdOf(session);
  const [notices, notifications] = await Promise.all([
    fetchByInstitution("notices", instId),
    fetchByInstitution("notifications", instId, [where("recipientUid", "==", session.uid)]),
  ]);
  const guardianNotices = notices.filter((n) => {
    const audience = n.audience || n.targetRoles || [];
    if (!Array.isArray(audience) || !audience.length) return true;
    return audience.includes("all") || audience.includes("guardian");
  });
  return {
    notices: sortByDateDesc(guardianNotices, "createdAt"),
    notifications: sortByDateDesc(notifications, "createdAt"),
  };
}

export async function markNotificationRead(session, notificationId) {
  const instId = instIdOf(session);
  const ref = doc(db, "notifications", notificationId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const data = snap.data();
  if (data.institutionId !== instId || data.recipientUid !== session.uid) {
    throw new Error("অননুমোদিত নোটিফিকেশন অ্যাক্সেস।");
  }
  await updateDoc(ref, { isRead: true, readAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: session.uid });
}

export async function loadGuardianComplaints(session) {
  const instId = instIdOf(session);
  const rows = await fetchByInstitution("complaints", instId, [where("submittedByUid", "==", session.uid)]);
  return sortByDateDesc(rows, "createdAt");
}

export async function submitGuardianComplaint(session, payload) {
  const instId = instIdOf(session);
  if (payload.studentId) assertVerifiedChild(session, payload.studentId);
  if (!String(payload.subject || "").trim() || !String(payload.description || "").trim()) {
    throw new Error("বিষয় এবং বিবরণ পূরণ করুন।");
  }
  const ref = await addDoc(collection(db, "complaints"), {
    institutionId: instId,
    submittedByUid: session.uid,
    submittedByRole: "guardian",
    studentId: payload.studentId || "",
    targetRole: payload.targetRole || "admin",
    category: payload.category || "general",
    subject: String(payload.subject).trim(),
    description: String(payload.description).trim(),
    attachmentUrl: payload.attachmentUrl || "",
    status: "open",
    adminReply: "",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });

  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: "guardian",
    action: "guardian_complaint_submitted",
    targetCollection: "complaints",
    targetId: ref.id,
    details: { targetRole: payload.targetRole || "admin", category: payload.category || "general" },
  });
  return ref.id;
}

// ============================================================================
// 11. Printable PDF Reports
// ============================================================================
export function printHtmlReport(title, subtitle, bodyHtml) {
  const win = window.open("", "_blank", "width=900,height=700");
  if (!win) {
    alert("প্রিন্ট উইন্ডো খোলা যায়নি। ব্রাউজারে Pop-up অনুমতি দিন।");
    return;
  }
  win.document.write(`<!doctype html>
<html lang="bn">
<head>
<meta charset="utf-8" />
<title>${esc(title)}</title>
<style>
  body { font-family: 'Noto Sans Bengali', Arial, sans-serif; padding: 24px; color: #163026; }
  .hdr { border-bottom: 3px solid #0b6e4f; padding-bottom: 10px; margin-bottom: 18px; }
  .hdr h1 { margin: 0; color: #0b6e4f; font-size: 22px; }
  .hdr p { margin: 4px 0 0; color: #476357; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  th, td { border: 1px solid #cbd5cf; padding: 8px 10px; text-align: left; font-size: 13px; }
  th { background: #e8f5ee; color: #0b6e4f; }
  .meta { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 8px; margin-bottom: 14px; font-size: 13px; }
  @media print { button { display: none; } }
</style>
</head>
<body>
  <div class="hdr">
    <h1>${esc(title)}</h1>
    <p>${esc(subtitle)}</p>
  </div>
  ${bodyHtml}
  <p style="margin-top:24px;font-size:11px;color:#6b7d74;">মাদ্রাসা ম্যানেজমেন্ট ERP — অভিভাবক পোর্টাল | প্রিন্ট তারিখ: ${new Date().toLocaleDateString("bn-BD")}</p>
  <button onclick="window.print()" style="margin-top:10px;padding:8px 16px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">প্রিন্ট / PDF সংরক্ষণ</button>
</body>
</html>`);
  win.document.close();
}
