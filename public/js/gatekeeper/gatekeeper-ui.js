/**
 * Gatekeeper Panel UI (Phase 09 — Complete Specification)
 * 14 Mobile-first, tap-friendly Bengali modules for complete campus gate security.
 */
import {
  INCIDENT_CATEGORIES,
  loadGatekeeperDashboard,
  searchStudentsForGate,
  listLeavesForGateVerification,
  recordStudentEntry,
  recordBulkStudentEntry,
  recordStudentExitWithHandover,
  recordStudentReturn,
  getGateMonitoringData,
  listVisitors,
  checkInVisitor,
  checkOutVisitor,
  listStaffGateLogs,
  recordStaffGateLog,
  listIncidents,
  reportIncident,
  listHandovers,
} from "./gatekeeper.service.js";
import { exportCsvUtf8 } from "../mushrif/mushrif.service.js";
import { printHtmlReport } from "../guardian/guardian.service.js";

function esc(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function notice(msg, tone = "info") {
  const c = {
    info: "background:#e8f5ee;border-left:4px solid #0b6e4f;color:#124532;",
    warn: "background:#fff7e6;border-left:4px solid #c9972c;color:#6e4e06;",
    danger: "background:#fdecec;border-left:4px solid #b42318;color:#7a271a;",
  };
  return `<div style="padding:11px 14px;border-radius:8px;margin-bottom:12px;font-size:13px;${c[tone] || c.info}">${esc(msg)}</div>`;
}

function toast(msg, err = false) {
  const d = document.createElement("div");
  d.textContent = msg;
  d.style.cssText = `position:fixed;bottom:18px;right:18px;z-index:9999;padding:10px 16px;border-radius:8px;color:#fff;font-size:14px;background:${err ? "#b42318" : "#0b6e4f"};box-shadow:0 6px 20px rgba(0,0,0,.2);`;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 3600);
}

function card(label, value, color = "#0b6e4f") {
  return `<div style="background:#fff;border:1px solid #e1ebe5;border-top:3px solid ${color};border-radius:10px;padding:12px;">
    <div style="font-size:12px;color:#556f63;">${esc(label)}</div>
    <div style="font-size:20px;font-weight:700;color:#143829;margin-top:4px;">${esc(value)}</div>
  </div>`;
}

export async function renderGatekeeperModule(container, key, session) {
  container.innerHTML = `<div style="padding:20px;color:#0b6e4f;">লোড হচ্ছে...</div>`;
  try {
    if (key === "dashboard") return await viewDashboard(container, session);
    if (key === "verify") return await viewVerify(container, session);
    if (key === "entry") return await viewEntry(container, session);
    if (key === "exit") return await viewExit(container, session);
    if (key === "leaves") return await viewLeaves(container, session);
    if (key === "handover") return await viewHandover(container, session);
    if (key === "return") return await viewReturn(container, session);
    if (key === "outside") return await viewOutside(container, session);
    if (key === "visitors") return await viewVisitors(container, session);
    if (key === "staff_gate") return await viewStaffGate(container, session);
    if (key === "incidents") return await viewIncidents(container, session);
    if (key === "registers") return await viewRegisters(container, session);
    if (key === "qr_prep") return await viewQrPrep(container, session);
    if (key === "reports") return await viewReports(container, session);
    return await viewDashboard(container, session);
  } catch (err) {
    container.innerHTML = notice(`ত্রুটি: ${err.message || err}`, "danger");
  }
}

