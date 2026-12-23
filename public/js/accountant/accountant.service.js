/**
 * Accountant Panel Financial Service (Phase 06)
 * - Uses INTEGER MINOR UNITS (paisa = Math.round(taka * 100)) to eliminate floating-point drift.
 * - Uses server-side atomic Cloud Function `recordFinancialPayment` for fee collection (idempotency-protected).
 * - Never hard-deletes financial transactions; uses Correction Requests + immutable Audit Logs.
 */
import {
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  setDoc,
  query,
  where,
  orderBy,
  serverTimestamp,
  limit,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js";
import { initFirebase } from "../firebase-init.js";
import { logAuditEvent } from "../audit-service.js";
import { todayIsoDate, clearDashboardCache } from "../dashboard-service.js";

// ==================== SAFE INTEGER MINOR-UNIT MATH (PAISA) ====================
export function toPaisa(taka) {
  const n = Number(taka);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function fromPaisa(paisa) {
  return (Number(paisa) || 0) / 100;
}

export function formatBdt(taka) {
  const fixed = fromPaisa(toPaisa(taka)).toFixed(2);
  const map = "০১২৩৪৫৬৭৮৯";
  return `৳ ${fixed.replace(/\d/g, (d) => map[d])}`;
}

export function sumPaisa(rows, field) {
  return rows.reduce((acc, r) => acc + toPaisa(r[field] || 0), 0);
}

export const EXPENSE_APPROVAL_THRESHOLD_TAKA = 10000;

async function listInst(colName, instId, extra = [], maxRows = 400) {
  const { db } = initFirebase();
  const q = query(collection(db, colName), where("institutionId", "==", instId), ...extra, limit(maxRows));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((r) => !r.isDeleted);
}

export async function loadAccountantOverview(session) {
  const instId = session.institutionId;
  const today = todayIsoDate();
  const monthPrefix = today.slice(0, 7);

  const [payments, expenses, invoices, salaries, donations, residential, meals, notices, instSnap] = await Promise.all([
    listInst("payments", instId, [orderBy("paidAt", "desc")], 400),
    listInst("expenses", instId, [], 400),
    listInst("invoices", instId, [], 500),
    listInst("salaries", instId, [], 200),
    listInst("donations", instId, [], 200),
    listInst("residential", instId, [], 300),
    listInst("meals", instId, [], 100),
    listInst("notices", instId, [], 10),
    getDoc(doc(initFirebase().db, "institutions", instId)),
  ]);

  const monthExpenses = expenses.filter((e) => String(e.date || "").startsWith(monthPrefix));
  const todayExpenses = expenses.filter((e) => e.date === today);
  const monthDonations = donations.filter((d) => String(d.date || "").startsWith(monthPrefix));
  const pendingExpenses = expenses.filter((e) => e.status === "pending_approval");
  const pendingInvoices = invoices.filter((i) => toPaisa(i.dueAmount) > 0);
  const resExpenses = expenses.filter((e) => ["Food Expense", "Residential Expense"].includes(e.category));

  return {
    institution: instSnap.exists() ? instSnap.data() : {},
    totalFeePaisa: sumPaisa(invoices, "totalAmount"),
    totalCollectedPaisa: sumPaisa(payments, "amount"),
    totalDuePaisa: sumPaisa(invoices, "dueAmount"),
    todayExpensePaisa: sumPaisa(todayExpenses, "amount"),
    monthExpensePaisa: sumPaisa(monthExpenses, "amount"),
    salaryPaidPaisa: sumPaisa(salaries.filter((s) => s.status === "paid"), "netPayable"),
    donationPaisa: sumPaisa(monthDonations, "amount"),
    residentialExpensePaisa: sumPaisa(resExpenses, "amount"),
    pendingPaymentsCount: pendingInvoices.length,
    pendingExpensesCount: pendingExpenses.length,
    residentialCount: residential.length,
    mealCount: meals.reduce((a, m) => a + (Number(m.headCount) || 0), 0),
    recentPayments: payments.slice(0, 8),
    recentExpenses: expenses.slice(0, 6),
    notices: notices.slice(0, 5),
  };
}

export async function listStudentsForFees(session) {
  return listInst("students", session.institutionId, [], 600);
}

export async function listFeeTypes(session) {
  return listInst("fee_types", session.institutionId, [], 100);
}

export async function listInvoices(session) {
  return listInst("invoices", session.institutionId, [], 500);
}

export async function listPayments(session) {
  return listInst("payments", session.institutionId, [orderBy("paidAt", "desc")], 400);
}

export async function listExpenses(session) {
  return listInst("expenses", session.institutionId, [], 400);
}

export async function listSalaries(session) {
  return listInst("salaries", session.institutionId, [], 300);
}

export async function listDonations(session) {
  return listInst("donations", session.institutionId, [], 300);
}

export async function listBankAccounts(session) {
  return listInst("bank_accounts", session.institutionId, [], 50);
}

export async function listBudgets(session) {
  return listInst("budgets", session.institutionId, [], 100);
}

export async function listResidentialAndMeals(session) {
  const [residential, meals, expenses] = await Promise.all([
    listInst("residential", session.institutionId, [], 300),
    listInst("meals", session.institutionId, [], 100),
    listInst("expenses", session.institutionId, [], 300),
  ]);
  return {
    residential,
    meals,
    foodExpenses: expenses.filter((e) => ["Food Expense", "Residential Expense"].includes(e.category)),
  };
}

// ==================== ATOMIC FEE COLLECTION (CLOUD FUNCTION) ====================
export async function collectStudentFeeAtomic(session, { invoiceId, amount, paymentMethod, transactionRef, idempotencyKey }) {
  const paisa = toPaisa(amount);
  if (paisa <= 0) throw new Error("পেমেন্ট পরিমাণ অবশ্যই ০-এর বেশি হতে হবে।");
  const { functions } = initFirebase();
  const fn = httpsCallable(functions, "recordFinancialPayment");
  const res = await fn({
    invoiceId,
    amount: fromPaisa(paisa),
    paymentMethod,
    transactionRef: transactionRef || null,
    idempotencyKey: idempotencyKey || `pay_${invoiceId}_${Date.now()}`,
  });
  clearDashboardCache();
  return res.data;
}

export async function createInvoice(session, payload) {
  const { db } = initFirebase();
  const totalPaisa = toPaisa(payload.totalAmount);
  const discountPaisa = toPaisa(payload.discountAmount || 0);
  const netPaisa = Math.max(0, totalPaisa - discountPaisa);
  const ref = await addDoc(collection(db, "invoices"), {
    institutionId: session.institutionId,
    studentId: payload.studentId,
    studentName: payload.studentName || "",
    classId: payload.classId || "",
    feeType: payload.feeType,
    yearMonth: payload.yearMonth,
    totalAmount: fromPaisa(netPaisa),
    discountAmount: fromPaisa(discountPaisa),
    paidAmount: 0,
    dueAmount: fromPaisa(netPaisa),
    status: netPaisa === 0 ? "paid" : "unpaid",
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
    action: "CREATE_INVOICE",
    entityCollection: "invoices",
    entityId: ref.id,
    summary: `Invoice created for ${payload.studentId} (${fromPaisa(netPaisa)} BDT)`,
  });
  clearDashboardCache();
  return ref.id;
}

export async function recordExpense(session, payload) {
  const { db } = initFirebase();
  const amountPaisa = toPaisa(payload.amount);
  const needsApproval = fromPaisa(amountPaisa) > EXPENSE_APPROVAL_THRESHOLD_TAKA;
  const voucherNo = payload.voucherNo || `VCH-EXP-${Date.now().toString().slice(-6)}`;
  const ref = await addDoc(collection(db, "expenses"), {
    institutionId: session.institutionId,
    category: payload.category,
    amount: fromPaisa(amountPaisa),
    amountPaisa,
    date: payload.date,
    description: payload.description || "",
    payee: payload.payee || "",
    paymentMethod: payload.paymentMethod || "cash",
    voucherNo,
    remarks: payload.remarks || "",
    status: needsApproval ? "pending_approval" : "approved",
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
    action: needsApproval ? "EXPENSE_PENDING_APPROVAL" : "RECORD_EXPENSE",
    entityCollection: "expenses",
    entityId: ref.id,
    summary: `Expense ${voucherNo}: ${fromPaisa(amountPaisa)} BDT (${payload.category})`,
  });
  clearDashboardCache();
  return { id: ref.id, voucherNo, needsApproval };
}

export async function recordDonation(session, payload) {
  const { db } = initFirebase();
  const amountPaisa = toPaisa(payload.amount);
  const receiptNo = `DON-${Date.now().toString().slice(-6)}`;
  const ref = await addDoc(collection(db, "donations"), {
    institutionId: session.institutionId,
    donorName: payload.donorName,
    contact: payload.contact || "",
    amount: fromPaisa(amountPaisa),
    amountPaisa,
    date: payload.date,
    purpose: payload.purpose || "",
    fundCategory: payload.fundCategory || "general",
    paymentMethod: payload.paymentMethod || "cash",
    receiptNo,
    status: "completed",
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
    action: "RECORD_DONATION",
    entityCollection: "donations",
    entityId: ref.id,
    summary: `Donation ${receiptNo}: ${fromPaisa(amountPaisa)} BDT (${payload.fundCategory})`,
  });
  clearDashboardCache();
  return { id: ref.id, receiptNo };
}

export async function recordSalaryPayment(session, payload) {
  const { db } = initFirebase();
  const base = toPaisa(payload.baseSalary);
  const allow = toPaisa(payload.allowance || 0);
  const bonus = toPaisa(payload.bonus || 0);
  const advance = toPaisa(payload.advance || 0);
  const ded = toPaisa(payload.deduction || 0);
  const netPaisa = Math.max(0, base + allow + bonus - advance - ded);
  const docId = `${payload.staffId}_${payload.yearMonth}`.replace(/[^a-zA-Z0-9_-]/g, "_");
  const voucherNo = `SAL-${payload.yearMonth}-${payload.staffId.slice(0, 4)}`;

  await setDoc(doc(db, "salaries", docId), {
    institutionId: session.institutionId,
    staffId: payload.staffId,
    staffName: payload.staffName || "",
    staffType: payload.staffType || "teacher",
    yearMonth: payload.yearMonth,
    baseSalary: fromPaisa(base),
    allowance: fromPaisa(allow),
    bonus: fromPaisa(bonus),
    advance: fromPaisa(advance),
    deduction: fromPaisa(ded),
    netPayable: fromPaisa(netPaisa),
    netPaisa,
    paymentMethod: payload.paymentMethod || "cash",
    paidDate: payload.paidDate || todayIsoDate(),
    voucherNo,
    status: "paid",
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
    action: "PAY_SALARY",
    entityCollection: "salaries",
    entityId: docId,
    summary: `Salary paid ${voucherNo}: ${fromPaisa(netPaisa)} BDT to ${payload.staffName || payload.staffId}`,
  });
  clearDashboardCache();
  return { id: docId, voucherNo, netPayable: fromPaisa(netPaisa) };
}

export async function saveBankTransaction(session, payload) {
  const { db } = initFirebase();
  const rawAcc = String(payload.accountRef || "");
  const masked = rawAcc.length > 4 ? `****${rawAcc.slice(-4)}` : rawAcc;
  const amountPaisa = toPaisa(payload.amount);
  const ref = await addDoc(collection(db, "bank_accounts"), {
    institutionId: session.institutionId,
    bankName: payload.bankName,
    accountName: payload.accountName,
    accountRefMasked: masked,
    txType: payload.txType,
    amount: fromPaisa(amountPaisa),
    amountPaisa,
    date: payload.date || todayIsoDate(),
    remarks: payload.remarks || "",
    status: "completed",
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
    action: "BANK_TRANSACTION",
    entityCollection: "bank_accounts",
    entityId: ref.id,
    summary: `Bank ${payload.txType}: ${fromPaisa(amountPaisa)} BDT (${payload.bankName})`,
  });
  return ref.id;
}

export async function saveBudgetEntry(session, payload) {
  const { db } = initFirebase();
  const estInc = toPaisa(payload.estimatedIncome || 0);
  const estExp = toPaisa(payload.estimatedExpense || 0);
  const ref = await addDoc(collection(db, "budgets"), {
    institutionId: session.institutionId,
    periodType: payload.periodType || "monthly",
    periodLabel: payload.periodLabel,
    category: payload.category,
    estimatedIncome: fromPaisa(estInc),
    estimatedExpense: fromPaisa(estExp),
    status: "pending_approval",
    isDeleted: false,
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });
  return ref.id;
}

export async function submitTransactionCorrection(session, { collectionName, txId, reason, requestedAmount }) {
  const { db } = initFirebase();
  const ref = await addDoc(collection(db, "complaints"), {
    institutionId: session.institutionId,
    subject: `Financial Correction Request (${collectionName}: ${txId})`,
    category: "finance_correction",
    priority: "high",
    targetRoles: ["admin"],
    details: `Original Tx: ${collectionName}/${txId} | Requested Amount: ${requestedAmount || "N/A"} | Reason: ${reason}`,
    status: "open",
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
    action: "CORRECTION_REQUEST",
    entityCollection: collectionName,
    entityId: txId,
    summary: `Submitted correction request for ${collectionName}/${txId}`,
  });
  return ref.id;
}

// ==================== DIGITAL MONEY RECEIPT & VOUCHER PRINT ====================
export function printMoneyReceipt({ institution = {}, payment, studentName = "", classId = "", previousDue = 0, remainingDue = 0, receiverName = "" }) {
  const w = window.open("", "_blank", "width=680,height=640");
  if (!w) return;
  w.document.write(`<!DOCTYPE html><html lang="bn"><head><meta charset="utf-8"><title>Money Receipt ${payment.receiptNo || ""}</title>
    <style>
      body{font-family:"Noto Sans Bengali",system-ui,sans-serif;padding:24px;background:#f4f7f5}
      .rcp{max-width:580px;margin:0 auto;background:#fff;border:2px solid #064e3b;border-radius:12px;padding:20px}
      .hd{text-align:center;border-bottom:2px solid #c99a2e;padding-bottom:10px;margin-bottom:14px}
      h2{margin:0;color:#064e3b}
      table{width:100%;border-collapse:collapse;margin-top:12px;font-size:13px}
      th,td{border:1px solid #ccc;padding:7px 9px;text-align:left}
      th{background:#f2faf6}
      .sig{display:flex;justify-content:space-between;margin-top:34px;font-size:12px}
      @media print{button{display:none}body{background:#fff}}
    </style></head><body>
    <div style="text-align:center;margin-bottom:10px;"><button onclick="window.print()" style="padding:6px 14px;">রসিদ প্রিন্ট / PDF</button></div>
    <div class="rcp">
      <div class="hd">
        ${institution.logoUrl ? `<img src="${institution.logoUrl}" alt="Logo" style="height:48px;margin-bottom:6px;">` : ""}
        <h2>${institution.name || "মাদ্রাসা ম্যানেজমেন্ট ERP"}</h2>
        <div style="font-size:12px;color:#555">${institution.address || ""}</div>
        <div style="margin-top:6px;font-weight:700;color:#064e3b;">ডিজিটাল মানি রসিদ</div>
      </div>
      <p style="font-size:13px;"><strong>Receipt No:</strong> ${payment.receiptNo || payment.id} &nbsp;|&nbsp; <strong>Student ID:</strong> ${payment.studentId || ""} &nbsp;|&nbsp; <strong>নাম:</strong> ${studentName} (${classId})</p>
      <table>
        <thead><tr><th>বিবরণ</th><th>টাকা</th></tr></thead>
        <tbody>
          <tr><td>পূর্বের বকেয়া</td><td>${formatBdt(previousDue)}</td></tr>
          <tr><td>বর্তমান পরিশোধ (${payment.paymentMethod || "cash"})</td><td><strong>${formatBdt(payment.amount)}</strong></td></tr>
          <tr><td>অবশিষ্ট বকেয়া</td><td>${formatBdt(remainingDue)}</td></tr>
        </tbody>
      </table>
      <p style="font-size:12px;color:#555;margin-top:10px;">Transaction Ref: ${payment.transactionRef || "-"} | গ্রহণকারী: ${receiverName}</p>
      <div class="sig"><div>_______________________<br>অভিভাবকের স্বাক্ষর</div><div>_______________________<br>হিসাবরক্ষকের স্বাক্ষর</div></div>
    </div></body></html>`);
  w.document.close();
}

export function printVoucherHtml(title, voucherNo, rows) {
  const w = window.open("", "_blank", "width=640,height=560");
  if (!w) return;
  w.document.write(`<!DOCTYPE html><html lang="bn"><head><meta charset="utf-8"><title>${title} ${voucherNo}</title>
    <style>
      body{font-family:"Noto Sans Bengali",system-ui,sans-serif;padding:24px}
      .box{border:2px solid #064e3b;border-radius:10px;padding:18px}
      h2{margin:0;color:#064e3b;border-bottom:2px solid #c99a2e;padding-bottom:8px}
      table{width:100%;border-collapse:collapse;margin-top:12px}
      th,td{border:1px solid #ccc;padding:7px;text-align:left;font-size:13px}
      @media print{button{display:none}}
    </style></head><body>
    <button onclick="window.print()" style="margin-bottom:10px;padding:6px 12px;">ভাউচার প্রিন্ট / PDF</button>
    <div class="box"><h2>${title}</h2><p><strong>Voucher No:</strong> ${voucherNo}</p>
    <table><tbody>${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join("")}</tbody></table></div></body></html>`);
  w.document.close();
}
