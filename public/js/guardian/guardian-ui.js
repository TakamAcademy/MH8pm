/**
 * Guardian Panel UI (Phase 07)
 * Mobile-first Bengali parent portal with Emerald Green / White / Gold theme.
 * Supports multiple verified children with instant child switcher across all modules.
 */
import {
  loadGuardianProfile,
  requestGuardianProfileUpdate,
  requestStudentLinkVerification,
  loadVerifiedChildren,
  loadChildAttendance,
  loadChildLessons,
  loadChildQuranProgress,
  loadChildPublishedResults,
  loadChildRoutineAndCalendar,
  loadChildFeesAndPayments,
  prepareOnlinePaymentIntent,
  loadChildLeaves,
  submitLeaveApplication,
  loadChildResidentialInfo,
  loadNoticesAndNotifications,
  markNotificationRead,
  loadGuardianComplaints,
  submitGuardianComplaint,
  printHtmlReport,
  formatBdt,
  ONLINE_PAYMENT_GATEWAY_ENABLED,
} from "./guardian.service.js";
import { printMoneyReceipt } from "../accountant/accountant.service.js";
import { sendPasswordReset } from "../auth-service.js";

const guardianState = {
  activeStudentId: "",
  children: [],
  profile: null,
};

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function noticeBox(message, tone = "info") {
  const palette = {
    info: "background:#e8f5ee;border-left:4px solid #0b6e4f;color:#124532;",
    warn: "background:#fff7e6;border-left:4px solid #c9972c;color:#6e4e06;",
    danger: "background:#fdecec;border-left:4px solid #b42318;color:#7a271a;",
  };
  return `<div style="padding:12px 14px;border-radius:8px;margin-bottom:14px;${palette[tone] || palette.info}">${esc(message)}</div>`;
}

function toast(msg, isError = false) {
  const div = document.createElement("div");
  div.textContent = msg;
  div.style.cssText = `position:fixed;bottom:18px;right:18px;z-index:9999;padding:10px 16px;border-radius:8px;color:#fff;font-size:14px;background:${isError ? "#b42318" : "#0b6e4f"};box-shadow:0 6px 20px rgba(0,0,0,.2);`;
  document.body.appendChild(div);
  setTimeout(() => div.remove(), 3500);
}

function renderChildSwitcher(container, session, key) {
  if (!guardianState.children.length) return "";
  const opts = guardianState.children
    .map(
      (c) =>
        `<option value="${esc(c.id)}" ${c.id === guardianState.activeStudentId ? "selected" : ""}>${esc(c.name || c.nameBn || c.fullNameBn || c.nameEn || c.fullNameEn || c.id)} (${esc(c.className || c.classId || "-")}${(c.rollNo ?? c.roll) ? ` • রোল ${esc(c.rollNo ?? c.roll)}` : ""})</option>`
    )
    .join("");
  return `
    <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;background:#f4faf7;border:1px solid #cce3d6;padding:10px 14px;border-radius:10px;margin-bottom:16px;">
      <div style="font-weight:600;color:#0b6e4f;">সক্রিয় সন্তান নির্বাচন করুন (${guardianState.children.length} জন)</div>
      <select id="guardianChildSelect" style="min-width:220px;padding:8px 10px;border:1px solid #9cc7b1;border-radius:8px;background:#fff;">
        ${opts}
      </select>
    </div>
  `;
}

function bindChildSwitcher(container, session, key) {
  const sel = container.querySelector("#guardianChildSelect");
  if (!sel) return;
  sel.addEventListener("change", async (e) => {
    guardianState.activeStudentId = e.target.value;
    await renderGuardianModule(container, key, session);
  });
}

function getActiveChild() {
  return (
    guardianState.children.find((c) => c.id === guardianState.activeStudentId) ||
    guardianState.children[0] ||
    null
  );
}

function kpiCard(label, value, accent = "#0b6e4f") {
  return `<div style="background:#fff;border:1px solid #e1ebe5;border-top:3px solid ${accent};border-radius:10px;padding:14px;">
    <div style="font-size:12px;color:#556f63;">${esc(label)}</div>
    <div style="font-size:20px;font-weight:700;color:#143829;margin-top:4px;">${esc(value)}</div>
  </div>`;
}

export async function renderGuardianModule(container, key, session) {
  container.innerHTML = `<div style="padding:20px;color:#0b6e4f;">লোড হচ্ছে...</div>`;
  try {
    const [profile, children] = await Promise.all([
      loadGuardianProfile(session),
      loadVerifiedChildren(session),
    ]);
    guardianState.profile = profile;
    guardianState.children = children;
    if (!guardianState.activeStudentId || !children.some((c) => c.id === guardianState.activeStudentId)) {
      guardianState.activeStudentId = children[0]?.id || "";
    }

    const child = getActiveChild();
    const switcher = renderChildSwitcher(container, session, key);

    if (key === "dashboard") return await viewDashboard(container, session, profile, children, child, switcher);
    if (key === "profile") return await viewProfile(container, session, profile);
    if (key === "children") return await viewChildren(container, session, children, child, switcher);
    if (key === "attendance") return await viewAttendance(container, session, child, switcher);
    if (key === "lessons") return await viewLessons(container, session, child, switcher);
    if (key === "homework") return await viewHomework(container, session, child, switcher);
    if (key === "quran") return await viewQuran(container, session, child, switcher);
    if (key === "results") return await viewResults(container, session, child, switcher);
    if (key === "routine") return await viewRoutine(container, session, child, switcher);
    if (key === "fees") return await viewFees(container, session, child, switcher);
    if (key === "online_payment") return await viewOnlinePayment(container, session, child, switcher);
    if (key === "leave") return await viewLeave(container, session, child, switcher);
    if (key === "residential") return await viewResidential(container, session, child, switcher);
    if (key === "communication") return await viewCommunication(container, session, children);
    if (key === "reports") return await viewReports(container, session, child, switcher);

    return await viewDashboard(container, session, profile, children, child, switcher);
  } catch (err) {
    container.innerHTML = noticeBox(`তথ্য লোড করতে সমস্যা হয়েছে: ${err.message || err}`, "danger");
  }
}

