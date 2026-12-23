/**
 * Mushrif Panel UI (Phase 08)
 * 14 Mobile-first Bengali modules for complete residential & hostel operations.
 */
import {
  loadMushrifDashboard,
  listResidentialStudents,
  listHostelsAndRooms,
  createHostel,
  createRoom,
  allocateSeat,
  releaseSeat,
  recordResidentialAttendance,
  listResidentialAttendance,
  recordMealAttendance,
  saveMealMenu,
  listMealsAndMenus,
  recordFoodPurchase,
  listFoodPurchases,
  recordHealthEvent,
  listHealthRecords,
  listLeavesForMushref,
  reviewLeaveForwardToAdmin,
  requestOutsidePermission,
  listGateMonitoring,
  recordDisciplineNote,
  listDisciplineRecords,
  exportCsvUtf8,
  formatBdt,
} from "./mushrif.service.js";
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
  setTimeout(() => d.remove(), 3500);
}

function card(label, value, color = "#0b6e4f") {
  return `<div style="background:#fff;border:1px solid #e1ebe5;border-top:3px solid ${color};border-radius:10px;padding:12px;">
    <div style="font-size:12px;color:#556f63;">${esc(label)}</div>
    <div style="font-size:20px;font-weight:700;color:#143829;margin-top:4px;">${esc(value)}</div>
  </div>`;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

export async function renderMushrifModule(container, key, session) {
  container.innerHTML = `<div style="padding:20px;color:#0b6e4f;">লোড হচ্ছে...</div>`;
  try {
    if (key === "dashboard") return await viewDashboard(container, session);
    if (key === "students") return await viewStudents(container, session);
    if (key === "hostels") return await viewHostels(container, session);
    if (key === "seats") return await viewSeats(container, session);
    if (key === "attendance") return await viewAttendance(container, session);
    if (key === "meals") return await viewMeals(container, session);
    if (key === "food_purchases") return await viewFoodPurchases(container, session);
    if (key === "routine") return await viewRoutine(container);
    if (key === "health") return await viewHealth(container, session);
    if (key === "leave") return await viewLeave(container, session);
    if (key === "outside") return await viewOutside(container, session);
    if (key === "exit_return") return await viewExitReturn(container, session);
    if (key === "discipline") return await viewDiscipline(container, session);
    if (key === "reports") return await viewReports(container, session);
    return await viewDashboard(container, session);
  } catch (err) {
    container.innerHTML = notice(`ত্রুটি: ${err.message || err}`, "danger");
  }
}

async function viewDashboard(container, session) {
  const s = await loadMushrifDashboard(session);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">মুশরেফ ড্যাশবোর্ড</h2>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-bottom:16px;">
      ${card("মোট আবাসিক শিক্ষার্থী", s.totalStudents)}
      ${card("মোট রুম / পূর্ণ রুম", `${s.totalRooms} / ${s.fullRooms}`)}
      ${card("খালি সিট / মোট সিট", `${s.availableSeats} / ${s.totalSeats}`, "#c9972c")}
      ${card("আজকের খাবার গ্রহণ", s.todayMeals)}
      ${card("সকাল / দুপুর / রাত হাজিরা", `${s.morningCount} / ${s.afternoonCount} / ${s.nightCount}`)}
      ${card("অনুপস্থিত (আজ)", s.absentToday, "#b42318")}
      ${card("অসুস্থ শিক্ষার্থী", s.sickActive, "#c9972c")}
      ${card("Pending Leave", s.pendingLeaves, "#c9972c")}
      ${card("বর্তমানে বাইরে", s.outsideCount, "#476357")}
      ${card("দেরিতে ফেরা সতর্কতা", s.lateCount, "#b42318")}
    </div>
    ${s.lateCount > 0 ? notice(`সতর্কতা: ${s.lateCount} জন শিক্ষার্থী নির্ধারিত সময়ের মধ্যে ফেরেনি! Exit & Return মনিটরিং দেখুন।`, "danger") : notice("সব আবাসিক সূচক Firestore থেকে সরাসরি লোড হয়েছে।", "info")}
  `;
}

async function viewStudents(container, session) {
  const students = await listResidentialStudents(session);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">আবাসিক শিক্ষার্থী তালিকা (${students.length})</h2>
    ${notice("শিক্ষার্থীর মূল পরিচয় ও ভর্তি তথ্য কেবল Admin Panel থেকে নিয়ন্ত্রিত হয়।", "info")}
    <input id="resStuSearch" placeholder="নাম, ID বা রুম নম্বর দিয়ে খুঁজুন..." style="width:100%;max-width:340px;padding:8px 10px;border:1px solid #cbd5cf;border-radius:8px;margin-bottom:12px;" />
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:9px;text-align:left;">ID</th><th style="padding:9px;text-align:left;">নাম</th><th style="padding:9px;text-align:left;">শ্রেণি/রোল</th><th style="padding:9px;text-align:left;">ভবন / রুম / সিট</th><th style="padding:9px;text-align:left;">অভিভাবক</th></tr></thead>
        <tbody id="resStuBody"></tbody>
      </table>
    </div>
  `;
  const draw = (q = "") => {
    const f = students.filter((s) => `${s.nameBn || ""} ${s.nameEn || ""} ${s.studentCode || s.id} ${s.roomNumber}`.toLowerCase().includes(q.toLowerCase()));
    container.querySelector("#resStuBody").innerHTML = f.map((s) => `
      <tr style="border-top:1px solid #edf2ef;">
        <td style="padding:8px 9px;">${esc(s.studentCode || s.id)}</td>
        <td style="padding:8px 9px;">${esc(s.nameBn || s.nameEn || "-")}</td>
        <td style="padding:8px 9px;">${esc(s.className || s.classId || "-")} / ${esc(s.roll || "-")}</td>
        <td style="padding:8px 9px;">${esc(s.building)} • রুম ${esc(s.roomNumber)} • সিট ${esc(s.seatNumber)}</td>
        <td style="padding:8px 9px;">${esc(s.guardianPhone || s.phone || "-")}</td>
      </tr>
    `).join("") || `<tr><td colspan="5" style="padding:12px;text-align:center;">কোনো আবাসিক শিক্ষার্থী পাওয়া যায়নি।</td></tr>`;
  };
  draw();
  container.querySelector("#resStuSearch").addEventListener("input", (e) => draw(e.target.value));
}

async function viewHostels(container, session) {
  const { hostels, rooms } = await listHostelsAndRooms(session);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">হোস্টেল ও রুম ব্যবস্থাপনা</h2>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:14px;margin-bottom:16px;">
      <form id="hostelForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;display:grid;gap:8px;">
        <h3 style="margin:0;color:#0b6e4f;">নতুন হোস্টেল/ভবন</h3>
        <input name="name" required placeholder="হোস্টেল/ভবনের নাম" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
        <input name="floors" type="number" min="1" value="1" placeholder="তলা সংখ্যা" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
        <input name="supervisorName" placeholder="সুপারভাইজার" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
        <button type="submit" style="padding:9px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">সংরক্ষণ করুন</button>
      </form>
      <form id="roomForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;display:grid;gap:8px;">
        <h3 style="margin:0;color:#0b6e4f;">নতুন রুম তৈরি</h3>
        <select name="hostelId" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
          <option value="">হোস্টেল নির্বাচন (ঐচ্ছিক)</option>
          ${hostels.map((h) => `<option value="${esc(h.id)}">${esc(h.name)}</option>`).join("")}
        </select>
        <input name="building" placeholder="ভবন" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <input name="roomNumber" required placeholder="রুম নং" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
          <input name="capacity" type="number" min="1" required placeholder="ধারণক্ষমতা" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
        </div>
        <button type="submit" style="padding:9px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">রুম তৈরি করুন</button>
      </form>
    </div>
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:9px;">ভবন</th><th style="padding:9px;">রুম নং</th><th style="padding:9px;">ধারণক্ষমতা</th><th style="padding:9px;">বরাদ্দ</th><th style="padding:9px;">খালি সিট</th></tr></thead>
        <tbody>
          ${rooms.map((r) => `<tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">${esc(r.building || "-")}</td><td style="padding:8px;">${esc(r.roomNumber)}</td><td style="padding:8px;">${r.capacity}</td><td style="padding:8px;">${r.occupiedSeats}</td><td style="padding:8px;">${r.availableSeats}</td></tr>`).join("") || `<tr><td colspan="5" style="padding:12px;text-align:center;">কোনো রুম নেই।</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  container.querySelector("#hostelForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await createHostel(session, Object.fromEntries(new FormData(e.target).entries()));
      toast("হোস্টেল সংরক্ষিত হয়েছে।");
      await viewHostels(container, session);
    } catch (err) { toast(err.message, true); }
  });
  container.querySelector("#roomForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await createRoom(session, Object.fromEntries(new FormData(e.target).entries()));
      toast("রুম তৈরি হয়েছে।");
      await viewHostels(container, session);
    } catch (err) { toast(err.message, true); }
  });
}

async function viewSeats(container, session) {
  const [students, hostelData] = await Promise.all([
    listResidentialStudents(session),
    listHostelsAndRooms(session),
  ]);
  const activeAllocs = hostelData.allocations.filter((a) => a.status === "active");
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">সিট বরাদ্দ ও স্থানান্তর</h2>
    ${notice("রুমের ধারণক্ষমতার বেশি বরাদ্দ এবং একই শিক্ষার্থীর একাধিক সক্রিয় সিট স্বয়ংক্রিয়ভাবে প্রতিরোধ করা হয়।", "info")}
    <form id="seatAllocForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin-bottom:14px;">
      <select name="studentId" required style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
        <option value="">শিক্ষার্থী নির্বাচন</option>
        ${students.map((s) => `<option value="${esc(s.id)}">${esc(s.nameBn || s.nameEn || s.id)}</option>`).join("")}
      </select>
      <select name="roomId" required style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
        <option value="">রুম নির্বাচন</option>
        ${hostelData.rooms.map((r) => `<option value="${esc(r.id)}">রুম ${esc(r.roomNumber)} (খালি: ${r.availableSeats}/${r.capacity})</option>`).join("")}
      </select>
      <input name="seatNumber" required placeholder="সিট নম্বর (যেমন: A1)" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="allocationDate" type="date" value="${today()}" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <button type="submit" style="padding:9px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">সিট বরাদ্দ দিন</button>
    </form>
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:9px;">শিক্ষার্থী</th><th style="padding:9px;">রুম</th><th style="padding:9px;">সিট</th><th style="padding:9px;">তারিখ</th><th style="padding:9px;">অ্যাকশন</th></tr></thead>
        <tbody>
          ${activeAllocs.map((a) => `<tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">${esc(a.studentName || a.studentId)}</td><td style="padding:8px;">${esc(a.roomNumber)}</td><td style="padding:8px;">${esc(a.seatNumber)}</td><td style="padding:8px;">${esc(a.allocationDate)}</td><td style="padding:8px;"><button data-rel-id="${esc(a.id)}" style="padding:4px 10px;background:#c9972c;color:#fff;border:none;border-radius:5px;cursor:pointer;">মুক্ত/স্থানান্তর</button></td></tr>`).join("") || `<tr><td colspan="5" style="padding:12px;text-align:center;">কোনো সক্রিয় সিট বরাদ্দ নেই।</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  container.querySelector("#seatAllocForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const stu = students.find((s) => s.id === fd.get("studentId"));
    try {
      await allocateSeat(session, {
        studentId: fd.get("studentId"),
        studentName: stu?.nameBn || stu?.nameEn || "",
        roomId: fd.get("roomId"),
        seatNumber: fd.get("seatNumber"),
        allocationDate: fd.get("allocationDate"),
      });
      toast("সিট সফলভাবে বরাদ্দ হয়েছে।");
      await viewSeats(container, session);
    } catch (err) { toast(err.message, true); }
  });
  container.querySelectorAll("[data-rel-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await releaseSeat(session, btn.dataset.relId);
        toast("সিট মুক্ত করা হয়েছে।");
        await viewSeats(container, session);
      } catch (err) { toast(err.message, true); }
    });
  });
}

