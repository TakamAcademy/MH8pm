/**
 * Complete Accountant Panel UI (Phase 06)
 * Bengali Emerald Green/White/Gold interface covering all financial modules,
 * digital receipt reprint, masked bank accounts, Mushrif meal/residential integration,
 * 16 financial reports, and transaction correction requests.
 */
import {
  formatBdt,
  fromPaisa,
  sumPaisa,
  EXPENSE_APPROVAL_THRESHOLD_TAKA,
  loadAccountantOverview,
  listStudentsForFees,
  listInvoices,
  listPayments,
  listExpenses,
  listSalaries,
  listDonations,
  listBankAccounts,
  listBudgets,
  listResidentialAndMeals,
  collectStudentFeeAtomic,
  createInvoice,
  recordExpense,
  recordDonation,
  recordSalaryPayment,
  saveBankTransaction,
  saveBudgetEntry,
  submitTransactionCorrection,
  printMoneyReceipt,
  printVoucherHtml,
} from "./accountant.service.js";
import { exportRowsToCsv, printReportHtml } from "../admin/admin-crud.service.js";
import { showToast } from "../admin/admin-ui.js";
import { todayIsoDate, toBnNumber } from "../dashboard-service.js";

function esc(v) {
  return String(v ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function loading(c, title) {
  c.innerHTML = `<div class="page-head"><div><h1>${esc(title)}</h1></div></div><div class="section-card"><div class="state-box">⏳ লোড হচ্ছে...</div></div>`;
}

export async function renderAccountantModule(container, key, session) {
  try {
    if (key === "dashboard") return await drawDashboard(container, session);
    if (key === "fees") return await drawFees(container, session);
    if (key === "collect") return await drawCollectFee(container, session);
    if (key === "dues") return await drawDues(container, session);
    if (key === "salaries") return await drawSalaries(container, session);
    if (key === "donations") return await drawDonations(container, session);
    if (key === "expenses") return await drawExpenses(container, session);
    if (key === "cashbook") return await drawCashbook(container, session);
    if (key === "bank") return await drawBank(container, session);
    if (key === "residential_exp") return await drawResidentialExpense(container, session);
    if (key === "budget") return await drawBudget(container, session);
    if (key === "corrections") return await drawCorrections(container, session);
    if (key === "reports") return await drawReports(container, session);
  } catch (err) {
    container.innerHTML = `<div class="section-card"><div class="state-box error">ত্রুটি: ${esc(err.message)}</div></div>`;
  }
}

async function drawDashboard(c, s) {
  loading(c, "হিসাবরক্ষক ড্যাশবোর্ড");
  const d = await loadAccountantOverview(s);
  c.innerHTML = `
    <div class="page-head">
      <div><h1>হিসাবরক্ষক ড্যাশবোর্ড</h1><p>কেন্দ্রীয় আর্থিক ব্যবস্থাপনা • নিরাপদ Paisa (Integer) হিসাব</p></div>
      <span class="role-pill">💰 Accountant</span>
    </div>
    <div class="kpi-grid">
      <div class="kpi-card gold"><div class="kpi-label">মোট শিক্ষার্থী ফি</div><div class="kpi-value">${formatBdt(fromPaisa(d.totalFeePaisa))}</div></div>
      <div class="kpi-card"><div class="kpi-label">মোট আদায়</div><div class="kpi-value">${formatBdt(fromPaisa(d.totalCollectedPaisa))}</div></div>
      <div class="kpi-card gold"><div class="kpi-label">মোট বকেয়া</div><div class="kpi-value">${formatBdt(fromPaisa(d.totalDuePaisa))}</div><div class="kpi-sub">${toBnNumber(d.pendingPaymentsCount)}টি Pending ইনভয়েস</div></div>
      <div class="kpi-card"><div class="kpi-label">আজকের ব্যয়</div><div class="kpi-value">${formatBdt(fromPaisa(d.todayExpensePaisa))}</div></div>
      <div class="kpi-card"><div class="kpi-label">চলতি মাসের ব্যয়</div><div class="kpi-value">${formatBdt(fromPaisa(d.monthExpensePaisa))}</div></div>
      <div class="kpi-card"><div class="kpi-label">বেতন পরিশোধ</div><div class="kpi-value">${formatBdt(fromPaisa(d.salaryPaidPaisa))}</div></div>
      <div class="kpi-card gold"><div class="kpi-label">দান ও অনুদান (মাসিক)</div><div class="kpi-value">${formatBdt(fromPaisa(d.donationPaisa))}</div></div>
      <div class="kpi-card"><div class="kpi-label">আবাসিক ও খাবার ব্যয়</div><div class="kpi-value">${formatBdt(fromPaisa(d.residentialExpensePaisa))}</div><div class="kpi-sub">বোর্ডার: ${toBnNumber(d.residentialCount)} • মিল: ${toBnNumber(d.mealCount)}</div></div>
    </div>
    <div class="panel-grid">
      <div class="section-card">
        <h3>সর্বশেষ পেমেন্ট ও রসিদ</h3>
        ${d.recentPayments.length ? `<ul class="data-list">${d.recentPayments.map((p) => `<li><div><strong>${esc(p.receiptNo || p.id)}</strong><div style="font-size:0.8rem;color:var(--text-muted)">${esc(p.studentId)} • ${esc(p.paymentMethod)}</div></div><span class="status-tag gold">${formatBdt(p.amount)}</span></li>`).join("")}</ul>` : `<div class="state-box">কোনো পেমেন্ট নেই।</div>`}
      </div>
      <div class="section-card">
        <h3>আর্থিক নোটিশ ও অনুমোদন</h3>
        <div class="state-box" style="margin-bottom:10px;">Pending Expense Approval: <strong>${toBnNumber(d.pendingExpensesCount)}</strong>টি</div>
        ${d.notices.length ? `<ul class="data-list">${d.notices.map((n) => `<li><div><strong>${esc(n.title)}</strong></div><span class="status-tag">নোটিশ</span></li>`).join("")}</ul>` : `<div class="state-box">কোনো নোটিশ নেই।</div>`}
      </div>
    </div>
  `;
}

async function drawFees(c, s) {
  loading(c, "শিক্ষার্থী ফি ও ইনভয়েস");
  const invoices = await listInvoices(s);
  c.innerHTML = `
    <div class="page-head"><div><h1>Student Fee Management</h1><p>ইনভয়েস, ছাড়/স্কলারশিপ ও বকেয়া নির্ধারণ</p></div></div>
    <div class="section-card" style="margin-bottom:14px;">
      <form id="invForm" class="modal-form-grid">
        <div class="form-group"><label>শিক্ষার্থী ID</label><input name="studentId" required /></div>
        <div class="form-group"><label>নাম</label><input name="studentName" /></div>
        <div class="form-group"><label>শ্রেণি ID</label><input name="classId" /></div>
        <div class="form-group"><label>ফি ক্যাটাগরি</label><select name="feeType"><option>Admission Fee</option><option>Monthly Fee</option><option>Examination Fee</option><option>Session Fee</option><option>Residential Fee</option><option>Food Fee</option><option>Transport Fee</option><option>Other</option></select></div>
        <div class="form-group"><label>মাস/বছর (YYYY-MM)</label><input name="yearMonth" value="${todayIsoDate().slice(0, 7)}" required /></div>
        <div class="form-group"><label>মোট ফি (টাকা)</label><input name="totalAmount" type="number" step="0.01" min="0" required /></div>
        <div class="form-group"><label>ছাড় / Waiver / Scholarship</label><input name="discountAmount" type="number" step="0.01" min="0" value="0" /></div>
        <div class="modal-form-actions"><button type="submit" class="btn btn-primary btn-sm" style="width:auto;">ইনভয়েস তৈরি করুন</button></div>
      </form>
    </div>
    <div class="section-card">
      ${invoices.length ? `<div class="table-wrap"><table><thead><tr><th>ছাত্র ID</th><th>ফি</th><th>মাস</th><th>মোট</th><th>আদায়</th><th>বকেয়া</th><th>স্ট্যাটাস</th></tr></thead><tbody>${invoices.map((i) => `<tr><td>${esc(i.studentId)}</td><td>${esc(i.feeType)}</td><td>${esc(i.yearMonth)}</td><td>${formatBdt(i.totalAmount)}</td><td>${formatBdt(i.paidAmount)}</td><td>${formatBdt(i.dueAmount)}</td><td><span class="status-tag ${i.status === "paid" ? "" : "warn"}">${esc(i.status)}</span></td></tr>`).join("")}</tbody></table></div>` : `<div class="state-box">কোনো ইনভয়েস পাওয়া যায়নি।</div>`}
    </div>
  `;
  document.getElementById("invForm").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await createInvoice(s, { studentId: f.studentId.value.trim(), studentName: f.studentName.value.trim(), classId: f.classId.value.trim(), feeType: f.feeType.value, yearMonth: f.yearMonth.value.trim(), totalAmount: f.totalAmount.value, discountAmount: f.discountAmount.value });
      showToast("ইনভয়েস তৈরি হয়েছে।");
      drawFees(c, s);
    } catch (err) { showToast(err.message, "error"); }
  };
}