function noChildBlock() {
  return noticeBox(
    "আপনার অ্যাকাউন্টের সাথে এখনো কোনো যাচাইকৃত সন্তান যুক্ত নেই। 'সন্তান ও প্রোফাইল' মডিউল থেকে সন্তান যুক্ত করার আবেদন পাঠান (Admin অনুমোদন প্রয়োজন)।",
    "warn"
  );
}

// 1. Dashboard
async function viewDashboard(container, session, profile, children, child, switcher) {
  let attRate = "0%";
  let dueText = formatBdt(0);
  let lastPay = "কোনো পেমেন্ট নেই";
  let lastLesson = "কোনো পাঠ রিপোর্ট নেই";
  let lastResult = "প্রকাশিত ফলাফল নেই";
  let hifzNote = "রেকর্ড নেই";
  let pendingLeaves = 0;

  if (child) {
    const [att, lessons, quran, results, fees, leaves] = await Promise.all([
      loadChildAttendance(session, child.id),
      loadChildLessons(session, child.id, child.classId),
      loadChildQuranProgress(session, child.id),
      loadChildPublishedResults(session, child.id),
      loadChildFeesAndPayments(session, child.id),
      loadChildLeaves(session, child.id),
    ]);
    attRate = `${att.summary.rate}%`;
    dueText = formatBdt(fees.totals.due);
    if (fees.payments.length) lastPay = formatBdt(fees.payments[0].amount || 0);
    if (lessons.length) lastLesson = lessons[0].topic || lessons[0].subjectName || "পাঠ সংরক্ষিত";
    if (results.length) lastResult = `${results[0].examName || "পরীক্ষা"} • ${results[0].grade || results[0].totalMarks || ""}`;
    if (quran.all.length) hifzNote = `${quran.all[0].sabak || quran.all[0].surah || quran.all[0].note || "আপডেট রয়েছে"}`;
    pendingLeaves = leaves.filter((l) => String(l.status || "").startsWith("pending")).length;
  }

  const comm = await loadNoticesAndNotifications(session);
  const unread = comm.notifications.filter((n) => !n.isRead).length;

  container.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px;">
      <div>
        <h2 style="margin:0;color:#0b6e4f;">স্বাগতম, ${esc(profile.fullNameBn || session.displayName || "অভিভাবক")}</h2>
        <div style="font-size:13px;color:#556f63;">মোবাইল: ${esc(profile.phone || "-")} • ইমেইল: ${esc(profile.email || "-")} • সংযুক্ত সন্তান: ${children.length} জন</div>
      </div>
      <div style="background:#0b6e4f;color:#fff;padding:6px 12px;border-radius:999px;font-size:12px;">অপঠিত নোটিফিকেশন: ${unread}</div>
    </div>
    ${switcher}
    ${!child ? noChildBlock() : `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:16px;">
        ${kpiCard("উপস্থিতির হার", attRate)}
        ${kpiCard("মোট বকেয়া ফি", dueText, "#c9972c")}
        ${kpiCard("সর্বশেষ পেমেন্ট", lastPay)}
        ${kpiCard("Pending Leave", String(pendingLeaves), "#c9972c")}
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-bottom:16px;">
        <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;">
          <h4 style="margin:0 0 8px;color:#0b6e4f;">সর্বশেষ পড়াশোনা ও কুরআন অগ্রগতি</h4>
          <p style="margin:4px 0;font-size:13px;"><strong>পাঠ:</strong> ${esc(lastLesson)}</p>
          <p style="margin:4px 0;font-size:13px;"><strong>হিফজ/নাজেরা:</strong> ${esc(hifzNote)}</p>
          <p style="margin:4px 0;font-size:13px;"><strong>সর্বশেষ ফলাফল:</strong> ${esc(lastResult)}</p>
        </div>
        <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;">
          <h4 style="margin:0 0 8px;color:#0b6e4f;">সাম্প্রতিক নোটিশ (${comm.notices.length})</h4>
          ${comm.notices.slice(0, 4).map((n) => `<div style="font-size:13px;padding:4px 0;border-bottom:1px dashed #e1ebe5;">• ${esc(n.title || n.subject || "নোটিশ")}</div>`).join("") || `<div style="font-size:13px;color:#667;">কোনো নোটিশ নেই।</div>`}
        </div>
      </div>
    `}
  `;
  bindChildSwitcher(container, session, "dashboard");
}

// 2. Profile
async function viewProfile(container, session, profile) {
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">অভিভাবক প্রোফাইল</h2>
    ${noticeBox("গুরুত্বপূর্ণ তথ্য পরিবর্তনের ক্ষেত্রে Admin Verification প্রয়োজন হবে। সরাসরি অননুমোদিত পরিবর্তন করা যায় না।", "info")}
    <form id="guardianProfileForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:16px;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;">
      <label>Guardian ID<input value="${esc(profile.id || session.uid)}" disabled style="width:100%;padding:8px;border:1px solid #d0ddd6;border-radius:6px;background:#f5f7f6;" /></label>
      <label>নাম (বাংলা)<input name="fullNameBn" value="${esc(profile.fullNameBn || "")}" style="width:100%;padding:8px;border:1px solid #cbd5cf;border-radius:6px;" /></label>
      <label>নাম (ইংরেজি)<input name="fullNameEn" value="${esc(profile.fullNameEn || "")}" style="width:100%;padding:8px;border:1px solid #cbd5cf;border-radius:6px;" /></label>
      <label>মোবাইল নম্বর<input name="phone" value="${esc(profile.phone || "")}" style="width:100%;padding:8px;border:1px solid #cbd5cf;border-radius:6px;" /></label>
      <label>ইমেইল<input name="email" value="${esc(profile.email || "")}" style="width:100%;padding:8px;border:1px solid #cbd5cf;border-radius:6px;" /></label>
      <label>পেশা<input name="occupation" value="${esc(profile.occupation || "")}" style="width:100%;padding:8px;border:1px solid #cbd5cf;border-radius:6px;" /></label>
      <label>সন্তানের সঙ্গে সম্পর্ক<input name="relationship" value="${esc(profile.relationship || "")}" style="width:100%;padding:8px;border:1px solid #cbd5cf;border-radius:6px;" /></label>
      <label>জরুরি যোগাযোগ<input name="emergencyContact" value="${esc(profile.emergencyContact || "")}" style="width:100%;padding:8px;border:1px solid #cbd5cf;border-radius:6px;" /></label>
      <label style="grid-column:1/-1;">ঠিকানা<input name="address" value="${esc(profile.address || "")}" style="width:100%;padding:8px;border:1px solid #cbd5cf;border-radius:6px;" /></label>
      <div style="grid-column:1/-1;display:flex;flex-wrap:wrap;gap:10px;">
        <button type="submit" style="padding:10px 18px;background:#0b6e4f;color:#fff;border:none;border-radius:8px;cursor:pointer;">প্রোফাইল আপডেট অনুরোধ পাঠান</button>
        <button type="button" id="btnGuardianPwdReset" style="padding:10px 18px;background:#c9972c;color:#fff;border:none;border-radius:8px;cursor:pointer;">পাসওয়ার্ড রিসেট ইমেইল পাঠান</button>
      </div>
    </form>
  `;
  container.querySelector("#guardianProfileForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await requestGuardianProfileUpdate(session, Object.fromEntries(fd.entries()));
      toast("প্রোফাইল পরিবর্তনের অনুরোধ Admin যাচাইয়ের জন্য পাঠানো হয়েছে।");
    } catch (err) {
      toast(err.message || "অনুরোধ ব্যর্থ হয়েছে", true);
    }
  });
  container.querySelector("#btnGuardianPwdReset").addEventListener("click", async () => {
    if (!session.email) return toast("আপনার অ্যাকাউন্টে ইমেইল যুক্ত নেই।", true);
    try {
      await sendPasswordReset(session.email);
      toast("পাসওয়ার্ড রিসেট লিংক আপনার ইমেইলে পাঠানো হয়েছে।");
    } catch (err) {
      toast(err.message || "ইমেইল পাঠানো যায়নি", true);
    }
  });
}

