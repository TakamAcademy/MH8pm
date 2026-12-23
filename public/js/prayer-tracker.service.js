/**
 * Family 5-Times Daily Prayer Tracker Service (পারিবারিক ৫ ওয়াক্ত নামাজ)
 * Exact Scoring:
 *  - 2 Sessions per year: H1 (Jan–Jun = 100), H2 (Jul–Dec = 100) => 200/year
 *  - Weights per session: Father 35 + Mother 35 + Student 30 = 100
 *  - Monthly equivalent: 100 / 6 = 16.67 (Father 5.83 + Mother 5.83 + Student 5.00)
 *  - Once submitted for a date, locked permanently (deterministic doc ID: `${studentId}_${date}`).
 */
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  query,
  where,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { initFirebase } from "./firebase-init.js";

export const WAQTS = Object.freeze([
  { key: "fajr", label: "ফজর" },
  { key: "dhuhr", label: "যোহর" },
  { key: "asr", label: "আসর" },
  { key: "maghrib", label: "মাগরিব" },
  { key: "isha", label: "এশা" },
]);

export const STUDY_OPTIONS = Object.freeze([
  "হ্যাঁ, ঠিকমতো ও মনোযোগ দিয়ে পড়ছে",
  "মোটামুটি পড়ছে",
  "পড়াশোনায় অমনোযোগী / সাহায্য প্রয়োজন",
]);

export const SESSION_WEIGHTS = Object.freeze({ father: 35, mother: 35, student: 30 });
export const MONTHLY_WEIGHTS = Object.freeze({
  father: 35 / 6,
  mother: 35 / 6,
  student: 30 / 6,
  total: 100 / 6,
});

export function daysInMonth(year, month1To12) {
  return new Date(year, month1To12, 0).getDate();
}

export function sessionDayCount(year, sessionHalf) {
  if (sessionHalf === "H1") {
    let s = 0;
    for (let m = 1; m <= 6; m++) s += daysInMonth(year, m);
    return s;
  }
  let s = 0;
  for (let m = 7; m <= 12; m++) s += daysInMonth(year, m);
  return s;
}

export function countTrue(obj = {}) {
  return WAQTS.reduce((acc, w) => acc + (obj && obj[w.key] ? 1 : 0), 0);
}

export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function toBn(val, decimals = null) {
  const map = "০১২৩৪৫৬৭৮৯";
  const str = decimals === null ? String(val ?? 0) : Number(val ?? 0).toFixed(decimals);
  return str.replace(/\d/g, (d) => map[d]);
}

export function computeMonthlyBreakdown(year, month1To12, logs = []) {
  const prefix = `${year}-${String(month1To12).padStart(2, "0")}-`;
  const monthLogs = logs.filter((l) => String(l.date || "").startsWith(prefix));
  const dCount = daysInMonth(year, month1To12);
  const waqtsPerPerson = dCount * 5;
  const fPerW = MONTHLY_WEIGHTS.father / waqtsPerPerson;
  const mPerW = MONTHLY_WEIGHTS.mother / waqtsPerPerson;
  const sPerW = MONTHLY_WEIGHTS.student / waqtsPerPerson;

  let fSum = 0, mSum = 0, sSum = 0;
  for (const l of monthLogs) {
    fSum += countTrue(l.father);
    mSum += countTrue(l.mother);
    sSum += countTrue(l.student);
  }
  const father = fSum * fPerW;
  const mother = mSum * mPerW;
  const student = sSum * sPerW;
  const submittedDays = monthLogs.length;
  const missedDays = Math.max(0, dCount - submittedDays);

  return {
    daysInMonth: dCount,
    waqtsPerPerson,
    fPerW,
    mPerW,
    sPerW,
    father,
    mother,
    student,
    total: father + mother + student,
    submittedDays,
    missedDays,
    monthLogs,
  };
}

export function computeSessionSummary(year, sessionHalf, logs = []) {
  const months = sessionHalf === "H1" ? [1, 2, 3, 4, 5, 6] : [7, 8, 9, 10, 11, 12];
  let father = 0, mother = 0, student = 0, submittedDays = 0;
  const totalDays = sessionDayCount(year, sessionHalf);
  for (const m of months) {
    const mb = computeMonthlyBreakdown(year, m, logs);
    father += mb.father;
    mother += mb.mother;
    student += mb.student;
    submittedDays += mb.submittedDays;
  }
  return {
    year,
    sessionHalf,
    totalDays,
    submittedDays,
    missedDays: Math.max(0, totalDays - submittedDays),
    father,
    mother,
    student,
    total: father + mother + student,
  };
}

export async function fetchPrayerLog(studentId, dateStr) {
  const { db } = initFirebase();
  const snap = await getDoc(doc(db, "prayer_logs", `${studentId}_${dateStr}`));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function fetchStudentPrayerLogs(institutionId, studentId, year = null) {
  const { db } = initFirebase();
  const q = query(
    collection(db, "prayer_logs"),
    where("institutionId", "==", institutionId),
    where("studentId", "==", studentId)
  );
  const snap = await getDocs(q);
  let rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  if (year) rows = rows.filter((r) => String(r.date || "").startsWith(`${year}-`));
  return rows.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
}

export async function fetchAllInstitutionPrayerLogs(institutionId, year = null) {
  const { db } = initFirebase();
  const q = query(
    collection(db, "prayer_logs"),
    where("institutionId", "==", institutionId)
  );
  const snap = await getDocs(q);
  let rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  if (year) rows = rows.filter((r) => String(r.date || "").startsWith(`${year}-`));
  return rows;
}

export async function submitDailyPrayerLog(session, { studentId, studentName = "", classId = "", date, father, mother, student, studyNote }) {
  const { db } = initFirebase();
  const docId = `${studentId}_${date}`;
  const ref = doc(db, "prayer_logs", docId);
  const existing = await getDoc(ref);
  if (existing.exists()) {
    throw new Error("এই তারিখের নামাজ রিপোর্ট একবার সাবমিট হয়ে গেছে। পুনরায় পরিবর্তন করা যাবে না।");
  }
  const fCount = countTrue(father);
  const mCount = countTrue(mother);
  const sCount = countTrue(student);
  const y = Number(String(date).slice(0, 4));
  const m = Number(String(date).slice(5, 7));
  const dCount = daysInMonth(y, m);
  const waqtsPerPerson = dCount * 5;
  const dayScore =
    fCount * (MONTHLY_WEIGHTS.father / waqtsPerPerson) +
    mCount * (MONTHLY_WEIGHTS.mother / waqtsPerPerson) +
    sCount * (MONTHLY_WEIGHTS.student / waqtsPerPerson);

  const payload = {
    institutionId: session.institutionId,
    studentId,
    studentName,
    classId,
    date,
    year: y,
    month: m,
    sessionHalf: m <= 6 ? "H1" : "H2",
    father,
    mother,
    student,
    fatherCount: fCount,
    motherCount: mCount,
    studentCount: sCount,
    dayScore: Number(dayScore.toFixed(4)),
    studyNote: String(studyNote || STUDY_OPTIONS[0]),
    submittedBy: session.uid,
    locked: true,
    createdAt: serverTimestamp(),
  };
  await setDoc(ref, payload);
  return { id: docId, ...payload };
}