async function drawCollectFee(c, s) {
  loading(c, "ফি আদায় ও ডিজিটাল মানি রসিদ");
  const [invoices, payments, students] = await Promise.all([listInvoices(s), listPayments(s), listStudentsForFees(s)]);
  const studentMap = new Map(students.map((st) => [st.id, st]));
  const openInvoices = invoices.filter((i) => Number(i.dueAmount || 0) > 0);
  c.innerHTML = `
    <div class="page-head"><div><h1>Fee Collection (Atomic Transaction)</h1><p>Unique Transaction ID ও Duplicate Payment প্রতিরোধকৃত</p></div></div>
    <div class="section-card" style="margin-bottom:14px;">
      <form id="payForm" class="modal-form-grid">
        <div class="form-group"><label>বকেয়া ইনভয়েস নির্বাচন</label>
          <select name="invoiceId" required>${openInvoices.map((i) => `<option value="${esc(i.id)}" data-due="${i.dueAmount}">${esc(i.studentId)} • ${esc(i.feeType)} (${esc(i.yearMonth)}) — বকেয়া ${formatBdt(i.dueAmount)}</option>`).join("")}</select>
        </div>
        <div class="form-group"><label>পরিশোধের পরিমাণ (Partial সমর্থিত)</label><input name="amount" type="number" step="0.01" min="1" required /></div>
        <div class="form-group"><label>Payment Method</label><select name="paymentMethod"><option value="cash">Cash</option><option value="bank">Bank</option><option value="mfs">Mobile Financial Service</option></select></div>
        <div class="form-group"><label>Transaction Reference (ঐচ্ছিক)</label><input name="transactionRef" /></div>
        <div class="modal-form-actions"><button type="submit" class="btn btn-primary btn-sm" style="width:auto;">আদায় ও রসিদ তৈরি করুন</button></div>
      </form>
    </div>
    <div class="section-card">
      <h3>সাম্প্রতিক পেমেন্ট (Reprint মূল Transaction পরিবর্তন করবে না)</h3>
      ${payments.length ? `<div class="table-wrap"><table><thead><tr><th>Receipt No</th><th>ছাত্র ID</th><th>পদ্ধতি</th><th>টাকা</th><th>অ্যাকশন</th></tr></thead><tbody>${payments.slice(0, 20).map((p) => `<tr><td>${esc(p.receiptNo || p.id)}</td><td>${esc(p.studentId)}</td><td>${esc(p.paymentMethod)}</td><td>${formatBdt(p.amount)}</td><td><button class="btn btn-gold btn-sm" data-reprint="${esc(p.id)}">রসিদ Reprint</button></td></tr>`).join("")}</tbody></table></div>` : `<div class="state-box">কোনো পেমেন্ট নেই।</div>`}
    </div>
  `;
  document.getElementById("payForm").onsubmit = async (e) => {
    e.preventDefault();
    if (!confirm("আপনি কি নিশ্চিতভাবে এই পেমেন্ট সংগ্রহ করতে চান?")) return;
    const f = e.target;
    const invId = f.invoiceId.value;
    const selInv = openInvoices.find((x) => x.id === invId);
    const idempotencyKey = `pay_${invId}_${f.amount.value}_${todayIsoDate()}`.replace(/[^a-zA-Z0-9_-]/g, "_");
    try {
      const res = await collectStudentFeeAtomic(s, { invoiceId: invId, amount: f.amount.value, paymentMethod: f.paymentMethod.value, transactionRef: f.transactionRef.value.trim(), idempotencyKey });
      showToast(res.duplicate ? `ডুপ্লিকেট প্রতিরোধকৃত! রসিদ: ${res.receiptNo}` : `পেমেন্ট সম্পন্ন! রসিদ: ${res.receiptNo}`);
      const st = studentMap.get(selInv?.studentId);
      printMoneyReceipt({ payment: { receiptNo: res.receiptNo, studentId: selInv?.studentId, amount: f.amount.value, paymentMethod: f.paymentMethod.value, transactionRef: f.transactionRef.value }, studentName: st?.name || selInv?.studentName || "", classId: st?.classId || selInv?.classId || "", previousDue: selInv?.dueAmount || 0, remainingDue: Math.max(0, Number(selInv?.dueAmount || 0) - Number(f.amount.value || 0)), receiverName: s.displayName || s.email });
      drawCollectFee(c, s);
    } catch (err) { showToast(err.message, "error"); }
  };
  c.querySelectorAll("[data-reprint]").forEach((b) => {
    b.onclick = () => {
      const p = payments.find((x) => x.id === b.dataset.reprint);
      const st = studentMap.get(p?.studentId);
      printMoneyReceipt({ payment: p, studentName: st?.name || "", classId: st?.classId || "", previousDue: p.amount, remainingDue: 0, receiverName: s.displayName || s.email });
    };
  });
}

