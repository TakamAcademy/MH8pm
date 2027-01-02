/**
 * Family 5-Times Daily Prayer & Akhlaq Tracker UI
 * - Guardian Panel: Daily submission (locked after submit), monthly & session score tiles, history & Adab-Akhlaq card.
 * - Teacher & Admin Panels: Session report, KPI tiles, search, date filter, daily detail modal.
 */
import {
  addDoc,
  collection,
  getDocs,
  query,
  serverTimestamp,
  where,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { initFirebase } from "./firebase-init.js";
import { isRealActiveStudent, resolveClassDisplayName } from "./class-label.js";
import {
  WAQTS,
  STUDY_OPTIONS,
  daysInMonth,
  todayIso,
  toBn,
  countTrue,
  computeMonthlyBreakdown,
  computeSessionSummary,
  fetchStudentPrayerLogs,
  fetchAllInstitutionPrayerLogs,
  submitDailyPrayerLog,
} from "./prayer-tracker.service.js";

function esc(v) {
  return String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderWaqtGroup(groupKey, title, badgeColor, dataObj, locked) {
  const cnt = countTrue(dataObj);
  return `
    <div class="prayer-group ${groupKey}">
      <div class="prayer-group-head">
        <span>${title}</span>
        <span class="prayer-pill" style="background:${badgeColor};" data-count-for="${groupKey}">${toBn(cnt)}/৫</span>
      </div>
      <div class="prayer-grid">
        ${WAQTS.map((w) => `
          <label class="prayer-check ${locked ? "locked" : ""}">
            <input type="checkbox" data-group="${groupKey}" data-waqt="${w.key}" ${dataObj?.[w.key] ? "checked" : ""} ${locked ? "disabled" : ""} />
            <span>${w.label}</span>
          </label>
        `).join("")}
      </div>
    </div>
  `;
}

// =========================================================================
// 1. GUARDIAN VIEW (🕌 আমল ও আখলাক)
// =========================================================================
export async function renderGuardianPrayerView(container, session) {
  const linkedIds = Array.isArray(session.linkedStudentIds) ? session.linkedStudentIds : [];
  if (!linkedIds.length) {
    container.innerHTML = `
      <div class="page-head"><div><h1>🕌 আমল ও আখলাক</h1><p>পারিবারিক ৫ ওয়াক্ত নামাজ ট্র্যাকার</p></div></div>
      <div class="section-card"><div class="state-box">আপনার অ্যাকাউন্টের সাথে এখনো কোনো সন্তান যুক্ত করা হয়নি। অ্যাডমিন আপনার সন্তানের আইডি যুক্ত করলে এখানে নামাজ রিপোর্ট জমা দিতে পারবেন।</div></div>
    `;
    return;
  }

  let selectedStudentId = linkedIds[0];
  let selectedDate = todayIso();

  async function loadAndRender() {
    container.innerHTML = `<div class="page-head"><div><h1>🕌 আমল ও আখলাক</h1></div></div><div class="section-card"><div class="state-box">⏳ নামাজ রিপোর্ট লোড হচ্ছে...</div></div>`;
    try {
      const { db } = initFirebase();
      const sSnap = await getDocs(query(collection(db, "students"), where("institutionId", "==", session.institutionId)));
      const myStudents = sSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((s) => linkedIds.includes(s.id) && isRealActiveStudent(s));
      const curStudent = myStudents.find((s) => s.id === selectedStudentId) || { id: selectedStudentId, name: "শিক্ষার্থী" };

      const year = Number(selectedDate.slice(0, 4));
      const month = Number(selectedDate.slice(5, 7));
      const sessionHalf = month <= 6 ? "H1" : "H2";

      const logs = await fetchStudentPrayerLogs(session.institutionId, curStudent.id, year);
      const dayLog = logs.find((l) => l.date === selectedDate) || null;
      const locked = Boolean(dayLog);
      const mb = computeMonthlyBreakdown(year, month, logs);
      const ss = computeSessionSummary(year, sessionHalf, logs);
      const fObj = dayLog?.father || {};
      const mObj = dayLog?.mother || {};
      const sObj = dayLog?.student || {};
      const curStudy = dayLog?.studyNote || STUDY_OPTIONS[0];

      const studentPicker = myStudents.length > 1
        ? `<div class="form-group" style="margin-bottom:10px;"><label>সন্তান নির্বাচন করুন</label><select id="gpStudentSel">${myStudents.map((s) => `<option value="${esc(s.id)}" ${s.id === curStudent.id ? "selected" : ""}>${esc(s.name || s.fullName || s.id)}</option>`).join("")}</select></div>`
        : "";

      container.innerHTML = `
        <div class="prayer-card-main">
          <div class="prayer-top-badge">সেশন ১০০ নম্বর • ৬ মাসে বিভক্ত (জানু–জুন / জুলাই–ডিসে) • একবার সাবমিট করলে লক</div>
          <h2 class="prayer-title">🕌 বাবা, মা ও ছেলের ৫ ওয়াক্ত নামাজ এবং বার্ষিক মূল্যায়ন (১০০ নম্বর)</h2>
          <p class="prayer-sub">বাবা ৩৫ + মা ৩৫ + ছেলে ৩০ = ১০০ নম্বর/সেশন (বছরে ২ বার = ২০০)। প্রতিদিন সাবমিট না করলে মাসিক নম্বর থেকে স্বয়ংক্রিয়ভাবে কমবে।</p>

          ${studentPicker}
          <div class="prayer-date-row">
            <label for="gpDateInput">তারিখ:</label>
            <input type="date" id="gpDateInput" value="${esc(selectedDate)}" max="${todayIso()}" />
          </div>

          <div class="prayer-formula-box">
            <strong>${year}-${String(month).padStart(2, "0")} (${toBn(mb.daysInMonth)} দিন): ${toBn(mb.waqtsPerPerson)} ওয়াক্ত/জন</strong>
            <div>বাবা: ${toBn(5.8333, 2)}/মাস (${toBn(mb.fPerW, 4)}/ওয়াক্ত) &nbsp;•&nbsp; মা: ${toBn(5.8333, 2)}/মাস (${toBn(mb.mPerW, 4)}/ওয়াক্ত)</div>
            <div>ছেলে: ${toBn(5.0, 2)}/মাস (${toBn(mb.sPerW, 4)}/ওয়াক্ত)</div>
          </div>

          ${locked ? `<div class="prayer-lock-banner">🔒 এই তারিখের রিপোর্ট একবার সাবমিট হয়ে গেছে। পুনরায় সাবমিট বা পরিবর্তন করা যাবে না।</div>` : ""}

          ${renderWaqtGroup("father", "👨 বাবা (৩৫/সেশন)", "#0369a1", fObj, locked)}
          ${renderWaqtGroup("mother", "👩 মা (৩৫/সেশন)", "#b45309", mObj, locked)}
          ${renderWaqtGroup("student", "👦 ছেলে (৩০/সেশন)", "#047857", sObj, locked)}

          <div class="prayer-study-box">
            <label>📖 ছাত্র ঠিকমতো পড়াশোনা করছে কিনা?</label>
            <select id="gpStudySel" ${locked ? "disabled" : ""}>
              ${STUDY_OPTIONS.map((opt) => `<option value="${esc(opt)}" ${opt === curStudy ? "selected" : ""}>${esc(opt)}</option>`).join("")}
            </select>
            <button type="button" id="gpSubmitBtn" class="btn btn-primary" style="width:100%;margin-top:12px;" ${locked ? "disabled" : ""}>
              ${locked ? "🔒 জমা হয়ে গেছে (লকড)" : "✅ আজকের নামাজ রিপোর্ট জমা দিন"}
            </button>
          </div>

          <div class="prayer-mini-grid">
            <div class="prayer-mini blue"><small>বাবা</small><strong>${toBn(mb.father, 2)}/${toBn(5.8333, 2)}</strong></div>
            <div class="prayer-mini amber"><small>মা</small><strong>${toBn(mb.mother, 2)}/${toBn(5.8333, 2)}</strong></div>
            <div class="prayer-mini green"><small>ছেলে</small><strong>${toBn(mb.student, 2)}/${toBn(5.0, 2)}</strong></div>
            <div class="prayer-mini slate"><small>মাসিক মোট</small><strong>${toBn(mb.total, 2)}/${toBn(16.6667, 2)}</strong></div>
            <div class="prayer-mini red"><small>মিসড ${toBn(mb.missedDays)} দিন</small><strong>${toBn(mb.submittedDays)}/${toBn(mb.daysInMonth)} জমা</strong></div>
            <div class="prayer-mini purple"><small>${sessionHalf === "H1" ? "জানু–জুন" : "জুলাই–ডিসে"} (১০০)</small><strong>${toBn(ss.total, 2)}/১০০</strong></div>
          </div>

          <div class="table-wrap" style="margin-top:14px;">
            <table>
              <thead><tr><th>তারিখ</th><th>বাবা</th><th>মা</th><th>ছেলে</th><th>নম্বর</th><th>পড়াশোনা</th></tr></thead>
              <tbody>
                ${logs.length === 0 ? `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);">এখনো কোনো রিপোর্ট জমা হয়নি।</td></tr>` :
                  logs.slice(0, 31).map((l) => `
                    <tr>
                      <td>${esc(l.date)}</td>
                      <td style="color:#0369a1;font-weight:700;">${toBn(l.fatherCount ?? countTrue(l.father))}/৫</td>
                      <td style="color:#b45309;font-weight:700;">${toBn(l.motherCount ?? countTrue(l.mother))}/৫</td>
                      <td style="color:#047857;font-weight:700;">${toBn(l.studentCount ?? countTrue(l.student))}/৫</td>
                      <td>${toBn(l.dayScore || 0, 3)}</td>
                      <td><small>${esc(l.studyNote || "—")}</small></td>
                    </tr>
                  `).join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div class="section-card" style="margin-top:14px;">
          <h3 style="margin-top:0;">✨ আদব-আখলাক, পরিচ্ছন্নতা ও আচরণ রিপোর্ট</h3>
          <div class="adab-row"><span>আদব-আখলাক ও শৃঙ্খলা রেটিং</span><strong>${toBn(curStudent.adabRating || "—")} / ১০</strong></div>
          <div class="adab-bar"><span style="width:${Math.min(100, (Number(curStudent.adabRating) || 0) * 10)}%;background:#0b6e4f;"></span></div>
          <div class="adab-row" style="margin-top:10px;"><span>পরিষ্কার-পরিচ্ছন্নতা (তাহারাত) স্কোর</span><strong>${toBn(curStudent.cleanlinessScore || "—")} / ১০</strong></div>
          <div class="adab-bar"><span style="width:${Math.min(100, (Number(curStudent.cleanlinessScore) || 0) * 10)}%;background:#0284c7;"></span></div>
          <div class="prayer-note-card gold"><strong>🏅 শিক্ষকের মন্তব্য</strong><div>${esc(curStudent.teacherRemark || "এখনো কোনো মন্তব্য যুক্ত হয়নি।")}</div></div>
          <div class="prayer-note-card blue"><strong>📋 মুশরেফের আচরণ ও শৃঙ্খলা নোট</strong><div>${esc(curStudent.mushrefNote || "এখনো কোনো নোট যুক্ত হয়নি।")}</div></div>
        </div>
      `;

      const sSel = container.querySelector("#gpStudentSel");
      if (sSel) sSel.onchange = () => { selectedStudentId = sSel.value; loadAndRender(); };
      const dInp = container.querySelector("#gpDateInput");
      if (dInp) dInp.onchange = () => { selectedDate = dInp.value || todayIso(); loadAndRender(); };

      // Live badge updates
      container.querySelectorAll('input[type="checkbox"][data-group]').forEach((cb) => {
        cb.onchange = () => {
          const g = cb.dataset.group;
          const cnt = container.querySelectorAll(`input[data-group="${g}"]:checked`).length;
          const badge = container.querySelector(`[data-count-for="${g}"]`);
          if (badge) badge.textContent = `${toBn(cnt)}/৫`;
        };
      });

      const subBtn = container.querySelector("#gpSubmitBtn");
      if (subBtn && !locked) {
        subBtn.onclick = async () => {
          const readGroup = (g) => {
            const obj = {};
            WAQTS.forEach((w) => {
              const box = container.querySelector(`input[data-group="${g}"][data-waqt="${w.key}"]`);
              obj[w.key] = Boolean(box && box.checked);
            });
            return obj;
          };
          subBtn.disabled = true;
          subBtn.textContent = "⏳ জমা হচ্ছে...";
          try {
            await submitDailyPrayerLog(session, {
              studentId: curStudent.id,
              studentName: curStudent.name || curStudent.fullName || "",
              classId: curStudent.classId || "",
              date: selectedDate,
              father: readGroup("father"),
              mother: readGroup("mother"),
              student: readGroup("student"),
              studyNote: container.querySelector("#gpStudySel")?.value || STUDY_OPTIONS[0],
            });
            alert("আলহামদুলিল্লাহ! আজকের নামাজ রিপোর্ট সফলভাবে জমা ও লক করা হয়েছে।");
            loadAndRender();
          } catch (err) {
            alert(`জমা হয়নি: ${err.message}`);
            subBtn.disabled = false;
            subBtn.textContent = "✅ আজকের নামাজ রিপোর্ট জমা দিন";
          }
        };
      }
    } catch (err) {
      container.innerHTML = `<div class="section-card"><div class="state-box error">নামাজ রিপোর্ট লোড ব্যর্থ: ${esc(err.message)}</div></div>`;
    }
  }

  await loadAndRender();
}

// =========================================================================
// 2. TEACHER & ADMIN VIEW (🕌 পারিবারিক নামাজ রিপোর্ট)
// =========================================================================
export async function renderStaffPrayerView(container, session) {
  let sessionHalf = new Date().getMonth() < 6 ? "H1" : "H2";
  let year = new Date().getFullYear();
  let selectedDate = todayIso();
  let searchQ = "";

  async function loadAndRender() {
    container.innerHTML = `<div class="page-head"><div><h1>🕌 পারিবারিক ৫ ওয়াক্ত নামাজ রিপোর্ট</h1></div></div><div class="section-card"><div class="state-box">⏳ রিপোর্ট লোড হচ্ছে...</div></div>`;
    try {
      const { db } = initFirebase();
      const [sSnap, cSnap, logs] = await Promise.all([
        getDocs(query(collection(db, "students"), where("institutionId", "==", session.institutionId))),
        getDocs(query(collection(db, "classes"), where("institutionId", "==", session.institutionId))).catch(() => ({ docs: [] })),
        fetchAllInstitutionPrayerLogs(session.institutionId, year),
      ]);
      const classesList = (cSnap?.docs || [])
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((c) => !c.isDeleted && c.status !== "archived")
        .sort((a, b) => Number(a.sortOrder ?? 9999) - Number(b.sortOrder ?? 9999));
      const classNameById = new Map(
        classesList.map((c) => [c.id, `${resolveClassDisplayName(c.id, c.name)}${c.section ? " (" + c.section + ")" : ""}`])
      );
      const students = sSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter(isRealActiveStudent)
        .map((s) => ({
          ...s,
          displayClassName: resolveClassDisplayName(s.classId, s.className, classNameById),
        }));
      const q = searchQ.trim().toLowerCase();
      const filtered = students.filter((s) => {
        if (!q) return true;
        return `${s.name || ""} ${s.fullName || ""} ${s.rollNo ?? s.roll ?? ""} ${s.displayClassName || ""} ${s.id}`.toLowerCase().includes(q);
      });

      const rows = filtered.map((s) => {
        const sLogs = logs.filter((l) => l.studentId === s.id);
        const ss = computeSessionSummary(year, sessionHalf, sLogs);
        const submittedToday = sLogs.some((l) => l.date === selectedDate);
        return { student: s, sLogs, ss, submittedToday };
      });

      const submittedCount = rows.filter((r) => r.submittedToday).length;
      const pendingCount = Math.max(0, rows.length - submittedCount);
      const avgScore = rows.length ? rows.reduce((a, r) => a + r.ss.total, 0) / rows.length : 0;

      container.innerHTML = `
        <div class="prayer-hero-card">
          <h2>🕌 শ্রেণিভিত্তিক পারিবারিক ৫ ওয়াক্ত নামাজ রিপোর্ট</h2>
          <p>বছরে ২ বার ১০০ নম্বর: জানুয়ারি–জুন (১০০) ও জুলাই–ডিসেম্বর (১০০) • বাবা ৩৫ + মা ৩৫ + ছেলে ৩০</p>
          <div class="prayer-hero-controls">
            <select id="spSessionSel" class="prayer-gold-sel">
              <option value="H1" ${sessionHalf === "H1" ? "selected" : ""}>১ম সেশন: জানুয়ারি–জুন (১০০ নম্বর)</option>
              <option value="H2" ${sessionHalf === "H2" ? "selected" : ""}>২য় সেশন: জুলাই–ডিসেম্বর (১০০ নম্বর)</option>
            </select>
            <input type="number" id="spYearInp" class="prayer-year-inp" value="${year}" min="2024" max="2035" />
          </div>
          <div class="prayer-hero-kpis">
            <div class="ph-kpi"><small>মোট ছাত্র</small><strong>${toBn(rows.length)}</strong></div>
            <div class="ph-kpi"><small>নির্বাচিত দিনে জমা</small><strong style="color:#fde68a;">${toBn(submittedCount)}</strong></div>
            <div class="ph-kpi"><small>জমা বাকি আছে</small><strong style="color:#fecaca;">${toBn(pendingCount)}</strong></div>
            <div class="ph-kpi"><small>গড় সেশন স্কোর (/১০০)</small><strong>${toBn(avgScore, 2)}</strong></div>
          </div>
        </div>

        <div class="section-card" style="margin-top:14px;">
          <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:12px;align-items:center;">
            <input type="text" id="spSearchInp" placeholder="ছাত্রের নাম, শ্রেণি বা রোল দিয়ে খুঁজুন" value="${esc(searchQ)}" style="flex:1;min-width:180px;" />
            <input type="date" id="spDateInp" value="${esc(selectedDate)}" />
            <button type="button" id="spQuickAddBtn" class="btn btn-primary btn-sm" style="width:auto;white-space:nowrap;">+ ছাত্র যোগ করুন</button>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr style="background:#064e3b;color:#fff;">
                  <th>ছাত্র</th>
                  <th>বাবা /৩৫</th>
                  <th>মা /৩৫</th>
                  <th>ছেলে /৩০</th>
                  <th>${sessionHalf === "H1" ? "জানু–জুন" : "জুলাই–ডিসে"} /১০০</th>
                  <th>বিস্তারিত</th>
                </tr>
              </thead>
              <tbody>
                ${rows.length === 0 ? `<tr><td colspan="6" style="text-align:center;padding:24px;">এখনো কোনো আসল ছাত্র যোগ করা হয়নি। <button type="button" id="spEmptyAddBtn" class="btn btn-primary btn-sm" style="width:auto;margin-left:8px;">+ এখনই ছাত্র যোগ করুন</button></td></tr>` :
                  rows.map((r) => `
                    <tr>
                      <td><strong>${esc(r.student.name || r.student.fullName || r.student.id)}</strong><br><small style="color:var(--text-muted);">${esc(r.student.displayClassName || "শ্রেণি অনির্ধারিত")}${(r.student.rollNo ?? r.student.roll) ? ` • রোল ${esc(r.student.rollNo ?? r.student.roll)}` : ""} • ${r.submittedToday ? "✅ জমা" : "⏳ বাকি"}</small></td>
                      <td>${toBn(r.ss.father, 2)}</td>
                      <td>${toBn(r.ss.mother, 2)}</td>
                      <td>${toBn(r.ss.student, 2)}</td>
                      <td><strong>${toBn(r.ss.total, 2)}</strong></td>
                      <td><button type="button" class="btn btn-primary btn-sm" style="width:auto;" data-detail-student="${esc(r.student.id)}">📅 দিনভিত্তিক</button></td>
                    </tr>
                  `).join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div id="spDetailModal" class="hidden" style="position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:9990;display:flex;align-items:center;justify-content:center;padding:16px;">
          <div style="background:#fff;border-radius:18px;max-width:520px;width:100%;max-height:85vh;overflow:auto;padding:18px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <h3 id="spModalTitle" style="margin:0;">দিনভিত্তিক নামাজ রিপোর্ট</h3>
              <button type="button" id="spModalClose" class="btn btn-outline btn-sm" style="width:auto;">✕</button>
            </div>
            <div id="spModalBody"></div>
          </div>
        </div>

        <div id="spQuickAddModal" class="hidden" style="position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:9991;display:flex;align-items:center;justify-content:center;padding:16px;">
          <div style="background:#fff;border-radius:18px;max-width:440px;width:100%;max-height:90vh;overflow:auto;padding:20px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
              <h3 style="margin:0;">➕ সহজ পদ্ধতিতে ছাত্র যোগ করুন</h3>
              <button type="button" id="spQuickAddClose" class="btn btn-outline btn-sm" style="width:auto;">✕</button>
            </div>
            <form id="spQuickAddForm" style="display:grid;gap:10px;">
              <div class="form-group">
                <label>ছাত্রের নাম *</label>
                <input type="text" name="name" required placeholder="যেমন: আব্দুল্লাহ আল মামুন" />
              </div>
              <div class="form-group">
                <label>শ্রেণি *</label>
                ${classesList.length > 0
                  ? `<select name="classId" required><option value="">— শ্রেণি নির্বাচন করুন —</option>${classesList.map((c) => `<option value="${esc(c.id)}">${esc(resolveClassDisplayName(c.id, c.name))}${c.section ? ` (${esc(c.section)})` : ""}</option>`).join("")}</select>`
                  : `<input type="text" name="className" required placeholder="যেমন: ইবতেদায়ী ১ম" />`
                }
              </div>
              <div class="form-group">
                <label>রোল নম্বর</label>
                <input type="number" name="rollNo" min="1" placeholder="যেমন: ১" />
              </div>
              <div class="form-group">
                <label>অভিভাবকের মোবাইল নম্বর</label>
                <input type="tel" name="guardianPhone" placeholder="যেমন: 017XXXXXXXX" />
              </div>
              <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:6px;">
                <button type="button" id="spQuickAddCancel" class="btn btn-outline btn-sm" style="width:auto;">বাতিল</button>
                <button type="submit" id="spQuickAddSave" class="btn btn-primary btn-sm" style="width:auto;">সংরক্ষণ করুন</button>
              </div>
            </form>
          </div>
        </div>
      `;

      container.querySelector("#spSessionSel").onchange = (e) => { sessionHalf = e.target.value; loadAndRender(); };
      container.querySelector("#spYearInp").onchange = (e) => { year = Number(e.target.value) || year; loadAndRender(); };
      container.querySelector("#spDateInp").onchange = (e) => { selectedDate = e.target.value || todayIso(); loadAndRender(); };
      container.querySelector("#spSearchInp").onchange = (e) => { searchQ = e.target.value; loadAndRender(); };

      const qaModal = container.querySelector("#spQuickAddModal");
      const openQuickAdd = () => qaModal?.classList.remove("hidden");
      const closeQuickAdd = () => qaModal?.classList.add("hidden");
      const qaBtn = container.querySelector("#spQuickAddBtn");
      const qaEmptyBtn = container.querySelector("#spEmptyAddBtn");
      if (qaBtn) qaBtn.onclick = openQuickAdd;
      if (qaEmptyBtn) qaEmptyBtn.onclick = openQuickAdd;
      const qaClose = container.querySelector("#spQuickAddClose");
      const qaCancel = container.querySelector("#spQuickAddCancel");
      if (qaClose) qaClose.onclick = closeQuickAdd;
      if (qaCancel) qaCancel.onclick = closeQuickAdd;
      const qaForm = container.querySelector("#spQuickAddForm");
      if (qaForm) {
        qaForm.onsubmit = async (e) => {
          e.preventDefault();
          const saveBtn = container.querySelector("#spQuickAddSave");
          saveBtn.disabled = true;
          saveBtn.textContent = "⏳ সংরক্ষণ হচ্ছে...";
          try {
            const name = qaForm.elements.name.value.trim();
            if (!name) throw new Error("ছাত্রের নাম লিখুন।");
            const selectedClassId = qaForm.elements.classId ? qaForm.elements.classId.value.trim() : "";
            const typedClassName = qaForm.elements.className ? qaForm.elements.className.value.trim() : "";
            const resolvedCls = selectedClassId
              ? resolveClassDisplayName(selectedClassId, "", classNameById)
              : typedClassName;
            const rollVal = qaForm.elements.rollNo.value.trim();
            const phoneVal = qaForm.elements.guardianPhone.value.trim();
            const matchedClass = classesList.find((c) => c.id === selectedClassId);
            await addDoc(collection(db, "students"), {
              institutionId: session.institutionId,
              name,
              classId: selectedClassId || "",
              className: resolvedCls || "",
              department: matchedClass?.department || "",
              section: matchedClass?.section || "",
              rollNo: rollVal ? Number(rollVal) : null,
              guardianPhone: phoneVal,
              isDemo: false,
              isDeleted: false,
              status: "active",
              admissionDate: todayIso(),
              createdBy: session.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            closeQuickAdd();
            await loadAndRender();
          } catch (err) {
            alert(`ছাত্র যোগ হয়নি: ${err.message}`);
            saveBtn.disabled = false;
            saveBtn.textContent = "সংরক্ষণ করুন";
          }
        };
      }

      const modal = container.querySelector("#spDetailModal");
      const mClose = container.querySelector("#spModalClose");
      if (mClose) mClose.onclick = () => modal.classList.add("hidden");

      container.querySelectorAll("[data-detail-student]").forEach((btn) => {
        btn.onclick = () => {
          const item = rows.find((x) => x.student.id === btn.dataset.detailStudent);
          if (!item) return;
          container.querySelector("#spModalTitle").textContent = `${item.student.name || item.student.fullName || "ছাত্র"} — ${year}`;
          container.querySelector("#spModalBody").innerHTML = `
            <div style="margin-bottom:10px;font-size:0.88rem;color:var(--text-muted);">
              জমা: <strong>${toBn(item.ss.submittedDays)}/${toBn(item.ss.totalDays)} দিন</strong> • মিসড: <strong>${toBn(item.ss.missedDays)} দিন</strong> • মোট স্কোর: <strong>${toBn(item.ss.total, 2)}/১০০</strong>
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>তারিখ</th><th>বাবা</th><th>মা</th><th>ছেলে</th><th>নম্বর</th></tr></thead>
                <tbody>
                  ${item.sLogs.length === 0 ? `<tr><td colspan="5" style="text-align:center;">কোনো রিপোর্ট জমা হয়নি।</td></tr>` :
                    item.sLogs.map((l) => `<tr><td>${esc(l.date)}</td><td>${toBn(l.fatherCount ?? countTrue(l.father))}/৫</td><td>${toBn(l.motherCount ?? countTrue(l.mother))}/৫</td><td>${toBn(l.studentCount ?? countTrue(l.student))}/৫</td><td>${toBn(l.dayScore || 0, 3)}</td></tr>`).join("")}
                </tbody>
              </table>
            </div>
          `;
          modal.classList.remove("hidden");
        };
      });
    } catch (err) {
      container.innerHTML = `<div class="section-card"><div class="state-box error">রিপোর্ট লোড ব্যর্থ: ${esc(err.message)}</div></div>`;
    }
  }

  await loadAndRender();
}
