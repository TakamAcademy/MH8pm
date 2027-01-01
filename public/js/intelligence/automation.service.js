/**
 * PHASE 14 — Advanced Automation, Smart Reports, Analytics & Rule-Based ERP Assistant Service
 * Uses existing Firebase instance (NO new backend, NO frontend API keys, NO fake data).
 * Strictly enforces RBAC, duplicate prevention (idempotency), and approval/financial workflows.
 */
import { db, functions } from "../firebase-init.js";
import {
  collection,
  doc,
  getDocs,
  addDoc,
  updateDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js";
import { logAuditEvent } from "../audit-service.js";

// Approved Server-Side Automation Templates (No arbitrary code, no auto-payment, no unapproved result publish)
export const AUTOMATION_TEMPLATES = Object.freeze([
  // Student Management
  { id: "student_id_auto_gen", category: "Student", name: "Student ID Auto Generation", trigger: "student.created", targetPanel: "admin", role: "admin", schedule: "event", safeAction: "prepare_student_id" },
  { id: "student_admission_confirm", category: "Student", name: "Admission Confirmation Notice", trigger: "admission.approved", targetPanel: "guardian", role: "admin", schedule: "event", safeAction: "queue_notification" },
  { id: "student_class_assign_reminder", category: "Student", name: "Class Assignment Reminder", trigger: "student.unassigned_class", targetPanel: "admin", role: "admin", schedule: "daily", safeAction: "queue_reminder" },
  { id: "student_guardian_notify", category: "Student", name: "Guardian Student Notification", trigger: "student.updated", targetPanel: "guardian", role: "admin", schedule: "event", safeAction: "queue_notification" },
  { id: "student_attendance_summary", category: "Student", name: "Student Attendance Summary", trigger: "attendance.daily_close", targetPanel: "admin", role: "teacher", schedule: "daily", safeAction: "generate_summary" },
  { id: "student_absent_alert", category: "Student", name: "Absent Student Alert", trigger: "attendance.marked_absent", targetPanel: "guardian", role: "teacher", schedule: "event", safeAction: "queue_alert" },
  { id: "student_fee_due_reminder", category: "Student", name: "Student Fee Due Reminder", trigger: "fee.due_detected", targetPanel: "guardian", role: "accountant", schedule: "monthly", safeAction: "queue_reminder" },
  { id: "student_exam_schedule_reminder", category: "Student", name: "Exam Schedule Reminder", trigger: "exam.upcoming", targetPanel: "guardian", role: "admin", schedule: "daily", safeAction: "queue_reminder" },
  { id: "student_result_publish_notify", category: "Student", name: "Result Publication Notification (After Admin Approval)", trigger: "result.approved_published", targetPanel: "guardian", role: "admin", schedule: "event", safeAction: "queue_notification", requiresApproval: true },
  { id: "student_class_promotion_prep", category: "Student", name: "Class Promotion Preparation", trigger: "session.ending", targetPanel: "admin", role: "admin", schedule: "yearly", safeAction: "prepare_promotion_list", requiresApproval: true },

  // Attendance
  { id: "att_daily_summary", category: "Attendance", name: "Daily Attendance Summary", trigger: "attendance.daily_close", targetPanel: "admin", role: "teacher", schedule: "daily", safeAction: "generate_summary" },
  { id: "att_monthly_report", category: "Attendance", name: "Monthly Attendance Report", trigger: "calendar.month_end", targetPanel: "admin", role: "admin", schedule: "monthly", safeAction: "generate_report" },
  { id: "att_consecutive_absence", category: "Attendance", name: "Consecutive Absence Alert", trigger: "attendance.streak_absent", targetPanel: "guardian", role: "teacher", schedule: "daily", safeAction: "queue_alert" },
  { id: "att_teacher_summary", category: "Attendance", name: "Teacher Attendance Summary", trigger: "teacher_attendance.daily_close", targetPanel: "admin", role: "admin", schedule: "daily", safeAction: "generate_summary" },
  { id: "att_residential_summary", category: "Attendance", name: "Residential Attendance Summary", trigger: "hostel_attendance.daily_close", targetPanel: "mushrif", role: "mushref", schedule: "daily", safeAction: "generate_summary" },
  { id: "att_guardian_notify", category: "Attendance", name: "Attendance Guardian Notification", trigger: "attendance.marked_absent", targetPanel: "guardian", role: "teacher", schedule: "event", safeAction: "queue_notification" },
  { id: "att_shortage_alert", category: "Attendance", name: "Attendance Shortage Alert", trigger: "attendance.below_threshold", targetPanel: "admin", role: "admin", schedule: "weekly", safeAction: "queue_alert" },

  // Accounting (Strictly NO auto-payment or auto-transfer)
  { id: "acc_monthly_fee_gen", category: "Accounting", name: "Monthly Fee Generation (Draft/Prep Only)", trigger: "calendar.month_start", targetPanel: "accountant", role: "accountant", schedule: "monthly", safeAction: "prepare_fee_ledger", requiresApproval: true },
  { id: "acc_fee_due_reminder", category: "Accounting", name: "Fee Due Reminder", trigger: "fee.overdue", targetPanel: "guardian", role: "accountant", schedule: "weekly", safeAction: "queue_reminder" },
  { id: "acc_salary_prep", category: "Accounting", name: "Salary Calculation Preparation", trigger: "calendar.month_end", targetPanel: "accountant", role: "accountant", schedule: "monthly", safeAction: "prepare_salary_draft", requiresApproval: true },
  { id: "acc_monthly_income_summary", category: "Accounting", name: "Monthly Income Summary", trigger: "calendar.month_end", targetPanel: "accountant", role: "accountant", schedule: "monthly", safeAction: "generate_summary" },
  { id: "acc_monthly_expense_summary", category: "Accounting", name: "Monthly Expense Summary", trigger: "calendar.month_end", targetPanel: "accountant", role: "accountant", schedule: "monthly", safeAction: "generate_summary" },
  { id: "acc_donation_summary", category: "Accounting", name: "Donation Summary", trigger: "calendar.month_end", targetPanel: "accountant", role: "accountant", schedule: "monthly", safeAction: "generate_summary" },
  { id: "acc_cashbook_summary", category: "Accounting", name: "Cashbook Summary", trigger: "calendar.daily_close", targetPanel: "accountant", role: "accountant", schedule: "daily", safeAction: "generate_summary" },
  { id: "acc_financial_report", category: "Accounting", name: "Financial Report Generation", trigger: "calendar.month_end", targetPanel: "accountant", role: "accountant", schedule: "monthly", safeAction: "generate_report" },

  // Residential (Health & personal data restricted to authorized roles)
  { id: "res_daily_hostel_att", category: "Residential", name: "Daily Hostel Attendance Summary", trigger: "hostel_attendance.daily_close", targetPanel: "mushrif", role: "mushref", schedule: "daily", safeAction: "generate_summary" },
  { id: "res_meal_att_summary", category: "Residential", name: "Meal Attendance Summary", trigger: "meal.daily_close", targetPanel: "mushrif", role: "mushref", schedule: "daily", safeAction: "generate_summary" },
  { id: "res_room_capacity_alert", category: "Residential", name: "Room Capacity Alert", trigger: "room.near_capacity", targetPanel: "mushrif", role: "mushref", schedule: "event", safeAction: "queue_alert" },
  { id: "res_leave_expiry_reminder", category: "Residential", name: "Leave Expiry Reminder", trigger: "leave.expiring_soon", targetPanel: "mushrif", role: "mushref", schedule: "daily", safeAction: "queue_reminder" },
  { id: "res_expected_return_alert", category: "Residential", name: "Expected Return Alert", trigger: "gate.return_due", targetPanel: "gatekeeper", role: "mushref", schedule: "daily", safeAction: "queue_alert" },
  { id: "res_late_return_alert", category: "Residential", name: "Late Return Alert", trigger: "gate.late_return", targetPanel: "mushrif", role: "gatekeeper", schedule: "event", safeAction: "queue_alert" },
  { id: "res_food_expense_summary", category: "Residential", name: "Food Expense Summary", trigger: "calendar.month_end", targetPanel: "accountant", role: "mushref", schedule: "monthly", safeAction: "generate_summary" },

  // Examination (Publication strictly requires Admin Approval)
  { id: "exam_schedule_reminder", category: "Examination", name: "Exam Schedule Reminder", trigger: "exam.upcoming", targetPanel: "teacher", role: "admin", schedule: "daily", safeAction: "queue_reminder" },
  { id: "exam_marks_deadline", category: "Examination", name: "Marks Submission Deadline Alert", trigger: "exam.marks_deadline", targetPanel: "teacher", role: "admin", schedule: "daily", safeAction: "queue_reminder" },
  { id: "exam_pending_marks_alert", category: "Examination", name: "Pending Marks Alert", trigger: "exam.marks_pending", targetPanel: "admin", role: "admin", schedule: "daily", safeAction: "queue_alert" },
  { id: "exam_result_calc", category: "Examination", name: "Result Calculation (Draft)", trigger: "exam.marks_complete", targetPanel: "admin", role: "admin", schedule: "event", safeAction: "prepare_result_draft", requiresApproval: true },
  { id: "exam_result_approval_reminder", category: "Examination", name: "Result Approval Reminder", trigger: "result.pending_approval", targetPanel: "admin", role: "admin", schedule: "daily", safeAction: "queue_reminder", requiresApproval: true },
  { id: "exam_published_notify", category: "Examination", name: "Published Result Notification", trigger: "result.approved_published", targetPanel: "guardian", role: "admin", schedule: "event", safeAction: "queue_notification", requiresApproval: true },
  { id: "exam_marksheet_gen", category: "Examination", name: "Marksheet Generation (After Approval)", trigger: "result.approved_published", targetPanel: "admin", role: "admin", schedule: "event", safeAction: "generate_report", requiresApproval: true },
  { id: "exam_tabulation_gen", category: "Examination", name: "Tabulation Sheet Generation", trigger: "result.approved_published", targetPanel: "admin", role: "admin", schedule: "event", safeAction: "generate_report", requiresApproval: true },
]);

export const REPORT_MODULES = Object.freeze([
  { id: "students", label: "শিক্ষার্থী", collection: "students", allowedRoles: ["developer", "super_admin", "admin", "teacher", "mushref"], fields: ["studentId", "name", "className", "section", "roll", "status", "isResidential"] },
  { id: "attendance", label: "উপস্থিতি", collection: "attendance", allowedRoles: ["developer", "super_admin", "admin", "teacher"], fields: ["date", "studentName", "className", "section", "status", "markedBy"] },
  { id: "fees", label: "ফি ও বকেয়া", collection: "fee_records", allowedRoles: ["developer", "super_admin", "admin", "accountant"], fields: ["date", "studentName", "month", "amountPaisa", "paidPaisa", "duePaisa", "status"] },
  { id: "transactions", label: "আয়-ব্যয় লেনদেন", collection: "transactions", allowedRoles: ["developer", "super_admin", "admin", "accountant"], fields: ["date", "type", "category", "amountPaisa", "reference", "status"] },
  { id: "donations", label: "দান ও অনুদান", collection: "donations", allowedRoles: ["developer", "super_admin", "admin", "accountant"], fields: ["date", "donorName", "category", "amountPaisa", "status"] },
  { id: "results", label: "পরীক্ষার ফলাফল", collection: "results", allowedRoles: ["developer", "super_admin", "admin", "teacher"], fields: ["examName", "studentName", "className", "totalMarks", "grade", "status"] },
  { id: "leave_requests", label: "ছুটির আবেদন", collection: "leave_requests", allowedRoles: ["developer", "super_admin", "admin", "mushref", "gatekeeper"], fields: ["studentName", "fromDate", "toDate", "reason", "status"] },
  { id: "hostel_attendance", label: "আবাসিক উপস্থিতি", collection: "hostel_attendance", allowedRoles: ["developer", "super_admin", "admin", "mushref"], fields: ["date", "session", "studentName", "roomNo", "status"] },
  { id: "gate_logs", label: "গেট Entry/Exit", collection: "gate_logs", allowedRoles: ["developer", "super_admin", "admin", "gatekeeper", "mushref"], fields: ["date", "studentName", "direction", "verifiedBy", "status"] },
]);

export function buildIdempotencyKey(automationId, triggerEvent, dateBucket, entityId = "all") {
  const clean = (v) => String(v || "na").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48);
  return `${clean(automationId)}__${clean(triggerEvent)}__${clean(dateBucket)}__${clean(entityId)}`;
}