async function drawDues(c, s) {
  loading(c, "বকেয়া ব্যবস্থাপনা");
  const dues = (await listInvoices(s)).filter((i) => Number(i.dueAmount || 0) > 0);
  c.innerHTML = `
    <div class="page-head"><div><h1>Due Management</h1><p>মোট বকেয়া: ${formatBdt(fromPaisa(sumPaisa(dues, "dueAmount")))}</p></div><button class="btn btn-outline btn-sm" id="dueCsvBtn">CSV Export</button></div>
    <div class="section-card">${dues.length ? `<div class="table-wrap"><table><thead><tr><th>ছাত্র ID</th><th>শ্রেণি</th><th>ফি</th><th>মাস</th><th>বকেয়া</th></tr></thead><tbody>${dues.map((d) => `<tr><td>${esc(d.studentId)}</td><td>${esc(d.classId)}</td><td>${esc(d.feeType)}</td><td>${esc(d.yearMonth)}</td><td>${formatBdt(d.dueAmount)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="state-box">কোনো বকেয়া নেই।</div>`}</div>
  `;
  document.getElementById("dueCsvBtn").onclick = () => exportRowsToCsv("student_dues", dues);
}

async function drawSalaries(c, s) {
  loading(c, "বেতন ব্যবস্থাপনা");
  const rows = await listSalaries(s);
  c.innerHTML = `
    <div class="page-head"><div><h1>Teacher & Employee Salary Management</h1></div></div>
    <div class="section-card" style="margin-bottom:14px;">
      <form id="salForm" class="modal-form-grid">
        <div class="form-group"><label>Staff ID</label><input name="staffId" required /></div>
        <div class="form-group"><label>নাম</label><input name="staffName" required /></div>
        <div class="form-group"><label>ধরন</label><select name="staffType"><option value="teacher">Teacher</option><option value="employee">Employee</option></select></div>
        <div class="form-group"><label>মাস (YYYY-MM)</label><input name="yearMonth" value="${todayIsoDate().slice(0, 7)}" required /></div>
        <div class="form-group"><label>Basic Salary</label><input name="baseSalary" type="number" step="0.01" required /></div>
        <div class="form-group"><label>Allowance</label><input name="allowance" type="number" step="0.01" value="0" /></div>
        <div class="form-group"><label>Bonus</label><input name="bonus" type="number" step="0.01" value="0" /></div>
        <div class="form-group"><label>Advance / Deduction</label><input name="deduction" type="number" step="0.01" value="0" /></div>
        <div class="modal-form-actions"><button type="submit" class="btn btn-primary btn-sm" style="width:auto;">বেতন পরিশোধ ও ভাউচার</button></div>
      </form>
    </div>
    <div class="section-card">${rows.length ? `<div class="table-wrap"><table><thead><tr><th>ভাউচার</th><th>নাম</th><th>মাস</th><th>Net Salary</th><th>অবস্থা</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.voucherNo)}</td><td>${esc(r.staffName)}</td><td>${esc(r.yearMonth)}</td><td>${formatBdt(r.netPayable)}</td><td><span class="status-tag">${esc(r.status)}</span></td></tr>`).join("")}</tbody></table></div>` : `<div class="state-box">কোনো বেতন রেকর্ড নেই।</div>`}</div>
  `;
  document.getElementById("salForm").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const res = await recordSalaryPayment(s, { staffId: f.staffId.value.trim(), staffName: f.staffName.value.trim(), staffType: f.staffType.value, yearMonth: f.yearMonth.value.trim(), baseSalary: f.baseSalary.value, allowance: f.allowance.value, bonus: f.bonus.value, deduction: f.deduction.value });
      showToast(`বেতন পরিশোধিত! ভাউচার: ${res.voucherNo}`);
      printVoucherHtml("Salary Voucher", res.voucherNo, [["নাম", f.staffName.value], ["মাস", f.yearMonth.value], ["Net Salary", formatBdt(res.netPayable)]]);
      drawSalaries(c, s);
    } catch (err) { showToast(err.message, "error"); }
  };
}