// 1. Dashboard
async function viewDashboard(container, session) {
  const s = await loadGatekeeperDashboard(session);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">গেটকিপার নিরাপত্তা ড্যাশবোর্ড</h2>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:10px;margin-bottom:14px;">
      ${card("আজকের Student Entry", s.todayEntries)}
      ${card("আজকের Student Exit", s.todayExits)}
      ${card("বর্তমানে বাইরে", s.activeOutside, "#c9972c")}
      ${card("আজ ফেরার কথা", s.dueToday, "#476357")}
      ${card("Late Return সতর্কতা", s.lateReturns, "#b42318")}
      ${card("বৈধ অনুমোদিত ছুটি", s.approvedLeaves)}
      ${card("আজকের ভিজিটর / ভেতরে", `${s.todayVisitors} / ${s.activeVisitors}`)}
      ${card("শিক্ষক/কর্মচারী এন্ট্রি", s.staffToday)}
      ${card("খোলা জরুরি ঘটনা", s.openIncidents, "#b42318")}
    </div>
    ${s.lateReturns > 0 ? notice(`সতর্কতা: ${s.lateReturns} জন শিক্ষার্থী নির্ধারিত সময়ের মধ্যে ফেরেনি!`, "danger") : ""}
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;">
      <h3 style="margin-top:0;color:#0b6e4f;">সাম্প্রতিক Gate Activity</h3>
      ${s.recentLogs.map((l) => `<div style="font-size:13px;padding:5px 0;border-top:1px dashed #e1ebe5;"><strong>${esc(l.type).toUpperCase()}</strong> • ${esc(l.studentName || l.studentId)} • ${esc(l.date)} ${esc(l.time || "")} (${esc(l.status)})</div>`).join("") || `<div style="font-size:13px;color:#667;">কোনো সাম্প্রতিক লগ নেই।</div>`}
    </div>
  `;
}

// 2. Student & Guardian Verification
async function viewVerify(container, session) {
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">শিক্ষার্থী ও অভিভাবক পরিচয় যাচাই</h2>
    ${notice("পরিচয় যাচাই ছাড়া কোনো Exit বা Handover সম্পন্ন করা যাবে না।", "info")}
    <div style="display:flex;gap:8px;margin-bottom:12px;max-width:460px;">
      <input id="gkSearch" placeholder="Student ID, নাম, শ্রেণি, রোল বা ফোন..." style="flex:1;padding:9px;border:1px solid #cbd5cf;border-radius:8px;" />
      <button id="gkSearchBtn" style="padding:9px 16px;background:#0b6e4f;color:#fff;border:none;border-radius:8px;cursor:pointer;">খুঁজুন</button>
    </div>
    <div id="gkVerifyOut"></div>
  `;
  const run = async () => {
    const rows = await searchStudentsForGate(session, container.querySelector("#gkSearch").value);
    container.querySelector("#gkVerifyOut").innerHTML = rows.map((s) => `
      <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;margin-bottom:8px;font-size:13px;">
        <div style="font-weight:700;color:#0b6e4f;">${esc(s.nameBn || s.nameEn || s.id)} (${esc(s.studentCode || s.id)})</div>
        <div>শ্রেণি: ${esc(s.className || s.classId || "-")} • শাখা: ${esc(s.section || "-")} • রোল: ${esc(s.roll || "-")} • ধরন: ${s.isResidential ? `আবাসিক (রুম ${esc(s.roomNumber)})` : "অনাবাসিক"}</div>
        <div style="margin-top:4px;color:#476357;">যাচাইকৃত অভিভাবক: ${s.verifiedGuardian ? `${esc(s.verifiedGuardian.fullNameBn || s.verifiedGuardian.fullNameEn)} (${esc(s.verifiedGuardian.phone || "-")})` : esc(s.guardianPhone || "লিংক নেই")}</div>
      </div>
    `).join("") || notice("কোনো শিক্ষার্থী পাওয়া যায়নি।", "warn");
  };
  await run();
  container.querySelector("#gkSearchBtn").addEventListener("click", run);
}

