/**
 * Gatekeeper Panel & Gate Security Management Service (Phase 09 — Full Specification)
 * Strictly scoped to session.institutionId. Zero financial access, zero leave approval rights,
 * zero student admission edits. Every gate operation is audit-logged and duplicate-protected.
 *
 * QR Code policy: QR identifies student ONLY; exit permission is ALWAYS verified
 * against Admin/Mushrif-approved leave_requests + Guardian/Handover verification.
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
import { writeAuditLog } from "../audit-service.js";

function instIdOf(session) {
  if (!session?.institutionId) throw new Error("প্রতিষ্ঠান আইডি পাওয়া যায়নি।");
  return session.institutionId;
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function nowTimeStr() {
  return new Date().toISOString().slice(11, 16);
}

async function fetchByInst(colName, institutionId, extra = []) {
  const q = query(
    collection(db, colName),
    where("institutionId", "==", institutionId),
    ...extra
  );
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((r) => r.status !== "deleted");
}

function sortDesc(rows, field = "timestamp") {
  return [...rows].sort((a, b) =>
    String(b?.[field] || b?.createdAt?.seconds || "").localeCompare(
      String(a?.[field] || a?.createdAt?.seconds || "")
    )
  );
}

function maskIdNumber(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s.length <= 4) return "****";
  return "*".repeat(Math.max(0, s.length - 4)) + s.slice(-4);
}


async function completeLeaveActionNotifications(institutionId, leaveId, uid) {
  if (!leaveId) return;
  const rows = await fetchByInst("notifications", institutionId, [where("leaveId", "==", leaveId)]);
  await Promise.all(rows.filter((n) => n.actionRequired === true && n.actionCompleted !== true).map((n) =>
    updateDoc(doc(db, "notifications", n.id), { actionCompleted: true, actionCompletedAt: serverTimestamp(), actionCompletedBy: uid, updatedAt: serverTimestamp(), updatedBy: uid })
  ));
}

function generatePassNumber() {
  const d = todayStr().replace(/-/g, "");
  const r = Math.floor(1000 + Math.random() * 9000);
  return `VP-${d}-${r}`;
}

export const INCIDENT_CATEGORIES = Object.freeze([
  { id: "student_missing", label: "শিক্ষার্থী নিখোঁজ (Student Missing)" },
  { id: "unauthorized_exit_attempt", label: "অননুমোদিত বের হওয়ার চেষ্টা" },
  { id: "unauthorized_visitor", label: "অননুমোদিত ভিজিটর" },
  { id: "medical_emergency", label: "জরুরি চিকিৎসা পরিস্থিতি (Medical Emergency)" },
  { id: "security_incident", label: "নিরাপত্তা ঘটনা (Security Incident)" },
  { id: "fire_emergency", label: "অগ্নি/জরুরি অবস্থা (Fire/Emergency)" },
  { id: "other_incident", label: "অন্যান্য ঘটনা" },
]);

// ============================================================================
// 1. Student Identification & Guardian Verification (Read-Only)
// ============================================================================
export async function searchStudentsForGate(session, keyword = "") {
  const instId = instIdOf(session);
  const [students, guardians, residential] = await Promise.all([
    fetchByInst("students", instId),
    fetchByInst("guardians", instId),
    fetchByInst("residential", instId),
  ]);
  const resByStu = new Map(residential.map((r) => [r.studentId, r]));
  const gByStu = new Map();
  for (const g of guardians) {
    for (const sid of Array.isArray(g.linkedStudentIds) ? g.linkedStudentIds : []) {
      gByStu.set(sid, g);
    }
  }
  const kw = String(keyword || "").trim().toLowerCase();
  return students
    .filter(
      (s) =>
        !kw ||
        `${s.studentCode || s.id} ${s.nameBn || ""} ${s.nameEn || ""} ${s.className || s.classId || ""} ${s.roll || ""} ${s.guardianPhone || ""}`
          .toLowerCase()
          .includes(kw)
    )
    .slice(0, 50)
    .map((s) => {
      const r = resByStu.get(s.id) || null;
      return {
        ...s,
        roomNumber: r?.roomNumber || s.roomNumber || "-",
        building: r?.building || "-",
        verifiedGuardian: gByStu.get(s.id) || null,
      };
    });
}

// ============================================================================
// 2. Leave Verification (Pending / Rejected / Expired blocked!)
// ============================================================================
export function evaluateLeaveEligibility(leave, today = todayStr()) {
  const st = String(leave?.status || "").toLowerCase();
  if (st === "pending_teacher" || st === "pending_mushref" || st === "pending_admin" || st === "pending") {
    return { allowed: false, reason: "Pending Leave দিয়ে স্বাভাবিক Exit অনুমোদন করা যাবে না।" };
  }
  if (st === "rejected") {
    return { allowed: false, reason: "Rejected Leave দিয়ে Exit করা যাবে না।" };
  }
  if (st === "exited" || st === "completed") {
    return { allowed: false, reason: "এই ছুটির বিপরীতে ইতিমধ্যে Exit সম্পন্ন/সমাপ্ত হয়েছে।" };
  }
  if (!["approved", "approved_for_gate"].includes(st)) {
    return { allowed: false, reason: `অবৈধ অনুমোদন অবস্থা (${st || "unknown"})।` };
  }
  if (leave.endDate && String(leave.endDate) < today) {
    return { allowed: false, reason: "অনুমোদনের মেয়াদ শেষ (Expired) — পুনরায় Verification প্রয়োজন।" };
  }
  return { allowed: true, reason: "অনুমোদিত ও বৈধ" };
}

export async function listLeavesForGateVerification(session) {
  const instId = instIdOf(session);
  const leaves = sortDesc(await fetchByInst("leave_requests", instId), "startDate");
  const today = todayStr();
  return leaves.map((l) => ({
    ...l,
    eligibility: evaluateLeaveEligibility(l, today),
  }));
}

// ============================================================================
// 3. Student Entry Management (Individual, Bulk & Duplicate-Time Prevention)
// ============================================================================
export async function recordStudentEntry(session, { studentId, studentName, className, entryType, remarks }) {
  const instId = instIdOf(session);
  if (!studentId) throw new Error("শিক্ষার্থী নির্বাচন করুন।");

  const today = todayStr();
  const existing = await fetchByInst("gate_logs", instId, [
    where("studentId", "==", studentId),
    where("type", "==", "entry"),
    where("date", "==", today),
  ]);
  const nowMs = Date.now();
  const dupRecent = existing.find((e) => {
    const t = Date.parse(e.timestamp || "");
    return Number.isFinite(t) && Math.abs(nowMs - t) < 10 * 60 * 1000; // 10-min duplicate window
  });
  if (dupRecent) {
    throw new Error("একই সময়ের মধ্যে এই শিক্ষার্থীর Entry ইতিমধ্যে রেকর্ড করা হয়েছে (ডুপ্লিকেট প্রতিরোধ)।");
  }

  const ref = await addDoc(collection(db, "gate_logs"), {
    institutionId: instId,
    studentId,
    studentName: studentName || "",
    className: className || "",
    type: "entry",
    entryType: entryType || "regular",
    date: today,
    time: nowTimeStr(),
    timestamp: new Date().toISOString(),
    verifiedByUid: session.uid,
    verifiedByName: session.displayName || "Gatekeeper",
    remarks: String(remarks || "").trim(),
    status: "inside",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });

  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "student_entry_recorded",
    targetCollection: "gate_logs",
    targetId: ref.id,
    details: { studentId, entryType: entryType || "regular" },
  });
  return ref.id;
}

export async function recordBulkStudentEntry(session, students, entryType = "regular") {
  let ok = 0;
  let skipped = 0;
  for (const s of students || []) {
    try {
      await recordStudentEntry(session, {
        studentId: s.id,
        studentName: s.nameBn || s.nameEn || "",
        className: s.className || s.classId || "",
        entryType,
        remarks: "Bulk Entry",
      });
      ok += 1;
    } catch {
      skipped += 1;
    }
  }
  return { ok, skipped };
}

// ============================================================================
// 4. Student Exit + Guardian Identity Verification + Handover Record
// ============================================================================
export async function recordStudentExitWithHandover(session, payload) {
  const instId = instIdOf(session);
  const { leaveId, guardianName, relationship, verificationMethod, authorizationRef, remarks } = payload;
  if (!leaveId) throw new Error("Approved Leave Reference প্রয়োজন।");
  if (!String(guardianName || "").trim()) {
    throw new Error("অভিভাবক/অনুমোদিত ব্যক্তির নাম ও পরিচয় যাচাই বাধ্যতামূলক।");
  }

  const leaveRef = doc(db, "leave_requests", leaveId);
  const leaveSnap = await getDoc(leaveRef);
  if (!leaveSnap.exists() || leaveSnap.data().institutionId !== instId) {
    throw new Error("ছুটির আবেদন পাওয়া যায়নি।");
  }
  const leave = leaveSnap.data();
  const check = evaluateLeaveEligibility(leave, todayStr());
  if (!check.allowed) {
    await notifyRoles(instId, session.uid, ["admin", "mushref"], "অননুমোদিত Exit চেষ্টা", `${leave.studentName || leave.studentId}: ${check.reason}`, leave.studentId);
    throw new Error(check.reason);
  }

  // Single Active Exit enforcement
  const activeOutside = await fetchByInst("gate_logs", instId, [
    where("type", "==", "exit"),
    where("status", "==", "outside"),
  ]);
  if (activeOutside.some((g) => g.leaveId === leaveId || g.studentId === leave.studentId)) {
    throw new Error("এই শিক্ষার্থীর ইতিমধ্যে একটি সক্রিয় Exit রেকর্ড (বাইরে অবস্থান) রয়েছে।");
  }

  const exitIso = new Date().toISOString();
  const expectedReturn = leave.expectedReturnTime || `${leave.endDate || todayStr()}T23:59:00`;

  const exitRef = await addDoc(collection(db, "gate_logs"), {
    institutionId: instId,
    leaveId,
    studentId: leave.studentId,
    studentName: leave.studentName || "",
    className: leave.className || "",
    roomNumber: leave.roomNumber || "",
    type: "exit",
    date: todayStr(),
    time: nowTimeStr(),
    timestamp: exitIso,
    expectedReturnTime: expectedReturn,
    destination: leave.destination || "",
    guardianName: String(guardianName).trim(),
    guardianRelationship: String(relationship || "").trim(),
    verificationMethod: verificationMethod || "mobile_confirmation",
    authorizationRef: String(authorizationRef || "").trim(),
    verifiedByUid: session.uid,
    verifiedByName: session.displayName || "Gatekeeper",
    remarks: String(remarks || "").trim(),
    status: "outside",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });

  // Handover Record (separate collection for strict chain of custody)
  const handoverRef = await addDoc(collection(db, "handover_records"), {
    institutionId: instId,
    exitGateLogId: exitRef.id,
    leaveId,
    studentId: leave.studentId,
    studentName: leave.studentName || "",
    handoverPerson: String(guardianName).trim(),
    relationship: String(relationship || "").trim(),
    verificationMethod: verificationMethod || "mobile_confirmation",
    authorizationRef: String(authorizationRef || "").trim(),
    handoverDate: todayStr(),
    handoverTime: nowTimeStr(),
    gatekeeperUid: session.uid,
    gatekeeperName: session.displayName || "Gatekeeper",
    remarks: String(remarks || "").trim(),
    status: "completed",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });

  const nextTrail = [
    ...(Array.isArray(leave.workflowTrail) ? leave.workflowTrail : []),
    {
      step: "exited_gate_pass",
      by: session.uid,
      role: "gatekeeper",
      at: exitIso,
      remarks: `${guardianName} (${relationship || "অভিভাবক"})-এর নিকট হস্তান্তর ও গেট পাস সম্পন্ন।`,
    },
  ];

  await updateDoc(leaveRef, {
    status: "exited",
    gateReleased: true,
    gateReleasedBy: session.uid,
    gateReleasedByName: session.displayName || "Gatekeeper",
    gateReleasedAt: exitIso,
    gateStatusLabel: "গেট পাস — বের হয়েছে",
    workflowTrail: nextTrail,
    lastGateLogId: exitRef.id,
    lastHandoverId: handoverRef.id,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });

  await notifyRoles(
    instId,
    session.uid,
    ["mushref", "admin", "teacher", "guardian"],
    "গেট পাস: শিক্ষার্থী গেট দিয়ে বের হয়েছে",
    `${leave.studentName || leave.studentId} — ${guardianName} (${relationship || "অভিভাবক"})-এর নিকট হস্তান্তর করে গেট পাস দেওয়া হয়েছে।`,
    leave.studentId
  );

  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "student_exit_and_handover",
    targetCollection: "gate_logs",
    targetId: exitRef.id,
    details: { leaveId, handoverId: handoverRef.id, studentId: leave.studentId },
  });
  return { exitId: exitRef.id, handoverId: handoverRef.id };
}

// ============================================================================
// 5. Student Return Management (Prevents duplicate active return)
// ============================================================================
export async function recordStudentReturn(session, { gateLogId, lateReason, remarks }) {
  const instId = instIdOf(session);
  const logRef = doc(db, "gate_logs", gateLogId);
  const snap = await getDoc(logRef);
  if (!snap.exists() || snap.data().institutionId !== instId) {
    throw new Error("Exit রেকর্ড পাওয়া যায়নি।");
  }
  const g = snap.data();
  if (g.status === "returned" || g.returnedAt) {
    throw new Error("এই Exit রেকর্ডের বিপরীতে Return ইতিমধ্যে সম্পন্ন হয়েছে (ডুপ্লিকেট প্রতিরোধ)।");
  }

  const returnIso = new Date().toISOString();
  const isLate = Boolean(g.expectedReturnTime && returnIso > String(g.expectedReturnTime));

  await updateDoc(logRef, {
    status: "returned",
    returnedAt: returnIso,
    returnDate: todayStr(),
    returnTime: nowTimeStr(),
    isLateReturn: isLate,
    lateReason: isLate ? String(lateReason || "").trim() : "",
    returnRemarks: String(remarks || "").trim(),
    returnedVerifiedByUid: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });

  // Also append return register entry linked to exit record
  await addDoc(collection(db, "gate_logs"), {
    institutionId: instId,
    linkedExitId: gateLogId,
    leaveId: g.leaveId || "",
    studentId: g.studentId,
    studentName: g.studentName || "",
    className: g.className || "",
    roomNumber: g.roomNumber || "",
    type: "return",
    date: todayStr(),
    time: nowTimeStr(),
    timestamp: returnIso,
    isLateReturn: isLate,
    lateReason: isLate ? String(lateReason || "").trim() : "",
    verifiedByUid: session.uid,
    verifiedByName: session.displayName || "Gatekeeper",
    remarks: String(remarks || "").trim(),
    status: "completed",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });

  if (g.leaveId) {
    await updateDoc(doc(db, "leave_requests", g.leaveId), {
      status: "completed",
      completedAt: returnIso,
      updatedAt: serverTimestamp(),
      updatedBy: session.uid,
    });
    await completeLeaveActionNotifications(instId, g.leaveId, session.uid);
  }

  await notifyRoles(
    instId,
    session.uid,
    isLate ? ["mushref", "admin"] : ["mushref"],
    isLate ? "দেরিতে ফেরা (Late Return) সতর্কতা" : "শিক্ষার্থী ফিরে এসেছে",
    `${g.studentName || g.studentId} ${isLate ? "নির্ধারিত সময়ের পরে" : "নিরাপদে"} মাদরাসায় ফিরে এসেছে।`,
    g.studentId
  );

  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "student_return_recorded",
    targetCollection: "gate_logs",
    targetId: gateLogId,
    details: { studentId: g.studentId, isLate },
  });

  return { isLate, returnedAt: returnIso };
}

// ============================================================================
// 6. Outside Student Monitoring
// ============================================================================
export async function getGateMonitoringData(session) {
  const instId = instIdOf(session);
  const logs = sortDesc(await fetchByInst("gate_logs", instId), "timestamp");
  const today = todayStr();
  const nowIso = new Date().toISOString();

  const exitLogs = logs.filter((l) => l.type === "exit");
  const activeOutside = exitLogs.filter((l) => l.status === "outside");
  const dueToday = activeOutside.filter((l) => String(l.expectedReturnTime || "").startsWith(today));
  const lateReturns = activeOutside.filter((l) => l.expectedReturnTime && String(l.expectedReturnTime) < nowIso);
  const returnedList = exitLogs.filter((l) => l.status === "returned");

  return {
    logs,
    entryLogs: logs.filter((l) => l.type === "entry"),
    exitLogs,
    returnLogs: logs.filter((l) => l.type === "return"),
    activeOutside,
    dueToday,
    lateReturns,
    returnedList,
  };
}

// ============================================================================
// 7. Visitor Management (with Visitor Pass Number + Masked ID)
// ============================================================================
export async function listVisitors(session) {
  const instId = instIdOf(session);
  return sortDesc(await fetchByInst("visitors", instId), "checkInAt");
}

export async function checkInVisitor(session, payload) {
  const instId = instIdOf(session);
  if (!String(payload.name || "").trim() || !String(payload.purpose || "").trim()) {
    throw new Error("ভিজিটরের নাম ও আগমনের উদ্দেশ্য লিখুন।");
  }
  const passNumber = generatePassNumber();
  const ref = await addDoc(collection(db, "visitors"), {
    institutionId: instId,
    passNumber,
    name: String(payload.name).trim(),
    phone: String(payload.phone || "").trim(),
    idNumberMasked: maskIdNumber(payload.idNumber),
    address: String(payload.address || "").trim(),
    purpose: String(payload.purpose).trim(),
    meetPerson: String(payload.meetPerson || "").trim(),
    department: String(payload.department || "").trim(),
    idVerified: Boolean(payload.idVerified),
    approvalStatus: payload.approvalStatus || "approved",
    date: todayStr(),
    checkInAt: new Date().toISOString(),
    checkOutAt: "",
    remarks: String(payload.remarks || "").trim(),
    status: "inside",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });

  await notifyRoles(instId, session.uid, ["admin"], "ভিজিটর Check-In", `${payload.name} (পাস: ${passNumber}) — ${payload.purpose}`, "");
  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "visitor_checked_in",
    targetCollection: "visitors",
    targetId: ref.id,
    details: { passNumber, purpose: payload.purpose },
  });
  return { id: ref.id, passNumber };
}

export async function checkOutVisitor(session, visitorId) {
  const instId = instIdOf(session);
  const ref = doc(db, "visitors", visitorId);
  const snap = await getDoc(ref);
  if (!snap.exists() || snap.data().institutionId !== instId) throw new Error("ভিজিটর পাওয়া যায়নি।");
  await updateDoc(ref, {
    status: "left",
    checkOutAt: new Date().toISOString(),
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });
  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "visitor_checked_out",
    targetCollection: "visitors",
    targetId: visitorId,
  });
}

// ============================================================================
// 8. Teacher & Employee Entry/Exit (Separate from official Attendance!)
// ============================================================================
export async function listStaffGateLogs(session) {
  const instId = instIdOf(session);
  return sortDesc(await fetchByInst("staff_gate_logs", instId), "timestamp");
}

export async function recordStaffGateLog(session, payload) {
  const instId = instIdOf(session);
  if (!String(payload.personName || "").trim()) throw new Error("শিক্ষক/কর্মচারীর নাম দিন।");
  const ref = await addDoc(collection(db, "staff_gate_logs"), {
    institutionId: instId,
    staffRole: payload.staffRole || "teacher",
    employeeCode: String(payload.employeeCode || "").trim(),
    personName: String(payload.personName).trim(),
    designation: String(payload.designation || "").trim(),
    actionType: payload.actionType || "entry",
    date: todayStr(),
    time: nowTimeStr(),
    timestamp: new Date().toISOString(),
    remarks: String(payload.remarks || "").trim(),
    verifiedByUid: session.uid,
    status: "recorded",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });
  return ref.id;
}

// ============================================================================
// 9. Emergency Incident Management (7 Categories)
// ============================================================================
export async function listIncidents(session) {
  const instId = instIdOf(session);
  return sortDesc(await fetchByInst("incident_reports", instId), "timestamp");
}

export async function reportIncident(session, payload) {
  const instId = instIdOf(session);
  if (!String(payload.description || "").trim()) throw new Error("ঘটনার বিস্তারিত বিবরণ লিখুন।");
  const incidentId = `INC-${todayStr().replace(/-/g, "")}-${Math.floor(100 + Math.random() * 900)}`;
  const ref = await addDoc(collection(db, "incident_reports"), {
    institutionId: instId,
    incidentId,
    incidentType: payload.incidentType || "security_incident",
    location: String(payload.location || "").trim(),
    involvedPerson: String(payload.involvedPerson || "").trim(),
    description: String(payload.description).trim(),
    immediateAction: String(payload.immediateAction || "").trim(),
    reportedByUid: session.uid,
    reportedByName: session.displayName || "Gatekeeper",
    timestamp: new Date().toISOString(),
    date: todayStr(),
    time: nowTimeStr(),
    status: "open",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });

  await notifyRoles(
    instId,
    session.uid,
    ["admin", "mushref"],
    `🚨 জরুরি নিরাপত্তা ঘটনা (${incidentId})`,
    `${payload.incidentType || "security"}: ${String(payload.description).trim()}`,
    ""
  );

  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "incident_reported",
    targetCollection: "incident_reports",
    targetId: ref.id,
    details: { incidentId, incidentType: payload.incidentType },
  });
  return { id: ref.id, incidentId };
}

// ============================================================================
// 10. Handover History & Dashboard Overview
// ============================================================================
export async function listHandovers(session) {
  const instId = instIdOf(session);
  return sortDesc(await fetchByInst("handover_records", instId), "handoverDate");
}

async function notifyRoles(instId, actorUid, roles, title, message, studentId = "") {
  await Promise.all(
    roles.map((r) =>
      addDoc(collection(db, "notifications"), {
        institutionId: instId,
        recipientRole: r,
        studentId,
        title,
        message,
        isRead: false,
        status: "active",
        createdAt: serverTimestamp(),
        createdBy: actorUid,
      })
    )
  );
}

export async function loadGatekeeperDashboard(session) {
  const today = todayStr();
  const [mon, leaves, visitors, staffLogs, incidents] = await Promise.all([
    getGateMonitoringData(session),
    listLeavesForGateVerification(session),
    listVisitors(session),
    listStaffGateLogs(session),
    listIncidents(session),
  ]);
  const todayEntries = mon.entryLogs.filter((l) => l.date === today).length;
  const todayExits = mon.exitLogs.filter((l) => l.date === today).length;
  return {
    todayEntries,
    todayExits,
    activeOutside: mon.activeOutside.length,
    dueToday: mon.dueToday.length,
    lateReturns: mon.lateReturns.length,
    approvedLeaves: leaves.filter((l) => l.eligibility.allowed).length,
    todayVisitors: visitors.filter((v) => v.date === today).length,
    activeVisitors: visitors.filter((v) => v.status === "inside").length,
    staffToday: staffLogs.filter((s) => s.date === today).length,
    openIncidents: incidents.filter((i) => i.status === "open").length,
    recentLogs: mon.logs.slice(0, 10),
  };
}


/**
 * Explicitly mark an approved leave as NOT released at the gate (held/denied).
 * Ensures "approved" does NOT imply automatic gate exit.
 */