// 3. Multiple Children + Link Request
async function viewChildren(container, session, children, child, switcher) {
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">সন্তানদের তালিকা ও প্রোফাইল</h2>
    ${switcher}
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:12px;margin-bottom:18px;">
      ${children.map((c) => `
        <div style="background:#fff;border:1px solid ${c.id === child?.id ? "#0b6e4f" : "#e1ebe5"};border-radius:10px;padding:14px;">
          <div style="font-size:16px;font-weight:700;color:#0b6e4f;">${esc(c.name || c.nameBn || c.fullNameBn || c.nameEn || c.fullNameEn || c.id)}</div>
          <div style="font-size:12px;color:#556f63;margin:4px 0;">ID: ${esc(c.studentCode || c.id)} | রোল: ${esc(c.rollNo ?? c.roll ?? "-")}</div>
          <div style="font-size:13px;">শ্রেণি: ${esc(c.className || c.classId || "-")} • শাখা: ${esc(c.section || "-")}</div>
          <div style="font-size:13px;">বিভাগ: ${esc(c.department || "-")} • ধরন: ${c.isResidential ? "আবাসিক" : "অনাবাসিক"}</div>
          <div style="font-size:12px;color:#476357;margin-top:4px;">ভর্তি তারিখ: ${esc(c.admissionDate || "-")} | জন্মতারিখ: ${esc(c.dob || "-")}</div>
        </div>
      `).join("") || noChildBlock()}
    </div>
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:16px;">
      <h3 style="margin-top:0;color:#0b6e4f;">নতুন সন্তান যুক্ত করার আবেদন (Admin Verification)</h3>
      <form id="linkChildForm" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;">
        <input name="studentCode" required placeholder="শিক্ষার্থীর ID বা রোল নম্বর" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
        <input name="relationship" placeholder="সম্পর্ক (পিতা/মাতা/অভিভাবক)" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
        <input name="note" placeholder="অতিরিক্ত তথ্য (ঐচ্ছিক)" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
        <button type="submit" style="padding:9px 14px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">আবেদন পাঠান</button>
      </form>
    </div>
  `;
  bindChildSwitcher(container, session, "children");
  container.querySelector("#linkChildForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await requestStudentLinkVerification(session, Object.fromEntries(fd.entries()));
      e.target.reset();
      toast("নতুন সন্তান যুক্ত করার আবেদন Admin যাচাইয়ের জন্য পাঠানো হয়েছে।");
    } catch (err) {
      toast(err.message || "আবেদন পাঠানো যায়নি", true);
    }
  });
}

// 4. Attendance
async function viewAttendance(container, session, child, switcher) {
  if (!child) {
    container.innerHTML = `<h2 style="color:#0b6e4f;margin-top:0;">শিক্ষার্থীর উপস্থিতি</h2>${noChildBlock()}`;
    return;
  }
  const { records, summary } = await loadChildAttendance(session, child.id);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">উপস্থিতির বিবরণ</h2>
    ${switcher}
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-bottom:14px;">
      ${kpiCard("মোট দিন", summary.total)}
      ${kpiCard("উপস্থিত", summary.present)}
      ${kpiCard("অনুপস্থিত", summary.absent, "#b42318")}
      ${kpiCard("বিলম্বে", summary.late, "#c9972c")}
      ${kpiCard("ছুটি", summary.leave, "#476357")}
      ${kpiCard("উপস্থিতির হার", `${summary.rate}%`)}
    </div>
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:10px;text-align:left;">তারিখ</th><th style="padding:10px;text-align:left;">অবস্থা</th><th style="padding:10px;text-align:left;">মন্তব্য</th></tr></thead>
        <tbody>
          ${records.slice(0, 60).map((r) => `<tr style="border-top:1px solid #edf2ef;"><td style="padding:8px 10px;">${esc(r.date || "-")}</td><td style="padding:8px 10px;">${esc(r.attendanceStatus || r.status || "-")}</td><td style="padding:8px 10px;">${esc(r.remarks || "-")}</td></tr>`).join("") || `<tr><td colspan="3" style="padding:14px;text-align:center;">কোনো উপস্থিতির রেকর্ড পাওয়া যায়নি।</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  bindChildSwitcher(container, session, "attendance");
}