// 3. Student Entry Management
async function viewEntry(container, session) {
  const [students, mon] = await Promise.all([
    searchStudentsForGate(session, ""),
    getGateMonitoringData(session),
  ]);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">শিক্ষার্থী প্রবেশ (Entry) ব্যবস্থাপনা</h2>
    ${notice("একই সময়ের মধ্যে (১০ মিনিট উইন্ডো) Duplicate Entry স্বয়ংক্রিয়ভাবে প্রতিরোধ করা হয়।", "info")}
    <form id="gkEntryForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;margin-bottom:14px;">
      <select name="studentId" required style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
        <option value="">শিক্ষার্থী নির্বাচন</option>
        ${students.map((s) => `<option value="${esc(s.id)}">${esc(s.nameBn || s.nameEn || s.id)} (${esc(s.className || s.classId || "-")})</option>`).join("")}
      </select>
      <select name="entryType" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
        <option value="regular">নিয়মিত প্রবেশ</option>
        <option value="late">বিলম্বে প্রবেশ (Late Entry)</option>
        <option value="return_from_leave">ছুটি থেকে প্রবেশ</option>
      </select>
      <input name="remarks" placeholder="মন্তব্য" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <button type="submit" style="padding:9px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">Entry রেকর্ড</button>
      <button type="button" id="gkBulkEntryBtn" style="padding:9px;background:#c9972c;color:#fff;border:none;border-radius:6px;cursor:pointer;">সকল শিক্ষার্থীর Bulk Entry</button>
    </form>
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:8px;">তারিখ</th><th style="padding:8px;">সময়</th><th style="padding:8px;">শিক্ষার্থী</th><th style="padding:8px;">ধরন</th></tr></thead>
        <tbody>
          ${mon.entryLogs.slice(0, 40).map((e) => `<tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">${esc(e.date)}</td><td style="padding:8px;">${esc(e.time || "-")}</td><td style="padding:8px;">${esc(e.studentName || e.studentId)}</td><td style="padding:8px;">${esc(e.entryType)}</td></tr>`).join("") || `<tr><td colspan="4" style="padding:12px;text-align:center;">কোনো Entry রেকর্ড নেই।</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  container.querySelector("#gkEntryForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const stu = students.find((s) => s.id === fd.get("studentId"));
    try {
      await recordStudentEntry(session, {
        studentId: fd.get("studentId"),
        studentName: stu?.nameBn || stu?.nameEn || "",
        className: stu?.className || stu?.classId || "",
        entryType: fd.get("entryType"),
        remarks: fd.get("remarks"),
      });
      toast("Entry সফলভাবে রেকর্ড হয়েছে।");
      await viewEntry(container, session);
    } catch (err) { toast(err.message, true); }
  });
  container.querySelector("#gkBulkEntryBtn").addEventListener("click", async () => {
    if (!students.length) return toast("কোনো শিক্ষার্থী পাওয়া যায়নি।", true);
    const res = await recordBulkStudentEntry(session, students, "regular");
    toast(`Bulk Entry সম্পন্ন: ${res.ok}টি সফল, ${res.skipped}টি ডুপ্লিকেট/বাদ।`);
    await viewEntry(container, session);
  });
}

// 4. Student Exit + Guardian Verification + Handover
async function viewExit(container, session) {
  const leaves = (await listLeavesForGateVerification(session)).filter((l) => l.eligibility.allowed);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">শিক্ষার্থী Exit ও অভিভাবক হস্তান্তর</h2>
    ${notice("কেবল বৈধ Approved Leave, অভিভাবকের পরিচয় যাচাই ও Handover রেকর্ডের মাধ্যমে Exit নিশ্চিত করা হবে।", "warn")}
    <form id="gkExitForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;">
      <select name="leaveId" required style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;grid-column:1/-1;">
        <option value="">বৈধ Approved Leave নির্বাচন করুন (${leaves.length}টি)</option>
        ${leaves.map((l) => `<option value="${esc(l.id)}">${esc(l.studentName || l.studentId)} • ${esc(l.startDate)} → ${esc(l.endDate)} (${esc(l.destination || l.reason)})</option>`).join("")}
      </select>
      <input name="guardianName" required placeholder="গ্রহণকারী অভিভাবক/অনুমোদিত ব্যক্তির নাম" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="relationship" required placeholder="সম্পর্ক (পিতা/মাতা/মামা/অনুমোদিত)" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <select name="verificationMethod" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
        <option value="mobile_confirmation">Registered Mobile Confirmation</option>
        <option value="nid_check">পরিচয়পত্র যাচাই (ID Check)</option>
        <option value="admin_confirmation">Admin Confirmation</option>
        <option value="authorized_person">অনুমোদিত বিকল্প ব্যক্তি</option>
      </select>
      <input name="authorizationRef" placeholder="Authorization Ref (বিকল্প ব্যক্তির ক্ষেত্রে)" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="remarks" placeholder="মন্তব্য" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;grid-column:1/-1;" />
      <button type="submit" style="padding:11px 18px;background:#0b6e4f;color:#fff;border:none;border-radius:8px;cursor:pointer;justify-self:start;">Exit ও Handover নিশ্চিত করুন</button>
    </form>
  `;
  container.querySelector("#gkExitForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await recordStudentExitWithHandover(session, Object.fromEntries(new FormData(e.target).entries()));
      toast("Exit এবং Handover রেকর্ড সফলভাবে সম্পন্ন হয়েছে।");
      await viewExit(container, session);
    } catch (err) { toast(err.message, true); }
  });
}