export async function holdStudentExit(session, { leaveId, reason }) {
  const instId = instIdOf(session);
  if (!leaveId) throw new Error("ছুটির আবেদনের আইডি প্রয়োজন।");
  const holdReason = String(reason || "গেটকিপার কর্তৃক যাচাই স্থগিত রাখা হয়েছে।").trim();
  const leaveRef = doc(db, "leave_requests", leaveId);
  const leaveSnap = await getDoc(leaveRef);
  if (!leaveSnap.exists() || leaveSnap.data().institutionId !== instId) {
    throw new Error("ছুটির আবেদন পাওয়া যায়নি।");
  }
  const leave = leaveSnap.data();
  const holdIso = new Date().toISOString();
  const nextTrail = [
    ...(Array.isArray(leave.workflowTrail) ? leave.workflowTrail : []),
    { step: "gate_held", by: session.uid, role: "gatekeeper", at: holdIso, remarks: holdReason },
  ];
  await updateDoc(leaveRef, {
    status: "gate_held",
    gateReleased: false,
    gateHoldReason: holdReason,
    gateStatusLabel: "গেটকিপার ছাড়েননি / স্থগিত",
    workflowTrail: nextTrail,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });
  await notifyRoles(
    instId,
    session.uid,
    ["mushref", "admin", "teacher", "guardian"],
    "গেট আপডেট: শিক্ষার্থীকে এখনো ছাড়া হয়নি",
    `${leave.studentName || leave.studentId} — ${holdReason}`,
    leave.studentId
  );
  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "student_exit_held_by_gatekeeper",
    targetCollection: "leave_requests",
    targetId: leaveId,
    details: { studentId: leave.studentId, reason: holdReason },
  });
  return { status: "gate_held" };
}