async function drawDonations(c, s) {
  loading(c, "দান ও অনুদান");
  const rows = await listDonations(s);
  c.innerHTML = `
    <div class="page-head"><div><h1>Income & Donation Management</h1><p>দাতার ব্যক্তিগত তথ্য শুধু অনুমোদিত ব্যবহারকারী দেখতে পারবেন</p></div></div>
    <div class="section-card" style="margin-bottom:14px;">
      <form id="donForm" class="modal-form-grid">
        <div class="form-group"><label>দাতার নাম</label><input name="donorName" required /></div>
        <div class="form-group"><label>যোগাযোগ (সুরক্ষিত)</label><input name="contact" /></div>
        <div class="form-group"><label>পরিমাণ (টাকা)</label><input name="amount" type="number" step="0.01" required /></div>
        <div class="form-group"><label>তারিখ</label><input name="date" type="date" value="${todayIsoDate()}" required /></div>
        <div class="form-group"><label>Fund Category</label><select name="fundCategory"><option value="zakat">Zakat Fund</option><option value="general">General Fund</option><option value="special">Special Fund</option><option value="other_income">Other Income</option></select></div>
        <div class="form-group"><label>উদ্দেশ্য</label><input name="purpose" /></div>
        <div class="modal-form-actions"><button type="submit" class="btn btn-primary btn-sm" style="width:auto;">রসিদসহ সংরক্ষণ</button></div>
      </form>
    </div>
    <div class="section-card">${rows.length ? `<div class="table-wrap"><table><thead><tr><th>রসিদ</th><th>দাতা</th><th>ফান্ড</th><th>তারিখ</th><th>পরিমাণ</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.receiptNo)}</td><td>${esc(r.donorName)}</td><td>${esc(r.fundCategory)}</td><td>${esc(r.date)}</td><td>${formatBdt(r.amount)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="state-box">কোনো অনুদান রেকর্ড নেই।</div>`}</div>
  `;
  document.getElementById("donForm").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const res = await recordDonation(s, { donorName: f.donorName.value.trim(), contact: f.contact.value.trim(), amount: f.amount.value, date: f.date.value, fundCategory: f.fundCategory.value, purpose: f.purpose.value.trim() });
      showToast(`অনুদান সংরক্ষিত! রসিদ: ${res.receiptNo}`);
      printVoucherHtml("Donation Receipt", res.receiptNo, [["দাতা", f.donorName.value], ["ফান্ড", f.fundCategory.value], ["টাকা", formatBdt(f.amount.value)]]);
      drawDonations(c, s);
    } catch (err) { showToast(err.message, "error"); }
  };
}