// 5. Leave Verification List
async function viewLeaves(container, session) {
  const leaves = await listLeavesForGateVerification(session);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">ছুটি যাচাইকরণ (Leave Verification)</h2>
    ${notice("Pending, Rejected বা মেয়াদোত্তীর্ণ (Expired) ছুটির বিপরীতে Exit অনুমোদন করা হয় না।", "info")}
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:8px;">শিক্ষার্থী</th><th style="padding:8px;">তারিখ</th><th style="padding:8px;">অবস্থা</th><th style="padding:8px;">Exit যোগ্যতা</th></tr></thead>
        <tbody>
          ${leaves.map((l) => `<tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">${esc(l.studentName || l.studentId)}</td><td style="padding:8px;">${esc(l.startDate)} → ${esc(l.endDate)}</td><td style="padding:8px;">${esc(l.status)}</td><td style="padding:8px;color:${l.eligibility.allowed ? "#0b6e4f" : "#b42318"};">${esc(l.eligibility.reason)}</td></tr>`).join("") || `<tr><td colspan="4" style="padding:12px;text-align:center;">কোনো ছুটির তথ্য নেই।</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
}

// 6. Handover History
async function viewHandover(container, session) {
  const rows = await listHandovers(session);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">শিক্ষার্থী হস্তান্তর (Handover) রেকর্ড (${rows.length})</h2>
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:8px;">তারিখ/সময়</th><th style="padding:8px;">শিক্ষার্থী</th><th style="padding:8px;">গ্রহণকারী</th><th style="padding:8px;">যাচাই মাধ্যম</th></tr></thead>
        <tbody>
          ${rows.map((h) => `<tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">${esc(h.handoverDate)} ${esc(h.handoverTime || "")}</td><td style="padding:8px;">${esc(h.studentName || h.studentId)}</td><td style="padding:8px;">${esc(h.handoverPerson)} (${esc(h.relationship)})</td><td style="padding:8px;">${esc(h.verificationMethod)}</td></tr>`).join("") || `<tr><td colspan="4" style="padding:12px;text-align:center;">কোনো হস্তান্তর রেকর্ড নেই।</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
}

// 7. Return Management
async function viewReturn(container, session) {
  const mon = await getGateMonitoringData(session);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">শিক্ষার্থী প্রত্যাবর্তন (Return) রেকর্ড</h2>
    ${notice("একটি Exit রেকর্ডের বিপরীতে কেবল একটিই Return রেকর্ড সম্পন্ন করা যাবে।", "info")}
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:8px;">শিক্ষার্থী</th><th style="padding:8px;">Exit সময়</th><th style="padding:8px;">ফেরার শেষ সময়</th><th style="padding:8px;">অ্যাকশন</th></tr></thead>
        <tbody>
          ${mon.activeOutside.map((g) => `<tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">${esc(g.studentName || g.studentId)}</td><td style="padding:8px;">${esc(g.date)} ${esc(g.time || "")}</td><td style="padding:8px;">${esc(String(g.expectedReturnTime || "-").slice(0, 16).replace("T", " "))}</td><td style="padding:8px;"><button data-ret-id="${esc(g.id)}" style="padding:6px 12px;background:#c9972c;color:#fff;border:none;border-radius:6px;cursor:pointer;">Return নিশ্চিত করুন</button></td></tr>`).join("") || `<tr><td colspan="4" style="padding:12px;text-align:center;">বর্তমানে কোনো শিক্ষার্থী বাইরে নেই।</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  container.querySelectorAll("[data-ret-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        const res = await recordStudentReturn(session, { gateLogId: btn.dataset.retId, remarks: "গেটে প্রত্যাবর্তন যাচাইকৃত" });
        toast(res.isLate ? "Return সম্পন্ন (দেরিতে ফেরা সতর্কতা প্রেরিত)।" : "Return সফলভাবে সম্পন্ন হয়েছে।");
        await viewReturn(container, session);
      } catch (err) { toast(err.message, true); }
    });
  });
}

// 8. Outside Student Monitoring (4 buckets)
async function viewOutside(container, session) {
  const m = await getGateMonitoringData(session);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">বাইরে থাকা শিক্ষার্থী মনিটরিং</h2>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-bottom:14px;">
      ${card("বর্তমানে বাইরে", m.activeOutside.length, "#c9972c")}
      ${card("আজ ফিরে আসার কথা", m.dueToday.length, "#0b6e4f")}
      ${card("সময় অতিক্রম (Late)", m.lateReturns.length, "#b42318")}
      ${card("ইতিমধ্যে ফিরে এসেছে", m.returnedList.length, "#476357")}
    </div>
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;">
      ${m.activeOutside.map((g) => `<div style="font-size:13px;padding:6px 0;border-top:1px dashed #e1ebe5;"><strong>${esc(g.studentName || g.studentId)}</strong> • Exit: ${esc(g.date)} ${esc(g.time || "")} • ফেরার সময়: ${esc(String(g.expectedReturnTime || "-").slice(0, 16).replace("T", " "))} • অভিভাবক: ${esc(g.guardianName || "-")}</div>`).join("") || `<div style="font-size:13px;color:#667;">বর্তমানে কেউ বাইরে নেই।</div>`}
    </div>
  `;
}

// 9. Visitor Management (with Visitor Pass Number)
async function viewVisitors(container, session) {
  const visitors = await listVisitors(session);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">ভিজিটর ব্যবস্থাপনা ও পাস</h2>
    <form id="gkVisForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;margin-bottom:14px;">
      <input name="name" required placeholder="ভিজিটরের নাম" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="phone" placeholder="মোবাইল" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="idNumber" placeholder="NID/আইডি (মাস্ক হবে)" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="purpose" required placeholder="উদ্দেশ্য" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="meetPerson" placeholder="যার সাথে দেখা" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="department" placeholder="বিভাগ" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <button type="submit" style="padding:9px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">Check-In ও পাস তৈরি</button>
    </form>
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:8px;">পাস নং</th><th style="padding:8px;">নাম</th><th style="padding:8px;">উদ্দেশ্য</th><th style="padding:8px;">অবস্থা</th><th style="padding:8px;">অ্যাকশন</th></tr></thead>
        <tbody>
          ${visitors.slice(0, 40).map((v) => `<tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">${esc(v.passNumber || "-")}</td><td style="padding:8px;">${esc(v.name)}</td><td style="padding:8px;">${esc(v.purpose)}</td><td style="padding:8px;">${v.status === "inside" ? "ভেতরে" : "প্রস্থান করেছেন"}</td><td style="padding:8px;">${v.status === "inside" ? `<button data-v-out="${esc(v.id)}" style="padding:4px 10px;background:#c9972c;color:#fff;border:none;border-radius:5px;cursor:pointer;">Check-Out</button>` : "-"}</td></tr>`).join("") || `<tr><td colspan="5" style="padding:12px;text-align:center;">কোনো ভিজিটর নেই।</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  container.querySelector("#gkVisForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const res = await checkInVisitor(session, Object.fromEntries(new FormData(e.target).entries()));
      toast(`ভিজিটর Check-In সম্পন্ন। পাস নম্বর: ${res.passNumber}`);
      await viewVisitors(container, session);
    } catch (err) { toast(err.message, true); }
  });
  container.querySelectorAll("[data-v-out]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await checkOutVisitor(session, btn.dataset.vOut);
        toast("ভিজিটর Check-Out সম্পন্ন।");
        await viewVisitors(container, session);
      } catch (err) { toast(err.message, true); }
    });
  });
}

// 10. Teacher & Employee Entry/Exit
async function viewStaffGate(container, session) {
  const logs = await listStaffGateLogs(session);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">শিক্ষক ও কর্মচারী Entry/Exit</h2>
    ${notice("এই গেট রেকর্ড আনুষ্ঠানিক Attendance-এর বিকল্প নয়; এটি কেবল নিরাপত্তা প্রবেশ/বহির্গমন লগ।", "info")}
    <form id="gkStaffForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;margin-bottom:14px;">
      <select name="staffRole" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
        <option value="teacher">শিক্ষক</option>
        <option value="employee">কর্মচারী</option>
      </select>
      <input name="employeeCode" placeholder="Employee ID" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="personName" required placeholder="নাম" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <select name="actionType" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
        <option value="entry">প্রবেশ (Entry)</option>
        <option value="exit">প্রস্থান (Exit)</option>
      </select>
      <button type="submit" style="padding:9px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">রেকর্ড করুন</button>
    </form>
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:8px;">তারিখ/সময়</th><th style="padding:8px;">নাম</th><th style="padding:8px;">পদবি/ধরন</th><th style="padding:8px;">অ্যাকশন</th></tr></thead>
        <tbody>
          ${logs.slice(0, 40).map((s) => `<tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">${esc(s.date)} ${esc(s.time || "")}</td><td style="padding:8px;">${esc(s.personName)}</td><td style="padding:8px;">${esc(s.staffRole)}</td><td style="padding:8px;">${esc(s.actionType)}</td></tr>`).join("") || `<tr><td colspan="4" style="padding:12px;text-align:center;">কোনো রেকর্ড নেই।</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  container.querySelector("#gkStaffForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await recordStaffGateLog(session, Object.fromEntries(new FormData(e.target).entries()));
      toast("স্টাফ গেট লগ সংরক্ষিত হয়েছে।");
      await viewStaffGate(container, session);
    } catch (err) { toast(err.message, true); }
  });
}

