/**
 * Live Firestore Dashboard Query Service (Phase 03)
 * - ZERO static/fake numbers.
 * - Strict institutionId multi-tenant scoping.
 * - Single-field queries + client-side filtering (ZERO composite indexes required).
 * - Lightweight in-memory TTL cache to minimize redundant Firestore reads.
 */
import {
  collection,
  query,
  where,
  getDocs,
  getCountFromServer,
  limit,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { initFirebase } from "./firebase-init.js";
import { isRealActiveStudent, isDemoRecord } from "./class-label.js";

const _cache = new Map();
const CACHE_TTL_MS = 30 * 1000;

export function clearDashboardCache() {
  _cache.clear();
}

function getCached(key) {
  const entry = _cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > CACHE_TTL_MS) {
    _cache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key, value) {
  _cache.set(key, { at: Date.now(), value });
  return value;
}

export function todayIsoDate() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function toBnNumber(n) {
  const map = "০১২৩৪৫৬৭৮৯";
  return String(n ?? 0).replace(/\d/g, (d) => map[d]);
}

async function safeCount(collectionName, constraints) {
  const { db } = initFirebase();
  const q = query(collection(db, collectionName), ...constraints);
  const snap = await getCountFromServer(q);
  return snap.data().count;
}

async function safeList(collectionName, constraints) {
  const { db } = initFirebase();
  const q = query(collection(db, collectionName), ...constraints);
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

function sumField(rows, field) {
  return rows.reduce((acc, r) => acc + (Number(r[field]) || 0), 0);
}

function leaveStatusLabelBn(st) {
  const s = String(st || "").toLowerCase();
  if (s === "pending_teacher") return "শিক্ষকের অপেক্ষায়";
  if (s === "pending_mushref") return "মুশরেফের অপেক্ষায়";
  if (s === "approved_for_gate" || s === "approved") return "গেট পাস অনুমোদিত";
  if (s === "exited") return "গেট থেকে বের হয়েছে";
  if (s === "returned") return "মাদ্রাসায় ফিরেছে";
  if (s === "rejected") return "প্রত্যাখ্যাত";
  return s || "চলমান";
}

function getDateStr(rec) {
  if (!rec) return "";
  if (typeof rec.startDate === "string" && rec.startDate) return rec.startDate;
  if (typeof rec.outDate === "string" && rec.outDate) return rec.outDate;
  if (typeof rec.date === "string" && rec.date) return rec.date;
  const ts = rec.createdAt || rec.updatedAt || rec.submittedAt;
  if (ts && typeof ts.toDate === "function") {
    const d = ts.toDate();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  return "";
}

/**
 * Load live workflow badges & long-term leave/gate history (Spark-plan safe, zero composite indexes).
 */
export async function loadLiveWorkflowBadges(session) {
  const instId = session.institutionId;
  const role = session.role;
  const today = todayIsoDate();
  const isGuardian = role === "guardian";
  const linkedIds = Array.isArray(session.linkedStudentIds) ? session.linkedStudentIds : [];

  const [prayerToday, leaveAll] = await Promise.all([
    isGuardian
      ? Promise.resolve([])
      : safeList("prayer_logs", [where("institutionId", "==", instId), where("date", "==", today), limit(300)]).catch(() => []),
    isGuardian
      ? (linkedIds.length
          ? Promise.all(
              linkedIds.slice(0, 10).map((sid) =>
                safeList("leave_requests", [where("institutionId", "==", instId), where("studentId", "==", sid), limit(100)]).catch(() => [])
              )
            ).then((arrs) => arrs.flat())
          : Promise.resolve([]))
      : safeList("leave_requests", [where("institutionId", "==", instId), limit(500)]).catch(() => []),
  ]);

  const sortedLeaves = [...leaveAll].sort((a, b) => getDateStr(b).localeCompare(getDateStr(a)));
  const pendingTeacher = sortedLeaves.filter((l) => l.status === "pending_teacher");
  const pendingMushref = sortedLeaves.filter((l) => l.status === "pending_mushref");
  const readyForGate = sortedLeaves.filter((l) => l.status === "approved_for_gate" || l.status === "approved");
  const completedHistory = sortedLeaves.filter((l) => ["exited", "returned", "rejected", "approved_for_gate", "approved"].includes(l.status));

  return {
    today,
    prayerTodayCount: prayerToday.length,
    prayerToday: prayerToday.slice(0, 15),
    pendingTeacherCount: pendingTeacher.length,
    pendingTeacher: pendingTeacher.slice(0, 15),
    pendingMushrefCount: pendingMushref.length,
    pendingMushref: pendingMushref.slice(0, 15),
    readyForGateCount: readyForGate.length,
    readyForGate: readyForGate.slice(0, 15),
    totalActiveLeaves: pendingTeacher.length + pendingMushref.length + readyForGate.length,
    leaveHistory: sortedLeaves.map((l) => ({
      id: l.id,
      studentName: l.studentName || l.studentId || "শিক্ষার্থী",
      studentId: l.studentId || "",
      status: l.status || "pending_teacher",
      statusLabel: leaveStatusLabelBn(l.status),
      reason: l.reason || "",
      date: getDateStr(l),
      returnDate: l.returnDate || l.endDate || "",
      teacherNote: l.teacherNote || "",
      mushrefNote: l.mushrefNote || "",
    })),
    completedCount: completedHistory.length,
  };
}

/**
 * Fetch live unified notifications for top-bar red bell badge across ALL 6 panels.
 */
export async function fetchNotificationsForSession(session) {
  const instId = session.institutionId;
  const role = session.role;
  const alerts = [];

  const [dbRows, wf] = await Promise.all([
    safeList("notifications", [where("institutionId", "==", instId), limit(20)]).catch(() => []),
    loadLiveWorkflowBadges(session).catch(() => null),
  ]);

  if (wf) {
    // 1. Red badge alerts for today's Guardian Prayer Tracker submissions (Teacher & Admin)
    if ((role === "teacher" || role === "admin" || role === "super_admin" || role === "developer") && wf.prayerTodayCount > 0) {
      alerts.push({
        title: `নামাজ রিপোর্ট: আজ ${toBnNumber(wf.prayerTodayCount)}টি নতুন এন্ট্রি`,
        body: "অভিভাবকের কাছ থেকে আজকের পারিবারিক নামাজ রিপোর্ট এসেছে। দেখতে ক্লিক করুন।",
        tone: "red",
        route: role === "teacher" ? "t_prayer" : "admin_prayer",
      });
    }

    // 2. Yellow badge alerts for Leave Request chain (Teacher -> Mushrif -> Gatekeeper -> Admin)
    if (role === "teacher" && wf.pendingTeacherCount > 0) {
      alerts.push({
        title: `ছুটির আবেদন: ${toBnNumber(wf.pendingTeacherCount)}টি আপনার অনুমোদনের অপেক্ষায়`,
        body: "অনুমোদন দিলে স্বয়ংক্রিয়ভাবে মুশরেফের কাছে যাবে।",
        tone: "yellow",
        route: "t_leave",
      });
    } else if (role === "mushref" && wf.pendingMushrefCount > 0) {
      alerts.push({
        title: `ছুটির আবেদন: ${toBnNumber(wf.pendingMushrefCount)}টি মুশরেফ যাচাইয়ের অপেক্ষায়`,
        body: "অনুমোদন দিলে স্বয়ংক্রিয়ভাবে গেটকিপারের কাছে গেট পাস যাবে।",
        tone: "yellow",
        route: "m_leave",
      });
    } else if (role === "gatekeeper" && wf.readyForGateCount > 0) {
      alerts.push({
        title: `গেট পাস অনুমোদিত: ${toBnNumber(wf.readyForGateCount)}জন শিক্ষার্থী প্রস্তুত`,
        body: "যাচাই করে Exit ও Handover রেকর্ড করুন।",
        tone: "yellow",
        route: "gk_leaves",
      });
    } else if ((role === "admin" || role === "super_admin" || role === "developer") && wf.totalActiveLeaves > 0) {
      alerts.push({
        title: `চলমান ছুটির আবেদন: ${toBnNumber(wf.totalActiveLeaves)}টি`,
        body: `শিক্ষক ${toBnNumber(wf.pendingTeacherCount)} • মুশরেফ ${toBnNumber(wf.pendingMushrefCount)} • গেট পাস ${toBnNumber(wf.readyForGateCount)}`,
        tone: "yellow",
        route: "leave_requests",
      });
    } else if (role === "guardian" && wf.leaveHistory.length > 0) {
      const latest = wf.leaveHistory.slice(0, 3);
      latest.forEach((l) => {
        alerts.push({
          title: `ছুটি আপডেট: ${l.studentName} (${l.statusLabel})`,
          body: `${l.date || ""}${l.reason ? " • " + l.reason : ""}`,
          tone: l.status === "rejected" ? "red" : (["approved_for_gate", "approved", "returned"].includes(l.status) ? "green" : "yellow"),
          route: "g_leave",
        });
      });
    }
  }

  dbRows
    .filter((n) => {
      const uids = Array.isArray(n.targetUids) ? n.targetUids : [];
      const roles = Array.isArray(n.targetRoles) ? n.targetRoles : [];
      return uids.includes(session.uid) || roles.includes(role) || roles.includes("all");
    })
    .forEach((n) => {
      alerts.push({
        title: n.title || "বিজ্ঞপ্তি",
        body: n.body || "",
        tone: n.tone || "green",
        route: n.route || "",
      });
    });

  return alerts;
}

/**
 * Generic collection fetch for sidebar module views (scoped to institutionId).
 */
export async function fetchCollectionPreview(collectionName, session, maxRows = 50) {
  const instId = session.institutionId;
  const constraints = [where("institutionId", "==", instId), limit(maxRows)];
  return safeList(collectionName, constraints);
}

/**
 * 1. ADMIN DASHBOARD
 */
export async function loadAdminDashboard(session) {
  const key = `admin_${session.institutionId}`;
  const hit = getCached(key);
  if (hit) return hit;

  const instId = session.institutionId;
  const today = todayIsoDate();

  const [
    allStudentsRaw,
    allTeachersRaw,
    totalEmployees,
    residentialCount,
    allAtt,
    todayPayments,
    allExpenses,
    allInvoices,
    examsList,
    noticesList,
    auditList,
    usersList,
  ] = await Promise.all([
    safeList("students", [where("institutionId", "==", instId), limit(2000)]),
    safeList("teachers", [where("institutionId", "==", instId), limit(500)]),
    safeCount("employees", [where("institutionId", "==", instId)]),
    safeCount("residential", [where("institutionId", "==", instId)]),
    safeList("attendance", [where("institutionId", "==", instId), limit(1000)]),
    safeList("payments", [where("institutionId", "==", instId), limit(200)]),
    safeList("expenses", [where("institutionId", "==", instId), limit(200)]),
    safeList("invoices", [where("institutionId", "==", instId), limit(500)]),
    safeList("exams", [where("institutionId", "==", instId), limit(10)]),
    safeList("notices", [where("institutionId", "==", instId), limit(5)]),
    safeList("audit_logs", [where("institutionId", "==", instId), limit(8)]),
    safeList("users", [where("institutionId", "==", instId), limit(1000)]).catch(() => []),
  ]);

  const totalStudents = allStudentsRaw.filter(isRealActiveStudent).length;
  const totalTeachers = allTeachersRaw.filter((t) => !t.isDeleted && t.status !== "archived" && !isDemoRecord(t)).length;

  const roleKeys = ["developer", "super_admin", "president", "secretary", "treasurer", "admin", "teacher", "guardian", "accountant", "mushref", "gatekeeper"];
  const byRole = {};
  roleKeys.forEach((rk) => { byRole[rk] = { total: 0, active: 0, pending: 0 }; });
  let totalAccounts = 0;
  let activeAccounts = 0;
  let pendingAccounts = 0;
  usersList.forEach((u) => {
    const rk = byRole[u.role] ? u.role : "guardian";
    const st = String(u.status || "pending").toLowerCase();
    totalAccounts += 1;
    byRole[rk].total += 1;
    if (st === "active") {
      activeAccounts += 1;
      byRole[rk].active += 1;
    } else if (st === "pending") {
      pendingAccounts += 1;
      byRole[rk].pending += 1;
    }
  });
  const staffRoles = ["developer", "super_admin", "president", "secretary", "treasurer", "admin", "accountant", "mushref", "gatekeeper"];
  const staffActive = staffRoles.reduce((acc, rk) => acc + byRole[rk].active, 0);
  const staffTotal = staffRoles.reduce((acc, rk) => acc + byRole[rk].total, 0);
  const staffPending = staffRoles.reduce((acc, rk) => acc + byRole[rk].pending, 0);

  const todayAtt = allAtt.filter((a) => a.date === today);
  const todayExpenses = allExpenses.filter((e) => e.date === today);
  const openInvoices = allInvoices.filter((i) => (Number(i.dueAmount) || 0) > 0);
  const presentCount = todayAtt.filter((a) => a.state === "present").length;
  const absentCount = todayAtt.filter((a) => a.state === "absent").length;
  const incomeToday = sumField(todayPayments, "amount");
  const expenseToday = sumField(todayExpenses, "amount");
  const totalDue = sumField(openInvoices, "dueAmount");

  return setCached(key, {
    kpis: [
      { label: "মোট শিক্ষার্থী", value: toBnNumber(totalStudents), sub: "নিবন্ধিত শিক্ষার্থী" },
      { label: "শিক্ষক ও কর্মচারী", value: toBnNumber(totalTeachers + totalEmployees), sub: `শিক্ষক ${toBnNumber(totalTeachers)} • কর্মচারী ${toBnNumber(totalEmployees)}`, gold: true },
      { label: "গার্ডিয়ান অ্যাকাউন্ট", value: toBnNumber(byRole.guardian.active), sub: `মোট ${toBnNumber(byRole.guardian.total)} • পেন্ডিং ${toBnNumber(byRole.guardian.pending)}` },
      { label: "টিচার অ্যাকাউন্ট", value: toBnNumber(byRole.teacher.active), sub: `মোট ${toBnNumber(byRole.teacher.total)} • পেন্ডিং ${toBnNumber(byRole.teacher.pending)}`, gold: true },
      { label: "স্টাফ ও অ্যাডমিন অ্যাকাউন্ট", value: toBnNumber(staffActive), sub: `মোট ${toBnNumber(staffTotal)} • পেন্ডিং ${toBnNumber(staffPending)}` },
      { label: "অনুমোদনের অপেক্ষায়", value: toBnNumber(pendingAccounts), sub: `সক্রিয় অ্যাকাউন্ট ${toBnNumber(activeAccounts)} / মোট ${toBnNumber(totalAccounts)}`, gold: pendingAccounts > 0 },
      { label: "উপস্থিতি / অনুপস্থিতি", value: `${toBnNumber(presentCount)} / ${toBnNumber(absentCount)}`, sub: `তারিখ: ${today}` },
      { label: "আবাসিক শিক্ষার্থী", value: toBnNumber(residentialCount), sub: "হোস্টেল সংযুক্ত" },
      { label: "আজকের আয়", value: `৳ ${toBnNumber(incomeToday)}`, sub: "সংগৃহীত পেমেন্ট", gold: true },
      { label: "আজকের ব্যয়", value: `৳ ${toBnNumber(expenseToday)}`, sub: "ব্যয় খাতা" },
      { label: "বকেয়া ফি", value: `৳ ${toBnNumber(totalDue)}`, sub: `${toBnNumber(openInvoices.length)}টি ইনভয়েস` },
      { label: "চলমান পরীক্ষা", value: toBnNumber(examsList.length), sub: "সক্রিয় পরীক্ষা" },
    ],
    accountSummary: {
      totalAccounts,
      activeAccounts,
      pendingAccounts,
      totalStudents,
      totalTeachers,
      totalEmployees,
      staffActive,
      staffTotal,
      staffPending,
      byRole,
    },
    notices: noticesList,
    audits: auditList,
    exams: examsList,
  });
}

/**
 * 2. TEACHER DASHBOARD
 */
export async function loadTeacherDashboard(session) {
  const key = `teacher_${session.institutionId}_${session.uid}`;
  const hit = getCached(key);
  if (hit) return hit;

  const instId = session.institutionId;
  const today = todayIsoDate();
  const [classes, routines, allAtt, lessons, academicRecords, exams, notices] = await Promise.all([
    safeList("classes", [where("institutionId", "==", instId), limit(50)]),
    safeList("routines", [where("institutionId", "==", instId), limit(30)]),
    safeList("attendance", [where("institutionId", "==", instId), limit(500)]),
    safeList("lessons", [where("institutionId", "==", instId), limit(10)]),
    safeList("academic_records", [where("institutionId", "==", instId), limit(10)]),
    safeList("exams", [where("institutionId", "==", instId), limit(10)]),
    safeList("notices", [where("institutionId", "==", instId), limit(5)]),
  ]);

  const assignedIds = Array.isArray(session.assignedClassIds) ? session.assignedClassIds.filter(Boolean) : [];
  const isPriv = ["developer", "super_admin", "admin"].includes(session.role);
  const inClassScope = (item) => isPriv || (assignedIds.length > 0 && assignedIds.includes(item.classId));
  const attendance = allAtt.filter((a) => a.date === today && (inClassScope(a) || (a.personType === "teacher" && a.personId === session.uid)));
  const present = attendance.filter((a) => a.state === "present").length;
  const myClasses = isPriv ? classes : (assignedIds.length ? classes.filter((c) => assignedIds.includes(c.id)) : []);

  return setCached(key, {
    kpis: [
      { label: "নিজের ক্লাস", value: toBnNumber(myClasses.length), sub: "দায়িত্বপ্রাপ্ত শ্রেণি" },
      { label: "আজকের রুটিন", value: toBnNumber(routines.length), sub: "পিরিয়ড রেকর্ড", gold: true },
      { label: "আজকের উপস্থিতি", value: toBnNumber(present), sub: `মোট এন্ট্রি ${toBnNumber(attendance.length)}` },
      { label: "পাঠদানের অগ্রগতি", value: toBnNumber(lessons.length), sub: "সাম্প্রতিক পাঠ" },
      { label: "হিফজ ও নাজেরা", value: toBnNumber(academicRecords.length), sub: "রেকর্ডকৃত অগ্রগতি", gold: true },
      { label: "পরীক্ষার কাজ", value: toBnNumber(exams.length), sub: "নির্ধারিত পরীক্ষা" },
    ],
    routines,
    lessons,
    academicRecords,
    notices,
  });
}

/**
 * 3. ACCOUNTANT DASHBOARD
 */
export async function loadAccountantDashboard(session) {
  const key = `accountant_${session.institutionId}`;
  const hit = getCached(key);
  if (hit) return hit;

  const instId = session.institutionId;
  const today = todayIsoDate();
  const [payments, expenses, invoices, salaries] = await Promise.all([
    safeList("payments", [where("institutionId", "==", instId), limit(100)]),
    safeList("expenses", [where("institutionId", "==", instId), limit(100)]),
    safeList("invoices", [where("institutionId", "==", instId), limit(500)]),
    safeList("salaries", [where("institutionId", "==", instId), limit(100)]),
  ]);

  const totalCollected = sumField(payments, "amount");
  const totalDue = sumField(invoices, "dueAmount");
  const todayExpense = sumField(expenses.filter((e) => e.date === today), "amount");
  const totalSalaries = sumField(salaries.filter((s) => s.status === "paid"), "netPayable");

  return setCached(key, {
    kpis: [
      { label: "আজকের আয় / মোট আদায়", value: `৳ ${toBnNumber(totalCollected)}`, sub: `${toBnNumber(payments.length)}টি পেমেন্ট`, gold: true },
      { label: "আজকের ব্যয়", value: `৳ ${toBnNumber(todayExpense)}`, sub: `তারিখ: ${today}` },
      { label: "মোট বকেয়া", value: `৳ ${toBnNumber(totalDue)}`, sub: `${toBnNumber(invoices.length)}টি ইনভয়েস` },
      { label: "বেতন পরিশোধ", value: `৳ ${toBnNumber(totalSalaries)}`, sub: "পরিশোধিত বেতন" },
    ],
    payments: payments.slice(0, 10),
    expenses: expenses.slice(0, 10),
  });
}

/**
 * 4. GUARDIAN DASHBOARD
 */
export async function loadGuardianDashboard(session) {
  const key = `guardian_${session.institutionId}_${session.uid}`;
  const hit = getCached(key);
  if (hit) return hit;

  const instId = session.institutionId;
  const linkedIds = session.linkedStudentIds || [];
  const [students, attendance, lessons, allResults, academicRecords, invoices, notices] = await Promise.all([
    safeList("students", [where("institutionId", "==", instId), limit(50)]),
    safeList("attendance", [where("institutionId", "==", instId), limit(100)]),
    safeList("lessons", [where("institutionId", "==", instId), limit(10)]),
    safeList("results", [where("institutionId", "==", instId), limit(20)]),
    safeList("academic_records", [where("institutionId", "==", instId), limit(10)]),
    safeList("invoices", [where("institutionId", "==", instId), limit(50)]),
    safeList("notices", [where("institutionId", "==", instId), limit(5)]),
  ]);

  const results = allResults.filter((r) => r.status === "published");
  const myChildren = linkedIds.length ? students.filter((s) => linkedIds.includes(s.id)) : [];
  const dueTotal = sumField(invoices.filter((i) => !linkedIds.length || linkedIds.includes(i.studentId)), "dueAmount");

  return setCached(key, {
    kpis: [
      { label: "যুক্ত সন্তান", value: toBnNumber(myChildren.length), sub: myChildren.length ? "প্রোফাইল সক্রিয়" : "অ্যাডমিন সংযোগ প্রয়োজন" },
      { label: "উপস্থিতি রেকর্ড", value: toBnNumber(attendance.length), sub: "সর্বশেষ রেকর্ড" },
      { label: "দৈনিক পড়াশোনা", value: toBnNumber(lessons.length), sub: "পাঠ রিপোর্ট", gold: true },
      { label: "প্রকাশিত ফলাফল", value: toBnNumber(results.length), sub: "পরীক্ষার ফলাফল" },
      { label: "হিফজ ও নাজেরা", value: toBnNumber(academicRecords.length), sub: "অগ্রগতি লগ" },
      { label: "বকেয়া ফি", value: `৳ ${toBnNumber(dueTotal)}`, sub: "পরিশোধযোগ্য", gold: true },
    ],
    children: myChildren,
    lessons,
    results,
    notices,
  });
}

/**
 * 5. MUSHRIF DASHBOARD
 */
export async function loadMushrefDashboard(session) {
  const key = `mushref_${session.institutionId}`;
  const hit = getCached(key);
  if (hit) return hit;

  const instId = session.institutionId;
  const today = todayIsoDate();
  const [residential, allAtt, rooms, allMeals, leaves, gateLogs] = await Promise.all([
    safeList("residential", [where("institutionId", "==", instId), limit(500)]),
    safeList("attendance", [where("institutionId", "==", instId), limit(500)]),
    safeList("rooms", [where("institutionId", "==", instId), limit(100)]),
    safeList("meals", [where("institutionId", "==", instId), limit(20)]),
    safeList("leave_requests", [where("institutionId", "==", instId), limit(100)]),
    safeList("gate_logs", [where("institutionId", "==", instId), limit(50)]),
  ]);

  const attendance = allAtt.filter((a) => a.date === today);
  const meals = allMeals.filter((m) => m.date === today);
  const totalSeats = sumField(rooms, "capacity");
  const occupiedSeats = sumField(rooms, "occupied");
  const pendingLeaves = leaves.filter((l) => l.status === "pending_mushref");
  const mealHeadCount = sumField(meals, "headCount");

  return setCached(key, {
    kpis: [
      { label: "আবাসিক শিক্ষার্থী", value: toBnNumber(residential.length), sub: "নিবন্ধিত বোর্ডার" },
      { label: "আজকের উপস্থিতি", value: toBnNumber(attendance.filter((a) => a.state === "present").length), sub: `তারিখ: ${today}` },
      { label: "রুম ও সিট", value: `${toBnNumber(occupiedSeats)} / ${toBnNumber(totalSeats)}`, sub: `${toBnNumber(rooms.length)}টি রুম`, gold: true },
      { label: "খাবারের হিসাব", value: toBnNumber(mealHeadCount), sub: "আজকের মিল সংখ্যা" },
      { label: "অপেক্ষমাণ ছুটি", value: toBnNumber(pendingLeaves.length), sub: "অনুমোদনের অপেক্ষায়", gold: true },
      { label: "গেট যাতায়াত", value: toBnNumber(gateLogs.length), sub: "বাইরে যাওয়া ও ফেরা" },
    ],
    leaves: pendingLeaves.slice(0, 10),
    gateLogs: gateLogs.slice(0, 10),
  });
}

/**
 * 6. GATEKEEPER DASHBOARD
 */
export async function loadGatekeeperDashboard(session) {
  const key = `gatekeeper_${session.institutionId}`;
  const hit = getCached(key);
  if (hit) return hit;

  const instId = session.institutionId;
  const [gateLogs, allLeaves, visitors, complaints] = await Promise.all([
    safeList("gate_logs", [where("institutionId", "==", instId), limit(100)]),
    safeList("leave_requests", [where("institutionId", "==", instId), limit(100)]),
    safeList("visitors", [where("institutionId", "==", instId), limit(50)]),
    safeList("complaints", [where("institutionId", "==", instId), limit(30)]),
  ]);

  const leaves = allLeaves.filter((l) => l.status === "approved_for_gate");
  const inCount = gateLogs.filter((g) => g.direction === "in").length;
  const outCount = gateLogs.filter((g) => g.direction === "out").length;

  return setCached(key, {
    kpis: [
      { label: "আজকের প্রবেশ", value: toBnNumber(inCount), sub: "মাদ্রাসায় প্রবেশ" },
      { label: "বের হওয়ার রেকর্ড", value: toBnNumber(outCount), sub: "গেট আউট লগ" },
      { label: "অনুমোদিত ছুটি", value: toBnNumber(leaves.length), sub: "গেট পাস প্রস্তুত", gold: true },
      { label: "ভিজিটর রেজিস্টার", value: toBnNumber(visitors.length), sub: "সাম্প্রতিক দর্শনার্থী" },
      { label: "জরুরি রিপোর্ট", value: toBnNumber(complaints.length), sub: "রিপোর্টকৃত ঘটনা", gold: true },
    ],
    approvedLeaves: leaves,
    gateLogs: gateLogs.slice(0, 10),
    visitors: visitors.slice(0, 10),
  });
}