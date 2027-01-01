/**
 * Complete Teacher Panel Firestore Service (Phase 05)
 * - Strictly scoped to `institutionId` and teacher's `assignedClassIds`.
 * - Duplicate-protected batch attendance (`writeBatch`).
 * - Exam marks validation against Admin-set `fullMarks` & `passMarks`.
 * - Published result immutability guard.
 * - Immutable Audit Logging on all critical mutations.
 */
import {
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  setDoc,
  updateDoc,
  writeBatch,
  query,
  where,
  serverTimestamp,
  limit,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { initFirebase } from "../firebase-init.js";
import { logAuditEvent } from "../audit-service.js";
import { todayIsoDate, clearDashboardCache } from "../dashboard-service.js";

function isPrivilegedRole(role) {
  return ["developer", "super_admin", "admin"].includes(role);
}

function getStrictAssignedClassIds(session) {
  return Array.isArray(session.assignedClassIds) ? session.assignedClassIds.filter(Boolean) : [];
}

function assertClassAccess(session, classId) {
  if (isPrivilegedRole(session.role)) return;
  const assigned = getStrictAssignedClassIds(session);
  if (!assigned.length || !classId || !assigned.includes(classId)) {
    throw new Error(`অননুমোদিত শ্রেণি (${classId || "অনির্ধারিত"})! একজন শ্রেণি শিক্ষক কেবল নিজের নির্ধারিত শ্রেণির তথ্য দেখতে ও পরিচালনা করতে পারবেন।`);
  }
}

async function listInstDocs(colName, instId, extra = [], maxRows = 300) {
  const { db } = initFirebase();
  const q = query(collection(db, colName), where("institutionId", "==", instId), ...extra, limit(maxRows));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((r) => !r.isDeleted);
}

export async function loadTeacherProfile(session) {
  const list = await listInstDocs("teachers", session.institutionId, [], 200);
  return (
    list.find((t) => t.userUid === session.uid) ||
    list.find((t) => t.email && t.email === session.email) ||
    null
  );
}

export async function loadAssignedClasses(session) {
  const classes = await listInstDocs("classes", session.institutionId, [], 100);
  if (isPrivilegedRole(session.role)) return classes;
  const assigned = getStrictAssignedClassIds(session);
  if (assigned.length === 0) return [];
  return classes.filter((c) => assigned.includes(c.id));
}

export async function loadAssignedSubjects(session) {
  const subjects = await listInstDocs("subjects", session.institutionId, [], 200);
  if (isPrivilegedRole(session.role)) return subjects;
  const assigned = getStrictAssignedClassIds(session);
  return subjects.filter((s) => (assigned.length > 0 && assigned.includes(s.classId)) || s.teacherId === session.uid);
}

export async function loadClassStudents(session, classId = "", section = "") {
  const assigned = getStrictAssignedClassIds(session);
  if (!isPrivilegedRole(session.role)) {
    if (assigned.length === 0) return [];
    if (classId) assertClassAccess(session, classId);
  }
  const students = await listInstDocs("students", session.institutionId, [], 600);
  return students
    .filter((s) => {
      if (classId && s.classId !== classId) return false;
      if (!isPrivilegedRole(session.role) && !assigned.includes(s.classId)) return false;
      if (section && s.section !== section) return false;
      return true;
    })
    .sort((a, b) => (Number(a.rollNo) || 0) - (Number(b.rollNo) || 0));
}

export async function loadTeacherRoutines(session) {
  const routines = await listInstDocs("routines", session.institutionId, [], 200);
  if (isPrivilegedRole(session.role)) return routines;
  const assigned = getStrictAssignedClassIds(session);
  return routines.filter((r) => r.teacherId === session.uid || (assigned.length > 0 && assigned.includes(r.classId)));
}

export async function loadTeacherOverview(session) {
  const today = todayIsoDate();
  const [profile, classes, subjects, routines, attendance, lessons, quranLogs, exams, marks, notices, notifications] = await Promise.all([
    loadTeacherProfile(session),
    loadAssignedClasses(session),
    loadAssignedSubjects(session),
    loadTeacherRoutines(session),
    listInstDocs("attendance", session.institutionId, [where("date", "==", today)], 500),
    listInstDocs("lessons", session.institutionId, [], 50),
    listInstDocs("academic_records", session.institutionId, [], 50),
    listInstDocs("exams", session.institutionId, [], 20),
    listInstDocs("marks", session.institutionId, [], 200),
    listInstDocs("notices", session.institutionId, [], 10),
    listInstDocs("notifications", session.institutionId, [], 20),
  ]);

  const assigned = getStrictAssignedClassIds(session);
  const inScope = (r) => isPrivilegedRole(session.role) || (assigned.length > 0 && assigned.includes(r.classId));
  const scopedAtt = attendance.filter((a) => inScope(a) || (a.personType === "teacher" && a.personId === session.uid));
  const scopedLessons = lessons.filter(inScope);
  const scopedQuran = quranLogs.filter(inScope);
  const scopedMarks = marks.filter(inScope);
  const present = scopedAtt.filter((a) => a.state === "present").length;
  const absent = scopedAtt.filter((a) => a.state === "absent").length;
  const submittedExams = new Set(scopedMarks.map((m) => m.examId));
  const pendingMarksCount = exams.filter((e) => e.status !== "completed" && !submittedExams.has(e.id)).length;
  const myNotifs = notifications.filter((n) => (n.targetUids || []).includes(session.uid) || (n.targetRoles || []).includes("teacher"));

  return {
    profile,
    classes,
    subjects,
    routines,
    present,
    absent,
    pendingAttendance: classes.length > 0 && scopedAtt.length === 0 ? classes.length : 0,
    pendingMarksCount,
    lessons: scopedLessons.slice(0, 8),
    quranCount: scopedQuran.length,
    notices: notices.slice(0, 5),
    notifications: myNotifs.slice(0, 8),
  };
}

// ==================== BATCH ATTENDANCE (DUPLICATE-PROTECTED) ====================
export async function saveBatchAttendance(session, { classId, section = "", date, sessionName = "morning", entries }) {
  assertClassAccess(session, classId);
  const { db } = initFirebase();
  const batch = writeBatch(db);
  const saved = [];

  for (const entry of entries) {
    const detId = `student_${classId}_${date}_${sessionName}_${entry.studentId}`.replace(/[^a-zA-Z0-9_-]/g, "_");
    const ref = doc(db, "attendance", detId);
    batch.set(
      ref,
      {
        institutionId: session.institutionId,
        personType: "student",
        personId: entry.studentId,
        studentId: entry.studentId,
        studentName: entry.studentName || "",
        classId,
        section,
        date,
        session: sessionName,
        state: entry.state,
        remarks: entry.remarks || "",
        recordedBy: session.uid,
        isDeleted: false,
        status: "active",
        updatedAt: serverTimestamp(),
        updatedBy: session.uid,
        createdAt: serverTimestamp(),
        createdBy: session.uid,
      },
      { merge: true }
    );
    saved.push(detId);
  }

  await batch.commit();
  await logAuditEvent({
    institutionId: session.institutionId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "ATTENDANCE_BATCH",
    entityCollection: "attendance",
    entityId: `${classId}_${date}_${sessionName}`,
    summary: `Saved attendance for ${saved.length} students (${classId}, ${date}, ${sessionName})`,
  });
  clearDashboardCache();
  return saved.length;
}

export async function listAttendanceRecords(session, classId = "", date = "") {
  if (!isPrivilegedRole(session.role) && classId) assertClassAccess(session, classId);
  const extra = [];
  if (date) extra.push(where("date", "==", date));
  const rows = await listInstDocs("attendance", session.institutionId, extra, 500);
  const assigned = getStrictAssignedClassIds(session);
  return rows.filter((r) => {
    if (!isPrivilegedRole(session.role)) {
      const isOwnSelf = r.personType === "teacher" && r.personId === session.uid;
      if (!isOwnSelf && (!assigned.length || !assigned.includes(r.classId))) return false;
    }
    return !classId || r.classId === classId;
  });
}


// ==================== TEACHER SELF ATTENDANCE ====================
export async function saveTeacherSelfAttendance(session, state = "present", note = "") {
  if (session.role !== "teacher") throw new Error("শুধু শিক্ষক নিজ হাজিরা দিতে পারবেন।");
  const { db } = initFirebase();
  const date = todayIsoDate();
  const detId = `teacher_${session.uid}_${date}`.replace(/[^a-zA-Z0-9_-]/g, "_");
  const ref = doc(db, "attendance", detId);
  await setDoc(ref, {
    institutionId: session.institutionId, personType: "teacher", personId: session.uid,
    teacherId: session.uid, teacherName: session.displayName || session.email || "শিক্ষক",
    date, session: "full_day", state, remarks: String(note || ""),
    recordedBy: session.uid, isDeleted: false, status: "active",
    createdAt: serverTimestamp(), createdBy: session.uid, updatedAt: serverTimestamp(), updatedBy: session.uid,
  }, { merge: true });
  await logAuditEvent({ institutionId: session.institutionId, actorUid: session.uid, actorRole: session.role,
    action: "TEACHER_SELF_ATTENDANCE", entityCollection: "attendance", entityId: detId,
    summary: `Teacher self attendance ${state} on ${date}` });
  clearDashboardCache();
  return detId;
}

export async function loadTeacherSelfAttendance(session) {
  const rows = await listInstDocs("attendance", session.institutionId, [where("personType", "==", "teacher"), where("personId", "==", session.uid)], 60);
  return rows.sort((a,b) => String(b.date || "").localeCompare(String(a.date || "")));
}

// ==================== LESSON PLAN, TEACHING REPORT & HOMEWORK ====================
export async function saveLessonRecord(session, payload) {
  assertClassAccess(session, payload.classId);
  const { db } = initFirebase();
  const ref = await addDoc(collection(db, "lessons"), {
    ...payload,
    institutionId: session.institutionId,
    teacherId: session.uid,
    isDeleted: false,
    status: payload.status || "active",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });
  await logAuditEvent({
    institutionId: session.institutionId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "CREATE_LESSON",
    entityCollection: "lessons",
    entityId: ref.id,
    summary: `Saved ${payload.type || "lesson"}: ${payload.title} (${payload.classId})`,
  });
  return ref.id;
}

export async function listTeacherLessons(session, type = "") {
  const rows = await listInstDocs("lessons", session.institutionId, [], 200);
  const assigned = getStrictAssignedClassIds(session);
  return rows.filter((r) => {
    if (!isPrivilegedRole(session.role) && (!assigned.length || !assigned.includes(r.classId))) return false;
    return !type || r.type === type;
  });
}

// ==================== QURAN, HIFZ & NAZERA ====================
export async function saveQuranRecord(session, payload) {
  assertClassAccess(session, payload.classId);
  const { db } = initFirebase();
  const ref = await addDoc(collection(db, "academic_records"), {
    ...payload,
    institutionId: session.institutionId,
    teacherId: session.uid,
    isDeleted: false,
    status: "active",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });
  await logAuditEvent({
    institutionId: session.institutionId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "CREATE_QURAN_RECORD",
    entityCollection: "academic_records",
    entityId: ref.id,
    summary: `Saved ${payload.track} progress for ${payload.studentId}`,
  });
  return ref.id;
}

export async function listQuranRecords(session, track = "") {
  const rows = await listInstDocs("academic_records", session.institutionId, [], 300);
  const assigned = getStrictAssignedClassIds(session);
  return rows.filter((r) => {
    if (!isPrivilegedRole(session.role) && (!assigned.length || !assigned.includes(r.classId))) return false;
    return !track || r.track === track;
  });
}

// ==================== EXAM MARKS ENTRY (STRICT VALIDATION) ====================
export async function loadTeacherExams(session) {
  return listInstDocs("exams", session.institutionId, [], 50);
}

export async function saveExamMarksBatch(session, { examId, classId, subjectId, fullMarks, passMarks, entries, mode = "draft" }) {
  assertClassAccess(session, classId);
  const { db } = initFirebase();
  const maxMarks = Number(fullMarks);
  if (!Number.isFinite(maxMarks) || maxMarks <= 0) {
    throw new Error("বৈধ পূর্ণমান (Full Marks) নির্ধারণ করা নেই।");
  }

  // Block altering already published results
  const existingResults = await listInstDocs("results", session.institutionId, [where("examId", "==", examId)], 200);
  if (existingResults.some((r) => r.classId === classId && r.status === "published")) {
    throw new Error("এই শ্রেণির ফলাফল ইতিমধ্যে প্রকাশিত হয়েছে। Admin অনুমতি ছাড়া নম্বর পরিবর্তন করা যাবে না।");
  }

  const batch = writeBatch(db);
  for (const e of entries) {
    const total = Number(e.written || 0) + Number(e.oral || 0) + Number(e.practical || 0);
    if (total < 0 || total > maxMarks) {
      throw new Error(`শিক্ষার্থী (${e.studentName || e.studentId})-এর মোট নম্বর (${total}) পূর্ণমানের (${maxMarks}) বেশি বা ঋণাত্মক হতে পারবে না।`);
    }
    const docId = `${examId}_${e.studentId}_${subjectId}`.replace(/[^a-zA-Z0-9_-]/g, "_");
    batch.set(
      doc(db, "marks", docId),
      {
        institutionId: session.institutionId,
        examId,
        classId,
        subjectId,
        studentId: e.studentId,
        studentName: e.studentName || "",
        written: Number(e.written || 0),
        oral: Number(e.oral || 0),
        practical: Number(e.practical || 0),
        total,
        fullMarks: maxMarks,
        passMarks: Number(passMarks || 0),
        passed: total >= Number(passMarks || 0),
        status: mode === "submitted" ? "submitted_for_approval" : "draft",
        isDeleted: false,
        updatedAt: serverTimestamp(),
        updatedBy: session.uid,
        createdAt: serverTimestamp(),
        createdBy: session.uid,
      },
      { merge: true }
    );
  }

  await batch.commit();
  await logAuditEvent({
    institutionId: session.institutionId,
    actorUid: session.uid,
    actorRole: session.role,
    action: mode === "submitted" ? "SUBMIT_MARKS" : "SAVE_MARKS_DRAFT",
    entityCollection: "marks",
    entityId: `${examId}_${classId}_${subjectId}`,
    summary: `Marks ${mode} for ${entries.length} students (${examId}/${classId}/${subjectId})`,
  });
  return entries.length;
}

// ==================== LEAVE APPLICATIONS ====================
export async function submitTeacherOwnLeave(session, payload) {
  const { db } = initFirebase();
  const ref = await addDoc(collection(db, "leave_requests"), {
    institutionId: session.institutionId,
    applicantType: "teacher",
    applicantUid: session.uid,
    studentId: session.uid,
    studentName: session.displayName || session.email,
    leaveType: payload.leaveType,
    outDate: payload.outDate,
    returnDate: payload.returnDate,
    reason: payload.reason,
    status: "pending_admin",
    statusRank: 1,
    isDeleted: false,
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });
  await logAuditEvent({
    institutionId: session.institutionId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "TEACHER_LEAVE_APPLY",
    entityCollection: "leave_requests",
    entityId: ref.id,
    summary: `Teacher applied for leave (${payload.outDate} to ${payload.returnDate})`,
  });
  return ref.id;
}

export async function listTeacherLeaves(session) {
  const rows = await listInstDocs("leave_requests", session.institutionId, [], 200);
  return {
    myLeaves: rows.filter((l) => l.applicantUid === session.uid || l.createdBy === session.uid),
    studentPending: rows.filter((l) => l.status === "pending_teacher" && (isPrivilegedRole(session.role) || (getStrictAssignedClassIds(session).length > 0 && getStrictAssignedClassIds(session).includes(l.classId)))),
  };
}

export async function decideStudentLeaveAsTeacher(session, leaveId, approve, note = "") {
  const { db } = initFirebase();
  const ref = doc(db, "leave_requests", leaveId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error("আবেদনটি পাওয়া যায়নি।");
  const data = snap.data();
  assertClassAccess(session, data.classId);

  const nextStatus = approve ? "pending_mushref" : "rejected";
  const nextRank = approve ? 2 : 99;
  await updateDoc(ref, {
    status: nextStatus,
    statusRank: nextRank,
    teacherNote: note,
    teacherApprovedBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });
  await logAuditEvent({
    institutionId: session.institutionId,
    actorUid: session.uid,
    actorRole: session.role,
    action: approve ? "APPROVE_STUDENT_LEAVE_TEACHER" : "REJECT_STUDENT_LEAVE_TEACHER",
    entityCollection: "leave_requests",
    entityId: leaveId,
    summary: `Teacher ${approve ? "forwarded to Mushrif" : "rejected"} leave ${leaveId}`,
  });
}

// ==================== COMMUNICATION & PROFILE CHANGE REQUEST ====================
export async function listTeacherMessages(session) {
  const rows = await listInstDocs("complaints", session.institutionId, [], 100);
  return rows.filter((c) => c.createdBy === session.uid || (c.targetRoles || []).includes("teacher") || (c.targetRoles || []).includes("all"));
}

export async function sendTeacherMessage(session, { subject, targetRole, details, studentId = "" }) {
  const { db } = initFirebase();
  const ref = await addDoc(collection(db, "complaints"), {
    institutionId: session.institutionId,
    subject,
    details,
    category: "communication",
    priority: "normal",
    targetRoles: [targetRole],
    studentId: studentId || null,
    status: "open",
    isDeleted: false,
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });
  return ref.id;
}

export async function requestTeacherProfileChange(session, note) {
  return sendTeacherMessage(session, {
    subject: "শিক্ষক প্রোফাইল পরিবর্তনের আবেদন",
    targetRole: "admin",
    details: note,
  });
}