// 11. Emergency Incident Management (7 categories)
async function viewIncidents(container, session) {
  const rows = await listIncidents(session);
  container.innerHTML = `
    <h2 style="color:#b42318;margin-top:0;">🚨 জরুরি ঘটনা (Emergency Incident) ব্যবস্থাপনা</h2>
    ${notice("জরুরি ঘটনা সাবমিট করলে Admin ও Mushref-এর নিকট তাৎক্ষণিক সতর্কতা ও Audit Log তৈরি হবে।", "danger")}
    <form id="gkIncForm" style="background:#fff;border:1px solid #f0c2be;border-radius:10px;padding:14px;display:grid;gap:8px;margin-bottom:14px;">
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px;">
        <select name="incidentType" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
          ${INCIDENT_CATEGORIES.map((c) => `<option value="${esc(c.id)}">${esc(c.label)}</option>`).join("")}
        </select>
        <input name="location" placeholder="ঘটনাস্থল" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
        <input name="involvedPerson" placeholder="সংশ্লিষ্ট ব্যক্তি/শিক্ষার্থী" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      </div>
      <textarea name="description" required rows="3" placeholder="ঘটনার বিস্তারিত বিবরণ" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;"></textarea>
      <input name="immediateAction" placeholder="তাৎক্ষণিক গৃহীত পদক্ষেপ" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <button type="submit" style="padding:10px 16px;background:#b42318;color:#fff;border:none;border-radius:8px;cursor:pointer;justify-self:start;">রিপোর্ট ও সতর্কতা পাঠান</button>
    </form>
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;">
      ${rows.map((r) => `<div style="padding:7px 0;border-top:1px dashed #e1ebe5;font-size:13px;"><strong>${esc(r.incidentId)}</strong> • ${esc(r.incidentType)} (${esc(r.status)})<br/>${esc(r.description)}</div>`).join("") || `<div style="font-size:13px;color:#667;">কোনো জরুরি ঘটনা নেই।</div>`}
    </div>
  `;
  container.querySelector("#gkIncForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const res = await reportIncident(session, Object.fromEntries(new FormData(e.target).entries()));
      toast(`ঘটনা রিপোর্ট (${res.incidentId}) সংরক্ষিত ও সতর্কতা প্রেরিত।`);
      await viewIncidents(container, session);
    } catch (err) { toast(err.message, true); }
  });
}