// 5. Daily Learning Report
async function viewLessons(container, session, child, switcher) {
  if (!child) {
    container.innerHTML = `<h2 style="color:#0b6e4f;margin-top:0;">দৈনিক পড়াশোনার রিপোর্ট</h2>${noChildBlock()}`;
    return;
  }
  const lessons = await loadChildLessons(session, child.id, child.classId);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">দৈনিক পড়াশোনার রিপোর্ট</h2>
    ${switcher}
    <div style="display:grid;gap:10px;">
      ${lessons.map((l) => `
        <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;">
          <div style="display:flex;justify-content:space-between;font-size:13px;color:#0b6e4f;font-weight:700;">
            <span>${esc(l.subjectName || l.subjectId || "বিষয়")}</span>
            <span>${esc(l.date || "-")}</span>
          </div>
          <div style="font-size:13px;margin-top:6px;"><strong>আজকের পাঠ:</strong> ${esc(l.topic || l.lesson || "-")}</div>
          <div style="font-size:13px;"><strong>হোমওয়ার্ক:</strong> ${esc(l.homework || "-")}</div>
          <div style="font-size:12px;color:#556f63;"><strong>শিক্ষকের মন্তব্য:</strong> ${esc(l.remarks || l.teacherComment || "-")}</div>
        </div>
      `).join("") || noticeBox("কোনো দৈনিক পড়াশোনার রিপোর্ট পাওয়া যায়নি।", "info")}
    </div>
  `;
  bindChildSwitcher(container, session, "lessons");
}

// 6. Homework
async function viewHomework(container, session, child, switcher) {
  if (!child) {
    container.innerHTML = `<h2 style="color:#0b6e4f;margin-top:0;">হোমওয়ার্ক ব্যবস্থাপনা</h2>${noChildBlock()}`;
    return;
  }
  const lessons = (await loadChildLessons(session, child.id, child.classId)).filter((l) => l.homework);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">হোমওয়ার্ক ও নির্দেশনা</h2>
    ${switcher}
    <div style="display:grid;gap:10px;">
      ${lessons.map((l) => `
        <div style="background:#fff;border:1px solid #e1ebe5;border-left:4px solid #c9972c;border-radius:10px;padding:12px;">
          <div style="font-weight:700;color:#0b6e4f;">${esc(l.subjectName || l.subjectId || "বিষয়")} • ${esc(l.date || "-")}</div>
          <div style="font-size:13px;margin-top:4px;">${esc(l.homework)}</div>
          <div style="font-size:12px;color:#556f63;margin-top:4px;">শেষ তারিখ: ${esc(l.dueDate || "-")} | অবস্থা: ${esc(l.homeworkStatus || "নির্ধারিত")}</div>
        </div>
      `).join("") || noticeBox("কোনো নির্ধারিত হোমওয়ার্ক পাওয়া যায়নি।", "info")}
    </div>
  `;
  bindChildSwitcher(container, session, "homework");
}

// 7. Quran, Hifz & Nazera
async function viewQuran(container, session, child, switcher) {
  if (!child) {
    container.innerHTML = `<h2 style="color:#0b6e4f;margin-top:0;">কুরআন, হিফজ ও নাজেরা অগ্রগতি</h2>${noChildBlock()}`;
    return;
  }
  const q = await loadChildQuranProgress(session, child.id);
  const renderBlock = (title, rows) => `
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;margin-bottom:14px;">
      <h3 style="margin-top:0;color:#0b6e4f;">${esc(title)} (${rows.length})</h3>
      ${rows.slice(0, 20).map((r) => `
        <div style="padding:8px 0;border-top:1px dashed #e1ebe5;font-size:13px;">
          <strong>${esc(r.date || "-")}</strong> • পারা: ${esc(r.para || r.sabakPara || "-")} • সূরা: ${esc(r.surah || "-")} • সবক: ${esc(r.sabak || "-")} • আমুখতা: ${esc(r.amukhta || "-")}
          <div style="color:#556f63;font-size:12px;">তাজবিদ/মূল্যায়ন: ${esc(r.tajweed || r.evaluation || r.remarks || "-")}</div>
        </div>
      `).join("") || `<div style="font-size:13px;color:#667;">কোনো রেকর্ড নেই।</div>`}
    </div>
  `;
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">কুরআন, হিফজ ও নাজেরা অগ্রগতি</h2>
    ${switcher}
    ${renderBlock("হিফজ অগ্রগতি (Hifz)", q.hifz)}
    ${renderBlock("নাজেরা অগ্রগতি (Nazera)", q.nazera)}
    ${renderBlock("নূরানী কায়েদা, তাজবিদ ও তিলাওয়াত", q.others)}
  `;
  bindChildSwitcher(container, session, "quran");
}

// 8. Published Results
async function viewResults(container, session, child, switcher) {
  if (!child) {
    container.innerHTML = `<h2 style="color:#0b6e4f;margin-top:0;">পরীক্ষার ফলাফল</h2>${noChildBlock()}`;
    return;
  }
  const results = await loadChildPublishedResults(session, child.id);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">প্রকাশিত পরীক্ষার ফলাফল</h2>
    ${switcher}
    ${noticeBox("এখানে শুধুমাত্র Admin অনুমোদিত ও প্রকাশিত (Published) ফলাফল প্রদর্শিত হয়।", "info")}
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:10px;text-align:left;">পরীক্ষা</th><th style="padding:10px;text-align:left;">মোট নম্বর</th><th style="padding:10px;text-align:left;">গ্রেড / GPA</th><th style="padding:10px;text-align:left;">অবস্থা</th><th style="padding:10px;text-align:left;">মেধাক্রম</th></tr></thead>
        <tbody>
          ${results.map((r) => `<tr style="border-top:1px solid #edf2ef;"><td style="padding:8px 10px;">${esc(r.examName || r.examId || "-")}</td><td style="padding:8px 10px;">${esc(r.totalMarks ?? "-")}</td><td style="padding:8px 10px;">${esc(r.grade || "-")} ${r.gpa ? `(${esc(r.gpa)})` : ""}</td><td style="padding:8px 10px;">${esc(r.passStatus || r.resultStatus || "প্রকাশিত")}</td><td style="padding:8px 10px;">${esc(r.meritPosition || "-")}</td></tr>`).join("") || `<tr><td colspan="5" style="padding:14px;text-align:center;">কোনো প্রকাশিত ফলাফল পাওয়া যায়নি।</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  bindChildSwitcher(container, session, "results");
}