export function formatTaka(paisa) {
  const n = Number(paisa || 0);
  return `৳ ${(n / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

export function currentMonthPrefix() {
  return new Date().toISOString().slice(0, 7);
}

export async function listAutomations(institutionId, maxRows = 100) {
  const q = query(
    collection(db, "automations"),
    where("institutionId", "==", institutionId),
    limit(maxRows)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function createAutomationRule(session, payload) {
  const template = AUTOMATION_TEMPLATES.find((t) => t.id === payload.templateId);
  if (!template) {
    throw new Error("কেবল অনুমোদিত Automation Template ব্যবহার করা যাবে।");
  }
  const docData = {
    institutionId: session.institutionId,
    templateId: template.id,
    name: String(payload.name || template.name).trim().slice(0, 120),
    category: template.category,
    triggerEvent: String(payload.triggerEvent || template.trigger),
    conditions: String(payload.conditions || "").trim().slice(0, 300),
    actionTemplate: template.safeAction,
    requiresApproval: Boolean(template.requiresApproval),
    targetPanel: template.targetPanel,
    assignedRole: payload.assignedRole || template.role,
    schedule: payload.schedule || template.schedule,
    status: payload.status === "inactive" ? "inactive" : "active",
    executionCount: 0,
    lastExecutedAt: null,
    nextScheduledAt: payload.nextScheduledAt || null,
    createdBy: session.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const ref = await addDoc(collection(db, "automations"), docData);
  await logAuditEvent(session, "automation.created", "automations", ref.id, { name: docData.name, templateId: template.id });
  return { id: ref.id, ...docData };
}

export async function toggleAutomationStatus(session, automationId, nextStatus) {
  const status = nextStatus === "active" ? "active" : "inactive";
  await updateDoc(doc(db, "automations", automationId), {
    status,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });
  await logAuditEvent(session, `automation.${status}`, "automations", automationId, { status });
}

export async function triggerAutomationViaCloudFunction(automationId, dateBucket = todayISO(), entityId = "manual", retryOfId = null) {
  const fn = httpsCallable(functions, "runAutomationJob");
  const res = await fn({ automationId, dateBucket, entityId, retryOfId });
  return res.data;
}

export async function listAutomationExecutions(institutionId, maxRows = 50) {
  const q = query(
    collection(db, "automation_executions"),
    where("institutionId", "==", institutionId),
    limit(maxRows)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function listAutomationErrors(institutionId, maxRows = 50) {
  const q = query(
    collection(db, "automation_errors"),
    where("institutionId", "==", institutionId),
    limit(maxRows)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/**
 * Permission-aware Smart Report Builder query.
 * Fetches REAL Firestore documents with hard query limit for cost control.
 */
export async function runSmartReport(session, config) {
  const moduleDef = REPORT_MODULES.find((m) => m.id === config.moduleId);
  if (!moduleDef) throw new Error("অবৈধ Report Module।");
  if (!moduleDef.allowedRoles.includes(session.role)) {
    throw new Error("আপনার এই মডিউলের রিপোর্ট দেখার অনুমতি নেই।");
  }

  const maxRows = Math.min(Number(config.maxRows || 200), 500);
  const q = query(
    collection(db, moduleDef.collection),
    where("institutionId", "==", session.institutionId),
    limit(maxRows)
  );
  const snap = await getDocs(q);
  let rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  // Filters
  if (config.dateFrom) {
    rows = rows.filter((r) => !r.date || String(r.date) >= config.dateFrom);
  }
  if (config.dateTo) {
    rows = rows.filter((r) => !r.date || String(r.date) <= config.dateTo);
  }
  if (config.classFilter) {
    const cf = config.classFilter.toLowerCase();
    rows = rows.filter((r) => String(r.className || "").toLowerCase().includes(cf));
  }
  if (config.sectionFilter) {
    const sf = config.sectionFilter.toLowerCase();
    rows = rows.filter((r) => String(r.section || "").toLowerCase().includes(sf));
  }
  if (config.studentFilter) {
    const st = config.studentFilter.toLowerCase();
    rows = rows.filter((r) => String(r.studentName || r.name || "").toLowerCase().includes(st));
  }
  if (config.teacherFilter) {
    const tf = config.teacherFilter.toLowerCase();
    rows = rows.filter((r) => String(r.markedBy || r.teacherName || "").toLowerCase().includes(tf));
  }

  // Sorting
  if (config.sortBy) {
    const dir = config.sortDir === "desc" ? -1 : 1;
    rows.sort((a, b) => String(a[config.sortBy] ?? "").localeCompare(String(b[config.sortBy] ?? "")) * dir);
  }

  // Grouping summary
  const groupCounts = {};
  if (config.groupBy) {
    rows.forEach((r) => {
      const k = String(r[config.groupBy] || "অনির্ধারিত");
      groupCounts[k] = (groupCounts[k] || 0) + 1;
    });
  }

  const selectedFields = (config.fields && config.fields.length > 0)
    ? config.fields.filter((f) => moduleDef.fields.includes(f))
    : moduleDef.fields;

  return {
    title: String(config.title || `${moduleDef.label} রিপোর্ট`).trim(),
    moduleDef,
    selectedFields,
    rows,
    totalRows: rows.length,
    groupCounts,
    generatedAt: new Date().toISOString(),
  };
}

export async function saveReportConfig(session, config) {
  const ref = await addDoc(collection(db, "saved_reports"), {
    institutionId: session.institutionId,
    ownerUid: session.uid,
    title: String(config.title || "সংরক্ষিত রিপোর্ট").slice(0, 120),
    config,
    createdAt: serverTimestamp(),
  });
  await logAuditEvent(session, "report.saved", "saved_reports", ref.id, { title: config.title });
  return ref.id;
}

export function exportReportToCsv(reportResult) {
  const headers = reportResult.selectedFields;
  const escapeCsv = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
  const lines = [headers.map(escapeCsv).join(",")];
  for (const row of reportResult.rows) {
    lines.push(headers.map((h) => escapeCsv(row[h])).join(","));
  }
  // UTF-8 BOM ensures Excel opens Bengali text cleanly
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${reportResult.title.replace(/\s+/g, "_")}_${todayISO()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * REAL Firestore Smart Analytics — ZERO fake data.
 * Only fetches collections permitted by the current user's role.
 */
export async function fetchRealAnalytics(session) {
  const instId = session.institutionId;
  const canAcademic = ["developer", "super_admin", "admin", "teacher"].includes(session.role);
  const canFinance = ["developer", "super_admin", "admin", "accountant"].includes(session.role);
  const canResidential = ["developer", "super_admin", "admin", "mushref"].includes(session.role);

  const safeFetch = async (colName, max = 300) => {
    try {
      const snap = await getDocs(query(collection(db, colName), where("institutionId", "==", instId), limit(max)));
      return snap.docs.map((d) => d.data());
    } catch {
      return [];
    }
  };

  const result = {
    academic: null,
    financial: null,
    residential: null,
    generatedAt: new Date().toISOString(),
  };

  if (canAcademic) {
    const [students, attendance, results, academicRecords] = await Promise.all([
      safeFetch("students"),
      safeFetch("attendance"),
      safeFetch("results"),
      safeFetch("academic_records"),
    ]);
    const classCounts = {};
    students.forEach((s) => {
      const cls = s.className || "অনির্ধারিত";
      classCounts[cls] = (classCounts[cls] || 0) + 1;
    });
    const presentCount = attendance.filter((a) => a.status === "present").length;
    const absentCount = attendance.filter((a) => a.status === "absent").length;
    const passCount = results.filter((r) => r.status === "published" && String(r.grade || "").toUpperCase() !== "F").length;
    const failCount = results.filter((r) => r.status === "published" && String(r.grade || "").toUpperCase() === "F").length;

    result.academic = {
      totalStudents: students.length,
      classCounts,
      attendancePresent: presentCount,
      attendanceAbsent: absentCount,
      attendanceTotal: attendance.length,
      passCount,
      failCount,
      hifzRecords: academicRecords.length,
    };
  }

  if (canFinance) {
    const [txs, fees, donations] = await Promise.all([
      safeFetch("transactions"),
      safeFetch("fee_records"),
      safeFetch("donations"),
    ]);
    const month = currentMonthPrefix();
    let monthlyIncomePaisa = 0;
    let monthlyExpensePaisa = 0;
    let salaryPaisa = 0;
    txs.forEach((t) => {
      const amt = Number(t.amountPaisa || 0);
      if (String(t.date || "").startsWith(month)) {
        if (t.type === "income") monthlyIncomePaisa += amt;
        if (t.type === "expense") monthlyExpensePaisa += amt;
      }
      if (String(t.category || "").toLowerCase().includes("salary") || String(t.category || "").includes("বেতন")) {
        salaryPaisa += amt;
      }
    });
    let feeCollectedPaisa = 0;
    let feeDuePaisa = 0;
    fees.forEach((f) => {
      feeCollectedPaisa += Number(f.paidPaisa || 0);
      feeDuePaisa += Number(f.duePaisa || 0);
    });
    let donationPaisa = 0;
    donations.forEach((d) => {
      donationPaisa += Number(d.amountPaisa || 0);
    });

    result.financial = {
      monthlyIncomePaisa,
      monthlyExpensePaisa,
      feeCollectedPaisa,
      feeDuePaisa,
      salaryPaisa,
      donationPaisa,
      transactionCount: txs.length,
    };
  }

  if (canResidential) {
    const [rooms, leaves, meals] = await Promise.all([
      safeFetch("room_allocations"),
      safeFetch("leave_requests"),
      safeFetch("meal_menus"),
    ]);
    const activeLeaves = leaves.filter((l) => l.status === "approved").length;
    result.residential = {
      allocatedSeats: rooms.filter((r) => r.status === "active").length,
      totalLeaves: leaves.length,
      activeApprovedLeaves: activeLeaves,
      mealPlanCount: meals.length,
    };
  }

  return result;
}

/**
 * RULE-BASED INTELLIGENT ERP ASSISTANT
 * Explicitly NOT an external AI service (zero API key on frontend, zero fake AI claims).
 * Enforces strict RBAC, read-only guarantee, and permission isolation.
 */
export async function askRuleBasedAssistant(session, userQuestion) {
  const qText = String(userQuestion || "").trim();
  const lower = qText.toLowerCase();
  const instId = session.institutionId;

  // Block forbidden mutating requests immediately
  if (/(pay|payment|transfer|টাকা আদায়|পেমেন্ট|অনুমোদন কর|approve leave|publish result|permission পরিবর্তন|রোল পরিবর্তন)/i.test(qText)) {
    return {
      mode: "rule-based",
      permissionOk: true,
      answer: "নিরাপত্তা নীতির কারণে Assistant নিজে থেকে কোনো Payment, Leave Approval, Result Publication বা Permission পরিবর্তন করতে পারে না। অনুগ্রহ করে সংশ্লিষ্ট অনুমোদিত প্যানেল ও ওয়ার্কফ্লো ব্যবহার করুন।",
    };
  }

  const safeCountQuery = async (colName, max = 300) => {
    const snap = await getDocs(query(collection(db, colName), where("institutionId", "==", instId), limit(max)));
    return snap.docs.map((d) => d.data());
  };

  // Log query safely (non-blocking)
  addDoc(collection(db, "assistant_query_logs"), {
    institutionId: instId,
    uid: session.uid,
    role: session.role,
    queryPreview: qText.slice(0, 120),
    createdAt: serverTimestamp(),
  }).catch(() => {});

  // 1. Attendance questions
  if (/উপস্থিত|অনুপস্থিত|attendance|absent|present/i.test(qText)) {
    if (!["developer", "super_admin", "admin", "teacher"].includes(session.role)) {
      return {
        mode: "rule-based",
        permissionOk: false,
        answer: "সামগ্রিক উপস্থিতির তথ্য কেবল Admin বা Teacher রোলের জন্য অনুমোদিত।",
      };
    }
    const today = todayISO();
    const att = (await safeCountQuery("attendance")).filter((a) => a.date === today);
    const present = att.filter((a) => a.status === "present").length;
    const absentByClass = {};
    att.filter((a) => a.status === "absent").forEach((a) => {
      const c = a.className || "অনির্ধারিত";
      absentByClass[c] = (absentByClass[c] || 0) + 1;
    });
    const topClass = Object.entries(absentByClass).sort((a, b) => b[1] - a[1])[0];
    return {
      mode: "rule-based",
      permissionOk: true,
      answer: att.length === 0
        ? `আজ (${today}) এখনো কোনো উপস্থিতির রেকর্ড Firestore-এ পাওয়া যায়নি।`
        : `আজ (${today}) মোট ${present} জন উপস্থিত। সর্বাধিক অনুপস্থিত শ্রেণি: ${topClass ? `${topClass[0]} (${topClass[1]} জন)` : "নেই"}।`,
    };
  }

  // 2. Finance / Fee due questions
  if (/টাকা|জমা|বকেয়া|বেতন|fee|due|income|expense|আয়|ব্যয়/i.test(qText)) {
    if (!["developer", "super_admin", "admin", "accountant"].includes(session.role)) {
      return {
        mode: "rule-based",
        permissionOk: false,
        answer: "নিরাপত্তা নীতি: আর্থিক তথ্য কেবল Admin ও Accountant রোলের জন্য অনুমোদিত।",
      };
    }
    const month = currentMonthPrefix();
    const [txs, fees] = await Promise.all([safeCountQuery("transactions"), safeCountQuery("fee_records")]);
    const incomePaisa = txs
      .filter((t) => t.type === "income" && String(t.date || "").startsWith(month))
      .reduce((acc, t) => acc + Number(t.amountPaisa || 0), 0);
    const dueStudents = fees.filter((f) => Number(f.duePaisa || 0) > 0).length;
    return {
      mode: "rule-based",
      permissionOk: true,
      answer: `চলতি মাসে (${month}) মোট জমা (Income): ${formatTaka(incomePaisa)}। বকেয়া ফি রেকর্ড রয়েছে: ${dueStudents}টি।`,
    };
  }

  // 3. Marks submission / exam questions
  if (/marks|মার্ক|পরীক্ষা|ফলাফল|result|exam/i.test(qText)) {
    if (!["developer", "super_admin", "admin", "teacher"].includes(session.role)) {
      return {
        mode: "rule-based",
        permissionOk: false,
        answer: "পরীক্ষা ও Marks Submission তথ্য কেবল Admin ও Teacher রোলের জন্য অনুমোদিত।",
      };
    }
    const results = await safeCountQuery("results");
    const pending = results.filter((r) => r.status === "pending" || r.status === "draft").length;
    return {
      mode: "rule-based",
      permissionOk: true,
      answer: `Firestore-এ বর্তমানে Pending/Draft অবস্থায় ফলাফল বা Marks রেকর্ড রয়েছে: ${pending}টি (মোট রেকর্ড: ${results.length})। চূড়ান্ত প্রকাশের জন্য Admin Approval প্রয়োজন।`,
    };
  }

  // 4. Residential / leave questions
  if (/আবাসিক|ছুটি|hostel|leave|room/i.test(qText)) {
    if (!["developer", "super_admin", "admin", "mushref", "gatekeeper"].includes(session.role)) {
      return {
        mode: "rule-based",
        permissionOk: false,
        answer: "আবাসিক ও ছুটির সামগ্রিক তথ্য কেবল অনুমোদিত Admin, Mushrif বা Gatekeeper রোলের জন্য।",
      };
    }
    const leaves = await safeCountQuery("leave_requests");
    const activeApproved = leaves.filter((l) => l.status === "approved").length;
    const pendingLeaves = leaves.filter((l) => l.status === "pending").length;
    return {
      mode: "rule-based",
      permissionOk: true,
      answer: `মোট অনুমোদিত ছুটিতে থাকা রেকর্ড: ${activeApproved}টি এবং Pending ছুটির আবেদন: ${pendingLeaves}টি।`,
    };
  }

  // 5. Pending workflows / tasks
  if (/pending|workflow|কাজ|task|বাকি/i.test(lower)) {
    if (!["developer", "super_admin", "admin"].includes(session.role)) {
      return {
        mode: "rule-based",
        permissionOk: false,
        answer: "সিস্টেমের সব Pending Workflow সারসংক্ষেপ কেবল Admin দেখতে পারবেন।",
      };
    }
    const [leaves, results, automations] = await Promise.all([
      safeCountQuery("leave_requests"),
      safeCountQuery("results"),
      safeCountQuery("automations"),
    ]);
    return {
      mode: "rule-based",
      permissionOk: true,
      answer: `আজকের Pending সারসংক্ষেপ — Pending ছুটি: ${leaves.filter((l) => l.status === "pending").length}টি, Pending ফলাফল অনুমোদন: ${results.filter((r) => r.status === "pending").length}টি, সক্রিয় Automation: ${automations.filter((a) => a.status === "active").length}টি।`,
    };
  }

  // Default help message
  return {
    mode: "rule-based",
    permissionOk: true,
    answer: "আমি একটি Rule-based ERP Assistant (কোনো বাহ্যিক AI সংযুক্ত নয়)। আপনি নিচের প্রশ্নগুলো করতে পারেন: উপস্থিতি সারসংক্ষেপ, কোন ক্লাসে অনুপস্থিত বেশি, চলতি মাসের জমা ও বকেয়া, Pending Marks Submission, আবাসিক ছুটি বা আজকের Pending Workflow।",
  };
}