// 12. Gate Registers
async function viewRegisters(container, session) {
  const [m, vis, staff, inc] = await Promise.all([
    getGateMonitoringData(session),
    listVisitors(session),
    listStaffGateLogs(session),
    listIncidents(session),
  ]);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">সকল গেট রেজিস্টার</h2>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;">
      ${card("Student Entry", m.entryLogs.length)}
      ${card("Student Exit", m.exitLogs.length)}
      ${card("Student Return", m.returnLogs.length)}
      ${card("Visitor Register", vis.length)}
      ${card("Teacher Entry/Exit", staff.filter((s) => s.staffRole === "teacher").length)}
      ${card("Employee Entry/Exit", staff.filter((s) => s.staffRole === "employee").length)}
      ${card("Emergency Register", inc.length, "#b42318")}
    </div>
  `;
}

// 13. QR Code Preparation (Identity Lookup ONLY — Never grants Exit Permission)
async function viewQrPrep(container, session) {
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">QR Code প্রস্তুতি (পরিচয় যাচাই)</h2>
    ${notice("গুরুত্বপূর্ণ: QR Code কেবল শিক্ষার্থীর পরিচয় শনাক্ত করে। QR স্ক্যান করলেই Exit Permission তৈরি হয় না—Firebase অনুমোদিত ছুটি ও অভিভাবক যাচাই বাধ্যতামূলক।", "warn")}
    <form id="gkQrLookup" style="display:flex;gap:8px;max-width:440px;margin-bottom:12px;">
      <input name="qrCode" required placeholder="QR কোড / Student ID লিখুন বা স্ক্যান করুন" style="flex:1;padding:9px;border:1px solid #cbd5cf;border-radius:8px;" />
      <button type="submit" style="padding:9px 16px;background:#0b6e4f;color:#fff;border:none;border-radius:8px;cursor:pointer;">শনাক্ত করুন</button>
    </form>
    <div id="gkQrResult"></div>
  `;
  container.querySelector("#gkQrLookup").addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = new FormData(e.target).get("qrCode");
    const [students, leaves] = await Promise.all([
      searchStudentsForGate(session, code),
      listLeavesForGateVerification(session),
    ]);
    const stu = students[0];
    if (!stu) {
      container.querySelector("#gkQrResult").innerHTML = notice("কোনো শিক্ষার্থী শনাক্ত হয়নি।", "danger");
      return;
    }
    const validLeave = leaves.find((l) => l.studentId === stu.id && l.eligibility.allowed);
    container.querySelector("#gkQrResult").innerHTML = `
      <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;font-size:13px;">
        <div style="font-weight:700;color:#0b6e4f;font-size:15px;">${esc(stu.nameBn || stu.nameEn || stu.id)} (${esc(stu.studentCode || stu.id)})</div>
        <div>শ্রেণি: ${esc(stu.className || stu.classId || "-")} • ধরন: ${stu.isResidential ? `আবাসিক (রুম ${esc(stu.roomNumber)})` : "অনাবাসিক"}</div>
        <div style="margin-top:8px;color:${validLeave ? "#0b6e4f" : "#b42318"};font-weight:600;">
          ${validLeave ? `✅ বৈধ Approved Leave পাওয়া গেছে (${validLeave.startDate} → ${validLeave.endDate})। Exit মডিউল থেকে হস্তান্তর সম্পন্ন করুন।` : "❌ কোনো বৈধ Approved Leave নেই — Exit অনুমোদিত নয়।"}
        </div>
      </div>
    `;
  });
}