// 9. Routine & Calendar
async function viewRoutine(container, session, child, switcher) {
  const data = await loadChildRoutineAndCalendar(session, child?.classId || "");
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">ক্লাস রুটিন ও একাডেমিক ক্যালেন্ডার</h2>
    ${switcher}
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;margin-bottom:14px;">
      <h3 style="margin-top:0;color:#0b6e4f;">সাপ্তাহিক রুটিন (${data.routines.length})</h3>
      ${data.routines.map((r) => `<div style="font-size:13px;padding:5px 0;border-top:1px dashed #e1ebe5;">${esc(r.day || "-")} • ${esc(r.startTime || "")}-${esc(r.endTime || "")} • ${esc(r.subjectName || r.subjectId || "-")} (${esc(r.teacherName || "")})</div>`).join("") || `<div style="font-size:13px;color:#667;">রুটিন পাওয়া যায়নি।</div>`}
    </div>
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;">
      <h3 style="margin-top:0;color:#0b6e4f;">পরীক্ষার সময়সূচি ও গুরুত্বপূর্ণ তারিখ</h3>
      ${data.exams.map((e) => `<div style="font-size:13px;padding:5px 0;border-top:1px dashed #e1ebe5;">• ${esc(e.name || e.title || "পরীক্ষা")} (${esc(e.startDate || "-")} থেকে ${esc(e.endDate || "-")})</div>`).join("") || `<div style="font-size:13px;color:#667;">পরীক্ষার সময়সূচি পাওয়া যায়নি।</div>`}
    </div>
  `;
  bindChildSwitcher(container, session, "routine");
}

// 10. Fees & Receipts
async function viewFees(container, session, child, switcher) {
  if (!child) {
    container.innerHTML = `<h2 style="color:#0b6e4f;margin-top:0;">শিক্ষার্থী ফি ও রসিদ</h2>${noChildBlock()}`;
    return;
  }
  const { invoices, payments, totals } = await loadChildFeesAndPayments(session, child.id);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">ফি বিবরণ ও পেমেন্ট ইতিহাস</h2>
    ${switcher}
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-bottom:14px;">
      ${kpiCard("মোট পাওনা", formatBdt(totals.payable))}
      ${kpiCard("মোট পরিশোধ", formatBdt(totals.paid))}
      ${kpiCard("বর্তমান বকেয়া", formatBdt(totals.due), "#c9972c")}
    </div>
    <h3 style="color:#0b6e4f;">ইনভয়েস তালিকা (${invoices.length})</h3>
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;margin-bottom:16px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:8px;">খাত</th><th style="padding:8px;">মোট</th><th style="padding:8px;">শেষ তারিখ</th><th style="padding:8px;">অবস্থা</th></tr></thead>
        <tbody>
          ${invoices.map((inv) => `<tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">${esc(inv.title || inv.feeTypeName || inv.category || "ফি")}</td><td style="padding:8px;">${esc(formatBdt(inv.totalAmount ?? inv.amount ?? 0))}</td><td style="padding:8px;">${esc(inv.dueDate || "-")}</td><td style="padding:8px;">${esc(inv.status || "-")}</td></tr>`).join("") || `<tr><td colspan="4" style="padding:12px;text-align:center;">কোনো ইনভয়েস পাওয়া যায়নি।</td></tr>`}
        </tbody>
      </table>
    </div>
    <h3 style="color:#0b6e4f;">পেমেন্ট ইতিহাস ও রসিদ (${payments.length})</h3>
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:8px;">রসিদ নং</th><th style="padding:8px;">পরিমাণ</th><th style="padding:8px;">মাধ্যম</th><th style="padding:8px;">অ্যাকশন</th></tr></thead>
        <tbody>
          ${payments.map((p, idx) => `<tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">${esc(p.receiptNo || p.id)}</td><td style="padding:8px;">${esc(formatBdt(p.amount || 0))}</td><td style="padding:8px;">${esc(p.paymentMethod || "-")}</td><td style="padding:8px;"><button data-pay-idx="${idx}" style="padding:5px 10px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">রসিদ প্রিন্ট</button></td></tr>`).join("") || `<tr><td colspan="4" style="padding:12px;text-align:center;">কোনো পেমেন্ট ইতিহাস পাওয়া যায়নি।</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  bindChildSwitcher(container, session, "fees");
  container.querySelectorAll("[data-pay-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = payments[Number(btn.dataset.payIdx)];
      printMoneyReceipt({ payment: p, studentName: child.name || child.nameBn || child.fullNameBn || child.nameEn || child.fullNameEn || child.id, classId: child.className || child.classId || "", remainingDue: totals.due, receiverName: "হিসাব বিভাগ" });
    });
  });
}

// 11. Online Payment Preparation (Honest Gateway Handling)
async function viewOnlinePayment(container, session, child, switcher) {
  if (!child) {
    container.innerHTML = `<h2 style="color:#0b6e4f;margin-top:0;">অনলাইন পেমেন্ট</h2>${noChildBlock()}`;
    return;
  }
  const { invoices, totals } = await loadChildFeesAndPayments(session, child.id);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">অনলাইন পেমেন্ট (প্রস্তুতি মোড)</h2>
    ${switcher}
    ${noticeBox(
      ONLINE_PAYMENT_GATEWAY_ENABLED
        ? "পেমেন্ট গেটওয়ে সক্রিয় আছে।"
        : "অনলাইন পেমেন্ট গেটওয়ে (SSLCommerz/bKash/Nagad Server-side Webhook) এখনো সংযুক্ত করা হয়নি। কোনো লেনদেনকে ভুয়াভাবে 'সফল' দেখানো হবে না।",
      "warn"
    )}
    <form id="onlinePayPrepForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:16px;display:grid;gap:10px;max-width:500px;">
      <div><strong>বর্তমান মোট বকেয়া:</strong> ${esc(formatBdt(totals.due))}</div>
      <select name="invoiceId" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
        ${invoices.map((i) => `<option value="${esc(i.id)}">${esc(i.title || i.category || "ইনভয়েস")} (${esc(formatBdt(i.totalAmount ?? i.amount ?? 0))})</option>`).join("") || `<option value="">কোনো বকেয়া ইনভয়েস নেই</option>`}
      </select>
      <input name="amount" type="number" step="0.01" min="1" required placeholder="পরিমাণ (টাকা)" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <select name="method" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
        <option value="bkash">bKash (প্রস্তুতি)</option>
        <option value="nagad">Nagad (প্রস্তুতি)</option>
        <option value="sslcommerz">Card / Bank (SSLCommerz প্রস্তুতি)</option>
      </select>
      <button type="submit" style="padding:10px;background:#0b6e4f;color:#fff;border:none;border-radius:8px;cursor:pointer;">পেমেন্ট স্ট্যাটাস যাচাই করুন</button>
    </form>
    <div id="onlinePayResult" style="margin-top:12px;"></div>
  `;
  bindChildSwitcher(container, session, "online_payment");
  container.querySelector("#onlinePayPrepForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const res = await prepareOnlinePaymentIntent(session, {
        studentId: child.id,
        invoiceId: fd.get("invoiceId"),
        amount: fd.get("amount"),
        method: fd.get("method"),
      });
      container.querySelector("#onlinePayResult").innerHTML = noticeBox(res.message, "warn");
    } catch (err) {
      toast(err.message || "ত্রুটি ঘটেছে", true);
    }
  });
}