async function viewAttendance(container, session) {
  const [students, attData] = await Promise.all([
    listResidentialStudents(session),
    listResidentialAttendance(session, today()),
  ]);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">আবাসিক উপস্থিতি (সকাল / দুপুর / রাত)</h2>
    <form id="resAttForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-bottom:14px;">
      <select name="studentId" required style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
        <option value="">শিক্ষার্থী নির্বাচন</option>
        ${students.map((s) => `<option value="${esc(s.id)}">${esc(s.nameBn || s.nameEn || s.id)} (রুম ${esc(s.roomNumber)})</option>`).join("")}
      </select>
      <input name="date" type="date" value="${today()}" required style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <select name="sessionType" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
        <option value="morning">সকাল (Morning)</option>
        <option value="afternoon">দুপুর (Afternoon)</option>
        <option value="night">রাত (Night)</option>
      </select>
      <select name="attendanceStatus" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
        <option value="present">উপস্থিত (Present)</option>
        <option value="absent">অনুপস্থিত (Absent)</option>
        <option value="leave">ছুটি (Leave)</option>
        <option value="outside">বাইরে (Outside)</option>
      </select>
      <input name="remarks" placeholder="মন্তব্য" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <button type="submit" style="padding:9px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">রেকর্ড করুন</button>
    </form>
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:8px;">তারিখ</th><th style="padding:8px;">সেশন</th><th style="padding:8px;">শিক্ষার্থী</th><th style="padding:8px;">রুম</th><th style="padding:8px;">অবস্থা</th></tr></thead>
        <tbody>
          ${attData.all.slice(0, 40).map((r) => `<tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">${esc(r.date)}</td><td style="padding:8px;">${esc(r.sessionType)}</td><td style="padding:8px;">${esc(r.studentName || r.studentId)}</td><td style="padding:8px;">${esc(r.roomNumber || "-")}</td><td style="padding:8px;">${esc(r.attendanceStatus)}</td></tr>`).join("") || `<tr><td colspan="5" style="padding:12px;text-align:center;">কোনো উপস্থিতি রেকর্ড নেই।</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  container.querySelector("#resAttForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const stu = students.find((s) => s.id === fd.get("studentId"));
    try {
      await recordResidentialAttendance(session, {
        studentId: fd.get("studentId"),
        studentName: stu?.nameBn || stu?.nameEn || "",
        roomNumber: stu?.roomNumber || "",
        date: fd.get("date"),
        sessionType: fd.get("sessionType"),
        attendanceStatus: fd.get("attendanceStatus"),
        remarks: fd.get("remarks"),
      });
      toast("উপস্থিতি সংরক্ষিত হয়েছে।");
      await viewAttendance(container, session);
    } catch (err) { toast(err.message, true); }
  });
}

async function viewMeals(container, session) {
  const [students, data] = await Promise.all([
    listResidentialStudents(session),
    listMealsAndMenus(session),
  ]);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">খাবার ব্যবস্থাপনা ও মেনু</h2>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:14px;margin-bottom:14px;">
      <form id="mealAttForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;display:grid;gap:8px;">
        <h3 style="margin:0;color:#0b6e4f;">খাবার গ্রহণ এন্ট্রি</h3>
        <select name="studentId" required style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
          <option value="">শিক্ষার্থী নির্বাচন</option>
          ${students.map((s) => `<option value="${esc(s.id)}">${esc(s.nameBn || s.nameEn || s.id)}</option>`).join("")}
        </select>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <input name="date" type="date" value="${today()}" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
          <select name="mealSession" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
            <option value="breakfast">সকালের নাস্তা</option>
            <option value="lunch">দুপুরের খাবার</option>
            <option value="snacks">বিকালের নাস্তা</option>
            <option value="dinner">রাতের খাবার</option>
          </select>
        </div>
        <select name="mealTaken" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
          <option value="true">গ্রহণ করেছে</option>
          <option value="false">গ্রহণ করেনি</option>
        </select>
        <button type="submit" style="padding:9px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">সংরক্ষণ</button>
      </form>
      <form id="mealMenuForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;display:grid;gap:8px;">
        <h3 style="margin:0;color:#0b6e4f;">দৈনিক মেনু আপডেট</h3>
        <input name="date" type="date" value="${today()}" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
        <select name="mealSession" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
          <option value="breakfast">সকালের নাস্তা</option>
          <option value="lunch">দুপুরের খাবার</option>
          <option value="snacks">বিকালের নাস্তা</option>
          <option value="dinner">রাতের খাবার</option>
        </select>
        <input name="menuItems" required placeholder="মেনু (যেমন: ভাত, ডাল, মুরগির মাংস)" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
        <button type="submit" style="padding:9px;background:#c9972c;color:#fff;border:none;border-radius:6px;cursor:pointer;">মেনু প্রকাশ</button>
      </form>
    </div>
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;">
      <h3 style="margin-top:0;color:#0b6e4f;">সাম্প্রতিক মেনু (${data.menus.length})</h3>
      ${data.menus.slice(0, 10).map((m) => `<div style="font-size:13px;padding:4px 0;border-top:1px dashed #e1ebe5;">${esc(m.date)} • ${esc(m.mealSession)}: ${esc(m.menu)}</div>`).join("") || `<div style="font-size:13px;color:#667;">কোনো মেনু নেই।</div>`}
    </div>
  `;
  container.querySelector("#mealAttForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const stu = students.find((s) => s.id === fd.get("studentId"));
    try {
      await recordMealAttendance(session, {
        studentId: fd.get("studentId"),
        studentName: stu?.nameBn || stu?.nameEn || "",
        date: fd.get("date"),
        mealSession: fd.get("mealSession"),
        mealTaken: fd.get("mealTaken") === "true",
      });
      toast("খাবার গ্রহণের তথ্য সংরক্ষিত হয়েছে।");
      await viewMeals(container, session);
    } catch (err) { toast(err.message, true); }
  });
  container.querySelector("#mealMenuForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await saveMealMenu(session, Object.fromEntries(fd.entries()));
      toast("মেনু আপডেট হয়েছে।");
      await viewMeals(container, session);
    } catch (err) { toast(err.message, true); }
  });
}

