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

/**
 * Fetch notifications for current user/role. Action badges are computed separately from read state.
 */
export async function fetchNotificationsForSession(session) {
  const instId = session.institutionId;
  const rows = await safeList("notifications", [
    where("institutionId", "==", instId),
    limit(15),
  ]);
  return rows.filter((n) => {
    const uids = Array.isArray(n.targetUids) ? n.targetUids : [];
    const roles = Array.isArray(n.targetRoles) ? n.targetRoles : [];
    return uids.includes(session.uid) || roles.includes(session.role);
  });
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
    totalStudents,
    totalTeachers,
    totalEmployees,
    residentialCount,
    allAtt,
    todayPayments,
    allExpenses,
    allInvoices,
    examsList,
    noticesList,
    auditList,
  ] = await Promise.all([
    safeCount("students", [where("institutionId", "==", instId)]),
    safeCount("teachers", [where("institutionId", "==", instId)]),
    safeCount("employees", [where("institutionId", "==", instId)]),
    safeCount("residential", [where("institutionId", "==", instId)]),
    safeList("attendance", [where("institutionId", "==", instId), limit(1000)]),
    safeList("payments", [where("institutionId", "==", instId), limit(200)]),
    safeList("expenses", [where("institutionId", "==", instId), limit(200)]),
    safeList("invoices", [where("institutionId", "==", instId), limit(500)]),
    safeList("exams", [where("institutionId", "==", instId), limit(10)]),
    safeList("notices", [where("institutionId", "==", instId), limit(5)]),
    safeList("audit_logs", [where("institutionId", "==", instId), limit(8)]),
  ]);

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
      { label: "উপস্থিতি / অনুপস্থিতি", value: `${toBnNumber(presentCount)} / ${toBnNumber(absentCount)}`, sub: `তারিখ: ${today}` },
      { label: "আবাসিক শিক্ষার্থী", value: toBnNumber(residentialCount), sub: "হোস্টেল সংযুক্ত" },
      { label: "আজকের আয়", value: `৳ ${toBnNumber(incomeToday)}`, sub: "সংগৃহীত পেমেন্ট", gold: true },
      { label: "আজকের ব্যয়", value: `৳ ${toBnNumber(expenseToday)}`, sub: "ব্যয় খাতা" },
      { label: "বকেয়া ফি", value: `৳ ${toBnNumber(totalDue)}`, sub: `${toBnNumber(openInvoices.length)}টি ইনভয়েস` },
      { label: "চলমান পরীক্ষা", value: toBnNumber(examsList.length), sub: "সক্রিয় পরীক্ষা" },
    ],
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

  const attendance = allAtt.filter((a) => a.date === today);
  const present = attendance.filter((a) => a.state === "present").length;
  const assignedIds = session.assignedClassIds || [];
  const myClasses = assignedIds.length ? classes.filter((c) => assignedIds.includes(c.id)) : classes;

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