// 12. Leave Application
async function viewLeave(container, session, child, switcher) {
  if (!child) {
    container.innerHTML = `<h2 style="color:#0b6e4f;margin-top:0;">ছুটির আবেদন</h2>${noChildBlock()}`;
    return;
  }
  const leaves = await loadChildLeaves(session, child.id);
  const flowLabel = child.isResidential ? "আবাসিক: অভিভাবক → মুশরেফ → অ্যাডমিন → গেটকিপার" : "অনাবাসিক: অভিভাবক → অ্যাডমিন";
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">ছুটির আবেদন ও ইতিহাস</h2>
    ${switcher}
    ${noticeBox(`অনুমোদন ধাপ: ${flowLabel}`, "info")}
    <form id="guardianLeaveForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:16px;display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;margin-bottom:16px;">
      <select name="leaveType" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
        <option value="personal">ব্যক্তিগত/পারিবারিক</option>
        <option value="medical">অসুস্থতা</option>
        <option value="emergency">জরুরি</option>
      </select>
      <input name="startDate" type="date" required style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="endDate" type="date" required style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="reason" required placeholder="ছুটির কারণ" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;grid-column:1/-1;" />
      <button type="submit" style="padding:10px 16px;background:#0b6e4f;color:#fff;border:none;border-radius:8px;cursor:pointer;">আবেদন জমা দিন</button>
    </form>
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:8px;">তারিখ</th><th style="padding:8px;">ধরন</th><th style="padding:8px;">কারণ</th><th style="padding:8px;">অবস্থা</th></tr></thead>
        <tbody>
          ${leaves.map((l) => `<tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">${esc(l.startDate)} → ${esc(l.endDate)}</td><td style="padding:8px;">${esc(l.leaveType)}</td><td style="padding:8px;">${esc(l.reason)}</td><td style="padding:8px;">${esc(l.status)}</td></tr>`).join("") || `<tr><td colspan="4" style="padding:12px;text-align:center;">কোনো ছুটির আবেদন নেই।</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  bindChildSwitcher(container, session, "leave");
  container.querySelector("#guardianLeaveForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await submitLeaveApplication(session, {
        studentId: child.id,
        studentName: child.name || child.nameBn || child.fullNameBn || child.nameEn || child.fullNameEn || "",
        isResidential: Boolean(child.isResidential),
        leaveType: fd.get("leaveType"),
        startDate: fd.get("startDate"),
        endDate: fd.get("endDate"),
        reason: fd.get("reason"),
      });
      toast("ছুটির আবেদন সফলভাবে জমা হয়েছে।");
      await viewLeave(container, session, child, switcher);
    } catch (err) {
      toast(err.message || "আবেদন জমা হয়নি", true);
    }
  });
}

// 13. Residential Info
async function viewResidential(container, session, child, switcher) {
  if (!child) {
    container.innerHTML = `<h2 style="color:#0b6e4f;margin-top:0;">আবাসিক তথ্য</h2>${noChildBlock()}`;
    return;
  }
  const info = await loadChildResidentialInfo(session, child.id);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">আবাসিক ও গেট মুভমেন্ট তথ্য</h2>
    ${switcher}
    ${!info.residential ? noticeBox("এই শিক্ষার্থীর জন্য সক্রিয় আবাসিক বরাদ্দ পাওয়া যায়নি।", "info") : `
      <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;margin-bottom:14px;">
        <div><strong>ভবন/হোস্টেল:</strong> ${esc(info.room?.building || info.residential.building || "-")}</div>
        <div><strong>রুম নং:</strong> ${esc(info.room?.roomNumber || info.residential.roomNumber || "-")} • <strong>সিট:</strong> ${esc(info.residential.seatNumber || "-")}</div>
      </div>
    `}
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;margin-bottom:14px;">
      <h3 style="margin-top:0;color:#0b6e4f;">সাম্প্রতিক গেট লগ (${info.gateLogs.length})</h3>
      ${info.gateLogs.map((g) => `<div style="font-size:13px;padding:4px 0;border-top:1px dashed #e1ebe5;">${esc(g.type || g.action || "-")} • ${esc(g.date || g.timestamp || "-")} • ${esc(g.note || "")}</div>`).join("") || `<div style="font-size:13px;color:#667;">কোনো গেট লগ নেই।</div>`}
    </div>
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;">
      <h3 style="margin-top:0;color:#0b6e4f;">সাম্প্রতিক খাবারের রেকর্ড (${info.meals.length})</h3>
      ${info.meals.slice(0, 7).map((m) => `<div style="font-size:13px;padding:4px 0;border-top:1px dashed #e1ebe5;">${esc(m.date || "-")} • ${esc(m.menu || m.mealType || "-")}</div>`).join("") || `<div style="font-size:13px;color:#667;">কোনো খাবারের রেকর্ড নেই।</div>`}
    </div>
  `;
  bindChildSwitcher(container, session, "residential");
}

// 14. Notices, Notifications & Complaints
async function viewCommunication(container, session, children) {
  const [comm, complaints] = await Promise.all([
    loadNoticesAndNotifications(session),
    loadGuardianComplaints(session),
  ]);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">নোটিশ, নোটিফিকেশন ও অভিযোগ</h2>
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;margin-bottom:14px;">
      <h3 style="margin-top:0;color:#0b6e4f;">ব্যক্তিগত নোটিফিকেশন (${comm.notifications.length})</h3>
      ${comm.notifications.slice(0, 15).map((n) => `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-top:1px dashed #e1ebe5;font-size:13px;">
          <span>${n.isRead ? "" : "🟢 "}<strong>${esc(n.title || "বার্তা")}</strong> — ${esc(n.message || "")}</span>
          ${n.isRead ? "" : `<button data-read-id="${esc(n.id)}" style="padding:3px 8px;background:#0b6e4f;color:#fff;border:none;border-radius:5px;cursor:pointer;font-size:11px;">পঠিত</button>`}
        </div>
      `).join("") || `<div style="font-size:13px;color:#667;">কোনো নোটিফিকেশন নেই।</div>`}
    </div>
    <form id="guardianComplaintForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:16px;display:grid;gap:10px;margin-bottom:14px;">
      <h3 style="margin:0;color:#0b6e4f;">অ্যাডমিন / শিক্ষকের নিকট অভিযোগ বা বার্তা</h3>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;">
        <select name="targetRole" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
          <option value="admin">প্রধান/অ্যাডমিন</option>
          <option value="teacher">শ্রেণি শিক্ষক</option>
        </select>
        <select name="category" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
          <option value="academic">পড়াশোনা</option>
          <option value="fee">ফি ও হিসাব</option>
          <option value="residential">আবাসিক</option>
          <option value="general">সাধারণ</option>
        </select>
        <select name="studentId" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
          <option value="">সাধারণ (সন্তান ঐচ্ছিক)</option>
          ${children.map((c) => `<option value="${esc(c.id)}">${esc(c.name || c.nameBn || c.fullNameBn || c.nameEn || c.fullNameEn || c.id)}</option>`).join("")}
        </select>
      </div>
      <input name="subject" required placeholder="বিষয়" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <textarea name="description" required rows="3" placeholder="বিস্তারিত বিবরণ লিখুন" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;"></textarea>
      <button type="submit" style="padding:10px 16px;background:#0b6e4f;color:#fff;border:none;border-radius:8px;cursor:pointer;justify-self:start;">জমা দিন</button>
    </form>
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;">
      <h3 style="margin-top:0;color:#0b6e4f;">পূর্ববর্তী অভিযোগ ও উত্তর (${complaints.length})</h3>
      ${complaints.map((c) => `<div style="padding:8px 0;border-top:1px dashed #e1ebe5;font-size:13px;"><strong>${esc(c.subject)}</strong> (${esc(c.status)})<br/>${esc(c.description)}${c.adminReply ? `<div style="color:#0b6e4f;margin-top:4px;"><strong>উত্তর:</strong> ${esc(c.adminReply)}</div>` : ""}</div>`).join("") || `<div style="font-size:13px;color:#667;">কোনো অভিযোগ নেই।</div>`}
    </div>
  `;
  container.querySelectorAll("[data-read-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await markNotificationRead(session, btn.dataset.readId);
      await viewCommunication(container, session, children);
    });
  });
  container.querySelector("#guardianComplaintForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await submitGuardianComplaint(session, Object.fromEntries(fd.entries()));
      toast("আপনার বার্তা/অভিযোগ সফলভাবে জমা হয়েছে।");
      await viewCommunication(container, session, children);
    } catch (err) {
      toast(err.message || "জমা দেওয়া যায়নি", true);
    }
  });
}

// 15. Printable Reports Hub
async function viewReports(container, session, child, switcher) {
  if (!child) {
    container.innerHTML = `<h2 style="color:#0b6e4f;margin-top:0;">রিপোর্ট ও ডাউনলোড</h2>${noChildBlock()}`;
    return;
  }
  const childLabel = `${child.name || child.nameBn || child.fullNameBn || child.nameEn || child.fullNameEn || child.id} (${child.className || child.classId || "-"})`;
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">রিপোর্ট ও PDF ডাউনলোড</h2>
    ${switcher}
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;">
      <button id="repProfile" style="padding:14px;background:#fff;border:1px solid #0b6e4f;color:#0b6e4f;border-radius:10px;cursor:pointer;font-weight:600;">📄 Student Profile প্রিন্ট</button>
      <button id="repAttendance" style="padding:14px;background:#fff;border:1px solid #0b6e4f;color:#0b6e4f;border-radius:10px;cursor:pointer;font-weight:600;">✅ Attendance Report প্রিন্ট</button>
      <button id="repQuran" style="padding:14px;background:#fff;border:1px solid #0b6e4f;color:#0b6e4f;border-radius:10px;cursor:pointer;font-weight:600;">📖 Hifz/Nazera Report প্রিন্ট</button>
      <button id="repResults" style="padding:14px;background:#fff;border:1px solid #0b6e4f;color:#0b6e4f;border-radius:10px;cursor:pointer;font-weight:600;">🏆 Examination Marksheet</button>
      <button id="repFees" style="padding:14px;background:#fff;border:1px solid #0b6e4f;color:#0b6e4f;border-radius:10px;cursor:pointer;font-weight:600;">💰 Fee Statement প্রিন্ট</button>
      <button id="repLeaves" style="padding:14px;background:#fff;border:1px solid #0b6e4f;color:#0b6e4f;border-radius:10px;cursor:pointer;font-weight:600;">🚪 Leave History প্রিন্ট</button>
    </div>
  `;
  bindChildSwitcher(container, session, "reports");

  container.querySelector("#repProfile").addEventListener("click", () => {
    printHtmlReport("শিক্ষার্থীর প্রোফাইল", childLabel, `
      <div class="meta">
        <div><strong>নাম:</strong> ${esc(child.name || child.nameBn || child.fullNameBn || child.nameEn || child.fullNameEn || "-")}</div>
        <div><strong>ID:</strong> ${esc(child.studentCode || child.id)}</div>
        <div><strong>শ্রেণি:</strong> ${esc(child.className || child.classId || "-")}</div>
        <div><strong>রোল:</strong> ${esc(child.roll || "-")}</div>
        <div><strong>ধরন:</strong> ${child.isResidential ? "আবাসিক" : "অনাবাসিক"}</div>
        <div><strong>ভর্তি তারিখ:</strong> ${esc(child.admissionDate || "-")}</div>
      </div>
    `);
  });

  container.querySelector("#repAttendance").addEventListener("click", async () => {
    const { records, summary } = await loadChildAttendance(session, child.id);
    printHtmlReport("উপস্থিতি রিপোর্ট", `${childLabel} | হার: ${summary.rate}%`, `
      <table><thead><tr><th>তারিখ</th><th>অবস্থা</th><th>মন্তব্য</th></tr></thead>
      <tbody>${records.map((r) => `<tr><td>${esc(r.date || "-")}</td><td>${esc(r.attendanceStatus || r.status || "-")}</td><td>${esc(r.remarks || "-")}</td></tr>`).join("")}</tbody></table>
    `);
  });

  container.querySelector("#repQuran").addEventListener("click", async () => {
    const q = await loadChildQuranProgress(session, child.id);
    printHtmlReport("কুরআন, হিফজ ও নাজেরা অগ্রগতি", childLabel, `
      <table><thead><tr><th>তারিখ</th><th>ট্র্যাক</th><th>পারা/সূরা</th><th>সবক/আমুখতা</th><th>মূল্যায়ন</th></tr></thead>
      <tbody>${q.all.map((r) => `<tr><td>${esc(r.date || "-")}</td><td>${esc(r.track || r.category || "-")}</td><td>${esc(r.para || r.surah || "-")}</td><td>${esc(r.sabak || r.amukhta || "-")}</td><td>${esc(r.remarks || r.evaluation || "-")}</td></tr>`).join("")}</tbody></table>
    `);
  });

  container.querySelector("#repResults").addEventListener("click", async () => {
    const res = await loadChildPublishedResults(session, child.id);
    printHtmlReport("প্রকাশিত ফলাফল / মার্কশিট", childLabel, `
      <table><thead><tr><th>পরীক্ষা</th><th>মোট নম্বর</th><th>গ্রেড/GPA</th><th>অবস্থা</th></tr></thead>
      <tbody>${res.map((r) => `<tr><td>${esc(r.examName || r.examId || "-")}</td><td>${esc(r.totalMarks ?? "-")}</td><td>${esc(r.grade || "-")} ${esc(r.gpa || "")}</td><td>${esc(r.passStatus || "প্রকাশিত")}</td></tr>`).join("")}</tbody></table>
    `);
  });

  container.querySelector("#repFees").addEventListener("click", async () => {
    const fees = await loadChildFeesAndPayments(session, child.id);
    printHtmlReport("ফি স্টেটমেন্ট", `${childLabel} | বকেয়া: ${formatBdt(fees.totals.due)}`, `
      <div class="meta"><div><strong>মোট পাওনা:</strong> ${esc(formatBdt(fees.totals.payable))}</div><div><strong>মোট পরিশোধ:</strong> ${esc(formatBdt(fees.totals.paid))}</div></div>
      <table><thead><tr><th>রসিদ/ইনভয়েস</th><th>পরিমাণ</th><th>মাধ্যম/অবস্থা</th></tr></thead>
      <tbody>${fees.payments.map((p) => `<tr><td>${esc(p.receiptNo || p.id)}</td><td>${esc(formatBdt(p.amount || 0))}</td><td>${esc(p.paymentMethod || "-")}</td></tr>`).join("")}</tbody></table>
    `);
  });

  container.querySelector("#repLeaves").addEventListener("click", async () => {
    const leaves = await loadChildLeaves(session, child.id);
    printHtmlReport("ছুটির আবেদনের ইতিহাস", childLabel, `
      <table><thead><tr><th>তারিখ</th><th>ধরন</th><th>কারণ</th><th>অবস্থা</th></tr></thead>
      <tbody>${leaves.map((l) => `<tr><td>${esc(l.startDate)} → ${esc(l.endDate)}</td><td>${esc(l.leaveType)}</td><td>${esc(l.reason)}</td><td>${esc(l.status)}</td></tr>`).join("")}</tbody></table>
    `);
  });
}