// 14. Reports & Exports
async function viewReports(container, session) {
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">গেট ও নিরাপত্তা রিপোর্ট (CSV / Print)</h2>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;">
      <button id="rEntryCsv" style="padding:12px;background:#fff;border:1px solid #0b6e4f;color:#0b6e4f;border-radius:8px;cursor:pointer;">📥 Entry/Exit/Return CSV</button>
      <button id="rVisCsv" style="padding:12px;background:#fff;border:1px solid #0b6e4f;color:#0b6e4f;border-radius:8px;cursor:pointer;">📥 Visitor Register CSV</button>
      <button id="rStaffCsv" style="padding:12px;background:#fff;border:1px solid #0b6e4f;color:#0b6e4f;border-radius:8px;cursor:pointer;">📥 Staff Gate Log CSV</button>
      <button id="rIncPrint" style="padding:12px;background:#fff;border:1px solid #b42318;color:#b42318;border-radius:8px;cursor:pointer;">🖨️ Emergency Report প্রিন্ট</button>
    </div>
  `;
  container.querySelector("#rEntryCsv").addEventListener("click", async () => {
    const m = await getGateMonitoringData(session);
    exportCsvUtf8("gate_register.csv", ["Date", "Time", "Type", "Student", "Status", "Late"], m.logs.map((g) => [g.date, g.time || "", g.type, g.studentName || g.studentId, g.status, g.isLateReturn ? "Yes" : "No"]));
  });
  container.querySelector("#rVisCsv").addEventListener("click", async () => {
    const v = await listVisitors(session);
    exportCsvUtf8("visitor_register.csv", ["PassNo", "Date", "Name", "Purpose", "Status"], v.map((r) => [r.passNumber || "", r.date, r.name, r.purpose, r.status]));
  });
  container.querySelector("#rStaffCsv").addEventListener("click", async () => {
    const st = await listStaffGateLogs(session);
    exportCsvUtf8("staff_gate_register.csv", ["Date", "Time", "Role", "Name", "Action"], st.map((r) => [r.date, r.time || "", r.staffRole, r.personName, r.actionType]));
  });
  container.querySelector("#rIncPrint").addEventListener("click", async () => {
    const inc = await listIncidents(session);
    printHtmlReport("জরুরি নিরাপত্তা ঘটনা রিপোর্ট", "গেট সিকিউরিটি বিভাগ", `<table><thead><tr><th>Incident ID</th><th>ধরন</th><th>বিবরণ</th><th>অবস্থা</th></tr></thead><tbody>${inc.map((i) => `<tr><td>${esc(i.incidentId)}</td><td>${esc(i.incidentType)}</td><td>${esc(i.description)}</td><td>${esc(i.status)}</td></tr>`).join("")}</tbody></table>`);
  });
}