async function viewFoodPurchases(container, session) {
  const purchases = await listFoodPurchases(session);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">বাজার ও খাদ্য ক্রয় (Accountant সংযোগ)</h2>
    ${notice("মুশরেফ এখানে বাজারের ব্যয় প্রস্তুত করবেন। চূড়ান্ত আর্থিক অনুমোদন ও পেমেন্ট Accountant পরিচালনা করবেন। ডুপ্লিকেট এন্ট্রি স্বয়ংক্রিয়ভাবে ব্লক হয়।", "info")}
    <form id="fpForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-bottom:14px;">
      <input name="purchaseDate" type="date" value="${today()}" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="items" required placeholder="বাজারের বিবরণ" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="quantity" placeholder="পরিমাণ" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="totalCost" type="number" step="0.01" min="1" required placeholder="মোট মূল্য (টাকা)" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="supplier" placeholder="সরবরাহকারী" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <button type="submit" style="padding:9px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">জমা দিন</button>
    </form>
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:8px;">তারিখ</th><th style="padding:8px;">বিবরণ</th><th style="padding:8px;">পরিমাণ</th><th style="padding:8px;">মূল্য</th><th style="padding:8px;">অবস্থা</th></tr></thead>
        <tbody>
          ${purchases.map((p) => `<tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">${esc(p.purchaseDate)}</td><td style="padding:8px;">${esc(p.items)}</td><td style="padding:8px;">${esc(p.quantity || "-")}</td><td style="padding:8px;">${esc(formatBdt(p.totalCost || 0))}</td><td style="padding:8px;">${esc(p.status)}</td></tr>`).join("") || `<tr><td colspan="5" style="padding:12px;text-align:center;">কোনো বাজার রেকর্ড নেই।</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  container.querySelector("#fpForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await recordFoodPurchase(session, Object.fromEntries(new FormData(e.target).entries()));
      toast("বাজারের হিসাব Accountant পর্যালোচনার জন্য জমা হয়েছে।");
      await viewFoodPurchases(container, session);
    } catch (err) { toast(err.message, true); }
  });
}

async function viewRoutine(container) {
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">দৈনিক আবাসিক রুটিন</h2>
    ${notice("সাধারণ আবাসিক রুটিন Admin নীতিমালা অনুযায়ী পরিচালিত হয়।", "info")}
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:8px;text-align:left;">সময়</th><th style="padding:8px;text-align:left;">কার্যক্রম</th></tr></thead>
        <tbody>
          <tr><td style="padding:8px;">ভোর ০৪:৩০</td><td style="padding:8px;">ঘুম থেকে ওঠা ও ফজরের প্রস্তুতি</td></tr>
          <tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">সকাল ০৫:০০ - ০৭:০০</td><td style="padding:8px;">ফজরের নামাজ ও কুরআন অধ্যয়ন</td></tr>
          <tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">সকাল ০৭:৩০ - ০৮:৩০</td><td style="padding:8px;">সকালের নাস্তা ও ক্লাস প্রস্তুতি</td></tr>
          <tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">দুপুর ০১:১৫ - ০২:৩০</td><td style="padding:8px;">যোহরের নামাজ, দুপুরের খাবার ও বিশ্রাম</td></tr>
          <tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">বিকাল ০৪:৩০ - ০৫:৩০</td><td style="padding:8px;">খেলাধুলা ও নাস্তা</td></tr>
          <tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">রাত ০৮:১৫ - ০৯:৪৫</td><td style="padding:8px;">রাতের খাবার ও পড়াশোনা</td></tr>
          <tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">রাত ১০:০০</td><td style="padding:8px;">রাতের উপস্থিতি ও ঘুমানো</td></tr>
        </tbody>
      </table>
    </div>
  `;
}

async function viewHealth(container, session) {
  const [students, records] = await Promise.all([
    listResidentialStudents(session),
    listHealthRecords(session),
  ]);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">স্বাস্থ্য ও চিকিৎসা ব্যবস্থাপনা</h2>
    ${notice("স্বাস্থ্য তথ্য সংবেদনশীল। কেবল অনুমোদিত Admin ও Mushref এই তথ্য দেখতে পারবেন।", "warn")}
    <form id="healthForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin-bottom:14px;">
      <select name="studentId" required style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
        <option value="">শিক্ষার্থী নির্বাচন</option>
        ${students.map((s) => `<option value="${esc(s.id)}">${esc(s.nameBn || s.nameEn || s.id)}</option>`).join("")}
      </select>
      <input name="condition" required placeholder="অসুস্থতার বিবরণ" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <select name="severity" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
        <option value="normal">সাধারণ</option>
        <option value="moderate">মাঝারি</option>
        <option value="critical">জরুরি (Admin সতর্কতা)</option>
      </select>
      <input name="medicine" placeholder="ওষুধ/চিকিৎসা নোট" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <button type="submit" style="padding:9px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">সংরক্ষণ</button>
    </form>
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:8px;">তারিখ</th><th style="padding:8px;">শিক্ষার্থী</th><th style="padding:8px;">বিবরণ</th><th style="padding:8px;">গুরুত্ব</th><th style="padding:8px;">অবস্থা</th></tr></thead>
        <tbody>
          ${records.map((r) => `<tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">${esc(r.incidentDate)}</td><td style="padding:8px;">${esc(r.studentName || r.studentId)}</td><td style="padding:8px;">${esc(r.condition)}</td><td style="padding:8px;">${esc(r.severity)}</td><td style="padding:8px;">${esc(r.recoveryStatus)}</td></tr>`).join("") || `<tr><td colspan="5" style="padding:12px;text-align:center;">কোনো স্বাস্থ্য রেকর্ড নেই।</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  container.querySelector("#healthForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const stu = students.find((s) => s.id === fd.get("studentId"));
    try {
      await recordHealthEvent(session, {
        ...Object.fromEntries(fd.entries()),
        studentName: stu?.nameBn || stu?.nameEn || "",
      });
      toast("স্বাস্থ্য রেকর্ড সংরক্ষিত হয়েছে।");
      await viewHealth(container, session);
    } catch (err) { toast(err.message, true); }
  });
}

async function viewLeave(container, session) {
  const leaves = await listLeavesForMushref(session);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">ছুটির আবেদন যাচাই ও অনুমোদন</h2>
    ${notice("শিক্ষক অনুমোদনের পর আবেদনটি মুশরেফ ও অ্যাডমিন—দুই প্যানেলে একসঙ্গে আসে। যেকোনো একজন অনুমোদন বা প্রত্যাখ্যান করলেই আবেদনটির সিদ্ধান্ত চূড়ান্ত হবে।", "info")}
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:8px;">শিক্ষার্থী</th><th style="padding:8px;">তারিখ</th><th style="padding:8px;">কারণ</th><th style="padding:8px;">অবস্থা</th><th style="padding:8px;">অ্যাকশন</th></tr></thead>
        <tbody>
          ${leaves.map((l) => `
            <tr style="border-top:1px solid #edf2ef;">
              <td style="padding:8px;">${esc(l.studentName || l.studentId)}</td>
              <td style="padding:8px;">${esc(l.startDate)} → ${esc(l.endDate)}</td>
              <td style="padding:8px;">${esc(l.reason)}</td>
              <td style="padding:8px;">${esc(l.status)}</td>
              <td style="padding:8px;">
                ${l.status === "pending_mushref" ? `
                  <button data-fwd="${esc(l.id)}" style="padding:4px 8px;background:#0b6e4f;color:#fff;border:none;border-radius:5px;cursor:pointer;margin-right:4px;">অনুমোদন করে গেটে পাঠান</button>
                  <button data-rej="${esc(l.id)}" style="padding:4px 8px;background:#b42318;color:#fff;border:none;border-radius:5px;cursor:pointer;">প্রত্যাখ্যান</button>
                ` : "-"}
              </td>
            </tr>
          `).join("") || `<tr><td colspan="5" style="padding:12px;text-align:center;">কোনো ছুটির আবেদন নেই।</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  container.querySelectorAll("[data-fwd]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await reviewLeaveForwardToAdmin(session, btn.dataset.fwd, "মুশরেফ কর্তৃক অনুমোদিত", "approve");
        toast("আবেদন অনুমোদিত হয়েছে এবং গেটকিপারের কাছে পাঠানো হয়েছে।");
        await viewLeave(container, session);
      } catch (err) { toast(err.message, true); }
    });
  });
  container.querySelectorAll("[data-rej]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await reviewLeaveForwardToAdmin(session, btn.dataset.rej, "মুশরেফ কর্তৃক প্রত্যাখ্যাত", "reject");
        toast("আবেদন প্রত্যাখ্যান করা হয়েছে।");
        await viewLeave(container, session);
      } catch (err) { toast(err.message, true); }
    });
  });
}