async function drawExpenses(c, s) {
  loading(c, "ব্যয় ব্যবস্থাপনা");
  const rows = await listExpenses(s);
  c.innerHTML = `
    <div class="page-head"><div><h1>Expense Management</h1><p>৳ ${toBnNumber(EXPENSE_APPROVAL_THRESHOLD_TAKA)}-এর বেশি ব্যয়ে Admin Approval বাধ্যতামূলক</p></div></div>
    <div class="section-card" style="margin-bottom:14px;">
      <form id="expForm" class="modal-form-grid">
        <div class="form-group"><label>ক্যাটাগরি</label><select name="category"><option>Food Expense</option><option>Residential Expense</option><option>Utility Bill</option><option>Electricity</option><option>Water</option><option>Gas</option><option>Staff Expense</option><option>Education Materials</option><option>Maintenance</option><option>Medical Expense</option><option>Transport</option><option>Other Expense</option></select></div>
        <div class="form-group"><label>টাকা</label><input name="amount" type="number" step="0.01" required /></div>
        <div class="form-group"><label>তারিখ</label><input name="date" type="date" value="${todayIsoDate()}" required /></div>
        <div class="form-group"><label>Payee</label><input name="payee" required /></div>
        <div class="form-group"><label>বিবরণ</label><input name="description" required /></div>
        <div class="form-group"><label>Payment Method</label><select name="paymentMethod"><option value="cash">Cash</option><option value="bank">Bank</option><option value="mfs">MFS</option></select></div>
        <div class="modal-form-actions"><button type="submit" class="btn btn-primary btn-sm" style="width:auto;">ব্যয় ও ভাউচার তৈরি</button></div>
      </form>
    </div>
    <div class="section-card">${rows.length ? `<div class="table-wrap"><table><thead><tr><th>ভাউচার</th><th>ক্যাটাগরি</th><th>Payee</th><th>তারিখ</th><th>টাকা</th><th>স্ট্যাটাস</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.voucherNo)}</td><td>${esc(r.category)}</td><td>${esc(r.payee)}</td><td>${esc(r.date)}</td><td>${formatBdt(r.amount)}</td><td><span class="status-tag ${r.status === "pending_approval" ? "warn" : ""}">${esc(r.status)}</span></td></tr>`).join("")}</tbody></table></div>` : `<div class="state-box">কোনো ব্যয় রেকর্ড নেই।</div>`}</div>
  `;
  document.getElementById("expForm").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const res = await recordExpense(s, { category: f.category.value, amount: f.amount.value, date: f.date.value, payee: f.payee.value.trim(), description: f.description.value.trim(), paymentMethod: f.paymentMethod.value });
      showToast(res.needsApproval ? `ভাউচার ${res.voucherNo} Admin অনুমোদনে পাঠানো হয়েছে।` : `ব্যয় সংরক্ষিত! ভাউচার: ${res.voucherNo}`);
      printVoucherHtml("Expense Voucher", res.voucherNo, [["ক্যাটাগরি", f.category.value], ["Payee", f.payee.value], ["টাকা", formatBdt(f.amount.value)]]);
      drawExpenses(c, s);
    } catch (err) { showToast(err.message, "error"); }
  };
}

async function drawCashbook(c, s) {
  loading(c, "ক্যাশবুক");
  const [payments, donations, expenses, salaries] = await Promise.all([listPayments(s), listDonations(s), listExpenses(s), listSalaries(s)]);
  const cashInPaisa = sumPaisa(payments, "amount") + sumPaisa(donations, "amount");
  const cashOutPaisa = sumPaisa(expenses, "amount") + sumPaisa(salaries, "netPayable");
  const closingPaisa = cashInPaisa - cashOutPaisa;
  c.innerHTML = `
    <div class="page-head"><div><h1>Cashbook Management</h1></div></div>
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">মোট Cash In</div><div class="kpi-value">${formatBdt(fromPaisa(cashInPaisa))}</div></div>
      <div class="kpi-card"><div class="kpi-label">মোট Cash Out</div><div class="kpi-value">${formatBdt(fromPaisa(cashOutPaisa))}</div></div>
      <div class="kpi-card gold"><div class="kpi-label">Closing Balance</div><div class="kpi-value">${formatBdt(fromPaisa(closingPaisa))}</div></div>
    </div>
  `;
}

async function drawBank(c, s) {
  loading(c, "ব্যাংক ব্যবস্থাপনা");
  const rows = await listBankAccounts(s);
  c.innerHTML = `
    <div class="page-head"><div><h1>Bank Management</h1><p>নিরাপত্তার স্বার্থে সম্পূর্ণ অ্যাকাউন্ট নম্বর প্রদর্শন করা হয় না</p></div></div>
    <div class="section-card" style="margin-bottom:14px;">
      <form id="bankForm" class="modal-form-grid">
        <div class="form-group"><label>ব্যাংকের নাম</label><input name="bankName" required /></div>
        <div class="form-group"><label>অ্যাকাউন্ট নাম</label><input name="accountName" required /></div>
        <div class="form-group"><label>Account Reference</label><input name="accountRef" required /></div>
        <div class="form-group"><label>ধরন</label><select name="txType"><option value="deposit">Deposit</option><option value="withdrawal">Withdrawal</option><option value="transfer">Bank Transfer</option></select></div>
        <div class="form-group"><label>টাকা</label><input name="amount" type="number" step="0.01" required /></div>
        <div class="modal-form-actions"><button type="submit" class="btn btn-primary btn-sm" style="width:auto;">লেনদেন সংরক্ষণ</button></div>
      </form>
    </div>
    <div class="section-card">${rows.length ? `<div class="table-wrap"><table><thead><tr><th>ব্যাংক</th><th>Reference</th><th>ধরন</th><th>তারিখ</th><th>টাকা</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.bankName)}</td><td>${esc(r.accountRefMasked)}</td><td>${esc(r.txType)}</td><td>${esc(r.date)}</td><td>${formatBdt(r.amount)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="state-box">কোনো ব্যাংক লেনদেন নেই।</div>`}</div>
  `;
  document.getElementById("bankForm").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try { await saveBankTransaction(s, { bankName: f.bankName.value.trim(), accountName: f.accountName.value.trim(), accountRef: f.accountRef.value.trim(), txType: f.txType.value, amount: f.amount.value }); showToast("ব্যাংক লেনদেন সংরক্ষিত।"); drawBank(c, s); } catch (err) { showToast(err.message, "error"); }
  };
}

async function drawResidentialExpense(c, s) {
  loading(c, "আবাসিক ও খাবারের ব্যয়");
  const d = await listResidentialAndMeals(s);
  c.innerHTML = `
    <div class="page-head"><div><h1>Residential & Meal Expense (Mushrif সংযুক্ত)</h1></div></div>
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">আবাসিক শিক্ষার্থী</div><div class="kpi-value">${toBnNumber(d.residential.length)}</div></div>
      <div class="kpi-card gold"><div class="kpi-label">মোট খাবার এন্ট্রি</div><div class="kpi-value">${toBnNumber(d.meals.reduce((a, m) => a + (Number(m.headCount) || 0), 0))}</div></div>
      <div class="kpi-card"><div class="kpi-label">খাবার/আবাসিক ব্যয়</div><div class="kpi-value">${formatBdt(fromPaisa(sumPaisa(d.foodExpenses, "amount")))}</div></div>
    </div>
  `;
}

async function drawBudget(c, s) {
  loading(c, "বাজেট ব্যবস্থাপনা");
  const rows = await listBudgets(s);
  c.innerHTML = `
    <div class="page-head"><div><h1>Budget Management</h1><p>বাজেট পরিবর্তন Admin অনুমোদনসাপেক্ষে কার্যকর হবে</p></div></div>
    <div class="section-card" style="margin-bottom:14px;">
      <form id="budForm" class="modal-form-grid">
        <div class="form-group"><label>সময়কাল</label><select name="periodType"><option value="monthly">Monthly</option><option value="annual">Annual</option></select></div>
        <div class="form-group"><label>লেবেল (উদা: 2027-01)</label><input name="periodLabel" required /></div>
        <div class="form-group"><label>ক্যাটাগরি</label><input name="category" required /></div>
        <div class="form-group"><label>আনুমানিক আয়</label><input name="estimatedIncome" type="number" step="0.01" value="0" /></div>
        <div class="form-group"><label>আনুমানিক ব্যয়</label><input name="estimatedExpense" type="number" step="0.01" value="0" /></div>
        <div class="modal-form-actions"><button type="submit" class="btn btn-primary btn-sm" style="width:auto;">বাজেট প্রস্তাব পাঠান</button></div>
      </form>
    </div>
    <div class="section-card">${rows.length ? `<div class="table-wrap"><table><thead><tr><th>সময়কাল</th><th>ক্যাটাগরি</th><th>আনুমানিক আয়</th><th>আনুমানিক ব্যয়</th><th>স্ট্যাটাস</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.periodLabel)}</td><td>${esc(r.category)}</td><td>${formatBdt(r.estimatedIncome)}</td><td>${formatBdt(r.estimatedExpense)}</td><td><span class="status-tag warn">${esc(r.status)}</span></td></tr>`).join("")}</tbody></table></div>` : `<div class="state-box">কোনো বাজেট রেকর্ড নেই।</div>`}</div>
  `;
  document.getElementById("budForm").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try { await saveBudgetEntry(s, { periodType: f.periodType.value, periodLabel: f.periodLabel.value.trim(), category: f.category.value.trim(), estimatedIncome: f.estimatedIncome.value, estimatedExpense: f.estimatedExpense.value }); showToast("বাজেট প্রস্তাব Admin অনুমোদনে পাঠানো হয়েছে।"); drawBudget(c, s); } catch (err) { showToast(err.message, "error"); }
  };
}