async function viewOutside(container, session) {
  const students = await listResidentialStudents(session);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">বাইরে যাওয়ার অনুমতি অনুরোধ</h2>
    ${notice("অনুমোদন ছাড়া শিক্ষার্থী বাইরে যেতে পারবে না। অনুরোধটি Admin অনুমোদনের জন্য যাবে এবং পরে Gatekeeper যাচাই করবেন।", "info")}
    <form id="outsideForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;">
      <select name="studentId" required style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
        <option value="">শিক্ষার্থী নির্বাচন</option>
        ${students.map((s) => `<option value="${esc(s.id)}">${esc(s.nameBn || s.nameEn || s.id)}</option>`).join("")}
      </select>
      <input name="destination" required placeholder="গন্তব্য" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="reason" required placeholder="কারণ" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="guardianContact" placeholder="অভিভাবকের ফোন" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="expectedExitTime" type="datetime-local" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="expectedReturnTime" type="datetime-local" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <button type="submit" style="padding:10px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">অনুমোদনের জন্য পাঠান</button>
    </form>
  `;
  container.querySelector("#outsideForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const stu = students.find((s) => s.id === fd.get("studentId"));
    try {
      await requestOutsidePermission(session, {
        ...Object.fromEntries(fd.entries()),
        studentName: stu?.nameBn || stu?.nameEn || "",
      });
      e.target.reset();
      toast("বাইরে যাওয়ার অনুরোধ Admin অনুমোদনের জন্য পাঠানো হয়েছে।");
    } catch (err) { toast(err.message, true); }
  });
}

async function viewExitReturn(container, session) {
  const { logs, activeOutside, lateReturns } = await listGateMonitoring(session);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">Exit ও Return মনিটরিং (Gatekeeper সংযোগ)</h2>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-bottom:14px;">
      ${card("বর্তমানে বাইরে", activeOutside.length, "#c9972c")}
      ${card("দেরিতে ফেরা সতর্কতা", lateReturns.length, "#b42318")}
      ${card("মোট গেট লগ", logs.length)}
    </div>
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:8px;">শিক্ষার্থী</th><th style="padding:8px;">ধরন</th><th style="padding:8px;">সময়</th><th style="padding:8px;">অবস্থা</th></tr></thead>
        <tbody>
          ${logs.slice(0, 40).map((g) => `<tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">${esc(g.studentName || g.studentId || "-")}</td><td style="padding:8px;">${esc(g.type || g.action || "-")}</td><td style="padding:8px;">${esc(g.timestamp || g.date || "-")}</td><td style="padding:8px;">${esc(g.status || "-")}</td></tr>`).join("") || `<tr><td colspan="4" style="padding:12px;text-align:center;">কোনো গেট লগ নেই।</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
}