async function drawCorrections(c, s) {
  c.innerHTML = `
    <div class="page-head"><div><h1>Transaction Correction Request</h1><p>মূল আর্থিক Transaction কখনো সরাসরি মুছে ফেলা হয় না</p></div></div>
    <div class="section-card">
      <form id="corrForm" class="modal-form-grid">
        <div class="form-group"><label>Collection</label><select name="collectionName"><option value="payments">payments</option><option value="expenses">expenses</option><option value="salaries">salaries</option><option value="donations">donations</option></select></div>
        <div class="form-group"><label>Original Transaction ID</label><input name="txId" required /></div>
        <div class="form-group"><label>প্রস্তাবিত পরিমাণ (ঐচ্ছিক)</label><input name="requestedAmount" type="number" step="0.01" /></div>
        <div class="form-group" style="grid-column:1/-1;"><label>সংশোধনের কারণ</label><textarea name="reason" rows="2" required></textarea></div>
        <div class="modal-form-actions"><button type="submit" class="btn btn-primary btn-sm" style="width:auto;">Correction Request পাঠান</button></div>
      </form>
    </div>
  `;
  document.getElementById("corrForm").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try { await submitTransactionCorrection(s, { collectionName: f.collectionName.value, txId: f.txId.value.trim(), requestedAmount: f.requestedAmount.value, reason: f.reason.value.trim() }); showToast("সংশোধন আবেদন Admin-এ পাঠানো হয়েছে।"); f.reset(); } catch (err) { showToast(err.message, "error"); }
  };
}