async function viewDiscipline(container, session) {
  const [students, records] = await Promise.all([
    listResidentialStudents(session),
    listDisciplineRecords(session),
  ]);
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">শৃঙ্খলা ও আচরণগত পর্যবেক্ষণ</h2>
    ${notice("শিক্ষার্থীর মর্যাদা ও গোপনীয়তা বজায় রেখে রেকর্ড সংরক্ষণ করুন।", "info")}
    <form id="discForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;display:grid;gap:8px;margin-bottom:14px;">
      <select name="studentId" required style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
        <option value="">শিক্ষার্থী নির্বাচন</option>
        ${students.map((s) => `<option value="${esc(s.id)}">${esc(s.nameBn || s.nameEn || s.id)}</option>`).join("")}
      </select>
      <textarea name="description" required rows="2" placeholder="পর্যবেক্ষণ/ঘটনার বিবরণ" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;"></textarea>
      <input name="correctiveAction" placeholder="পরামর্শ বা সংশোধনী পদক্ষেপ" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <button type="submit" style="padding:9px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;justify-self:start;">সংরক্ষণ</button>
    </form>
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;">
      ${records.map((r) => `<div style="padding:6px 0;border-top:1px dashed #e1ebe5;font-size:13px;"><strong>${esc(r.studentName || r.studentId)}</strong> (${esc(r.incidentDate)}): ${esc(r.description)}</div>`).join("") || `<div style="font-size:13px;color:#667;">কোনো রেকর্ড নেই।</div>`}
    </div>
  `;
  container.querySelector("#discForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const stu = students.find((s) => s.id === fd.get("studentId"));
    try {
      await recordDisciplineNote(session, {
        ...Object.fromEntries(fd.entries()),
        studentName: stu?.nameBn || stu?.nameEn || "",
      });
      toast("রেকর্ড সংরক্ষিত হয়েছে।");
      await viewDiscipline(container, session);
    } catch (err) { toast(err.message, true); }
  });
}

async function viewReports(container, session) {
  container.innerHTML = `
    <h2 style="color:#0b6e4f;margin-top:0;">আবাসিক রিপোর্ট (CSV / Excel ও Print/PDF)</h2>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;">
      <button id="mRepStuCsv" style="padding:12px;background:#fff;border:1px solid #0b6e4f;color:#0b6e4f;border-radius:8px;cursor:pointer;">📥 আবাসিক শিক্ষার্থী CSV</button>
      <button id="mRepRoomPrint" style="padding:12px;background:#fff;border:1px solid #0b6e4f;color:#0b6e4f;border-radius:8px;cursor:pointer;">🖨️ রুম ও সিট রিপোর্ট</button>
      <button id="mRepFpCsv" style="padding:12px;background:#fff;border:1px solid #0b6e4f;color:#0b6e4f;border-radius:8px;cursor:pointer;">📥 বাজার ও খাদ্য ক্রয় CSV</button>
      <button id="mRepGatePrint" style="padding:12px;background:#fff;border:1px solid #0b6e4f;color:#0b6e4f;border-radius:8px;cursor:pointer;">🖨️ Exit & Return রিপোর্ট</button>
    </div>
  `;
  container.querySelector("#mRepStuCsv").addEventListener("click", async () => {
    const rows = await listResidentialStudents(session);
    exportCsvUtf8("residential_students.csv", ["ID", "Name", "Class", "Building", "Room", "Seat"], rows.map((s) => [s.studentCode || s.id, s.nameBn || s.nameEn, s.className || s.classId, s.building, s.roomNumber, s.seatNumber]));
  });
  container.querySelector("#mRepRoomPrint").addEventListener("click", async () => {
    const { rooms } = await listHostelsAndRooms(session);
    printHtmlReport("রুম ও সিট বরাদ্দ রিপোর্ট", "মাদ্রাসা আবাসিক বিভাগ", `<table><thead><tr><th>ভবন</th><th>রুম</th><th>ধারণক্ষমতা</th><th>বরাদ্দ</th><th>খালি</th></tr></thead><tbody>${rooms.map((r) => `<tr><td>${esc(r.building)}</td><td>${esc(r.roomNumber)}</td><td>${r.capacity}</td><td>${r.occupiedSeats}</td><td>${r.availableSeats}</td></tr>`).join("")}</tbody></table>`);
  });
  container.querySelector("#mRepFpCsv").addEventListener("click", async () => {
    const rows = await listFoodPurchases(session);
    exportCsvUtf8("food_purchases.csv", ["Date", "Items", "Quantity", "Cost", "Supplier", "Status"], rows.map((p) => [p.purchaseDate, p.items, p.quantity, p.totalCost, p.supplier, p.status]));
  });
  container.querySelector("#mRepGatePrint").addEventListener("click", async () => {
    const { logs } = await listGateMonitoring(session);
    printHtmlReport("Exit ও Return রিপোর্ট", "গেট মনিটরিং", `<table><thead><tr><th>শিক্ষার্থী</th><th>ধরন</th><th>সময়</th><th>অবস্থা</th></tr></thead><tbody>${logs.map((g) => `<tr><td>${esc(g.studentName || g.studentId)}</td><td>${esc(g.type || g.action)}</td><td>${esc(g.timestamp || g.date)}</td><td>${esc(g.status)}</td></tr>`).join("")}</tbody></table>`);
  });
}