async function drawReports(c, s) {
  const reports = [
    ["Daily Income Report", () => listPayments(s)],
    ["Daily Expense Report", () => listExpenses(s)],
    ["Student Fee Collection Report", () => listPayments(s)],
    ["Student Due Report", () => listInvoices(s)],
    ["Salary Report", () => listSalaries(s)],
    ["Donation Report", () => listDonations(s)],
    ["Bank Report", () => listBankAccounts(s)],
    ["Budget Report", () => listBudgets(s)],
  ];
  c.innerHTML = `<div class="page-head"><div><h1>আর্থিক রিপোর্ট সমূহ</h1></div></div><div class="kpi-grid">${reports.map(([label], i) => `<div class="kpi-card"><div class="kpi-label">${esc(label)}</div><div style="margin-top:10px;display:flex;gap:6px;"><button class="btn btn-outline btn-sm" data-ac="${i}">CSV</button><button class="btn btn-gold btn-sm" data-ap="${i}">PDF/Print</button></div></div>`).join("")}</div>`;
  reports.forEach(([label, fn], i) => {
    c.querySelector(`[data-ac="${i}"]`).onclick = async () => { const rows = await fn(); if (!rows.length) return showToast("কোনো ডেটা নেই।", "error"); exportRowsToCsv(label.replace(/\s+/g, "_"), rows); };
    c.querySelector(`[data-ap="${i}"]`).onclick = async () => { const rows = await fn(); if (!rows.length) return showToast("কোনো ডেটা নেই।", "error"); printReportHtml(label, Object.keys(rows[0]).filter((k) => !["createdAt", "updatedAt", "institutionId"].includes(k)).slice(0, 6), rows); };
  });
}
