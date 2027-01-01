/**
 * Complete Teacher Panel UI (Phase 05)
 * Mobile-first Bengali Interface — fast attendance & marks entry, zero dead buttons, zero fake data.
 */
import {
  loadTeacherOverview,
  loadTeacherProfile,
  loadAssignedClasses,
  loadAssignedSubjects,
  loadClassStudents,
  loadTeacherRoutines,
  saveBatchAttendance,
  listAttendanceRecords,
  saveLessonRecord,
  listTeacherLessons,
  saveQuranRecord,
  listQuranRecords,
  loadTeacherExams,
  saveExamMarksBatch,
  submitTeacherOwnLeave,
  listTeacherLeaves,
  decideStudentLeaveAsTeacher,
  listTeacherMessages,
  sendTeacherMessage,
  requestTeacherProfileChange,
  saveTeacherSelfAttendance,
  loadTeacherSelfAttendance,
} from "./teacher.service.js";
import { exportRowsToCsv, printReportHtml } from "../admin/admin-crud.service.js";
import { showToast } from "../admin/admin-ui.js";
import { requestPasswordReset } from "../auth-service.js";
import { todayIsoDate, toBnNumber } from "../dashboard-service.js";

function esc(v) {
  return String(v ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function loading(c, title) {
  c.innerHTML = `<div class="page-head"><div><h1>${esc(title)}</h1></div></div><div class="section-card"><div class="state-box">⏳ লোড হচ্ছে...</div></div>`;
}

function fail(c, title, err) {
  c.innerHTML = `<div class="page-head"><div><h1>${esc(title)}</h1></div></div><div class="section-card"><div class="state-box error">ত্রুটি: ${esc(err?.message || "লোড করা যায়নি।")}</div></div>`;
}

export async function renderTeacherModule(container, key, session) {
  try {
    if (key === "dashboard") return await drawDashboard(container, session);
    if (key === "profile") return await drawProfile(container, session);
    if (key === "students") return await drawStudents(container, session);
    if (key === "attendance") return await drawAttendance(container, session);
    if (key === "self_attendance") return await drawSelfAttendance(container, session);
    if (key === "routines") return await drawRoutines(container, session);
    if (key === "lessons") return await drawLessons(container, session, "daily_report");
    if (key === "homework") return await drawLessons(container, session, "homework");
    if (key === "quran") return await drawQuran(container, session);
    if (key === "marks") return await drawMarks(container, session);
    if (key === "performance") return await drawPerformance(container, session);
    if (key === "leave") return await drawLeaves(container, session);
    if (key === "communication") return await drawCommunication(container, session);
    if (key === "reports") return await drawReports(container, session);
  } catch (err) {
    fail(container, "শিক্ষক প্যানেল", err);
  }
}

async function drawDashboard(c, s) {
  loading(c, "শিক্ষক ড্যাশবোর্ড");
  const d = await loadTeacherOverview(s);
  const p = d.profile || {};
  c.innerHTML = `
    <div class="page-head">
      <div>
        <h1>${esc(p.name || s.displayName || s.email)}</h1>
        <p>${esc(p.designation || "শিক্ষক")} • ${esc(p.department || "বিভাগ")} • ID: ${esc(p.teacherCode || s.uid.slice(0, 6))}</p>
      </div>
      <span class="role-pill">👨‍🏫 Assigned Class: ${toBnNumber(d.classes.length)}</span>
    </div>
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">নিজের ক্লাস</div><div class="kpi-value">${toBnNumber(d.classes.length)}</div><div class="kpi-sub">Assigned Classes</div></div>
      <div class="kpi-card gold"><div class="kpi-label">Assigned Subjects</div><div class="kpi-value">${toBnNumber(d.subjects.length)}</div><div class="kpi-sub">নির্ধারিত বিষয়</div></div>
      <div class="kpi-card"><div class="kpi-label">আজকের ক্লাস</div><div class="kpi-value">${toBnNumber(d.routines.length)}</div><div class="kpi-sub">রুটিন পিরিয়ড</div></div>
      <div class="kpi-card"><div class="kpi-label">উপস্থিত / অনুপস্থিত</div><div class="kpi-value">${toBnNumber(d.present)} / ${toBnNumber(d.absent)}</div><div class="kpi-sub">${todayIsoDate()}</div></div>
      <div class="kpi-card gold"><div class="kpi-label">Pending Attendance</div><div class="kpi-value">${toBnNumber(d.pendingAttendance)}</div><div class="kpi-sub">ক্লাস বাকি</div></div>
      <div class="kpi-card gold"><div class="kpi-label">Pending Marks Entry</div><div class="kpi-value">${toBnNumber(d.pendingMarksCount)}</div><div class="kpi-sub">চলমান পরীক্ষা</div></div>
      <div class="kpi-card"><div class="kpi-label">হিফজ/নাজেরা রেকর্ড</div><div class="kpi-value">${toBnNumber(d.quranCount)}</div><div class="kpi-sub">সর্বমোট অগ্রগতি</div></div>
    </div>
    <div class="panel-grid">
      <div class="section-card">
        <h3>সাম্প্রতিক পাঠ ও টিচিং রিপোর্ট</h3>
        ${d.lessons.length ? `<ul class="data-list">${d.lessons.map((l) => `<li><div><strong>${esc(l.title)}</strong><div style="font-size:0.8rem;color:var(--text-muted)">${esc(l.classId)} • ${esc(l.dueDate || "")}</div></div><span class="status-tag">${esc(l.type || "পাঠ")}</span></li>`).join("")}</ul>` : `<div class="state-box">কোনো পাঠ রিপোর্ট পাওয়া যায়নি।</div>`}
      </div>
      <div class="section-card">
        <h3>নোটিশ ও নোটিফিকেশন</h3>
        ${[...d.notices, ...d.notifications].length ? `<ul class="data-list">${[...d.notices, ...d.notifications].map((n) => `<li><div><strong>${esc(n.title || "বিজ্ঞপ্তি")}</strong><div style="font-size:0.8rem;color:var(--text-muted)">${esc(n.body || "")}</div></div><span class="status-tag gold">নোটিশ</span></li>`).join("")}</ul>` : `<div class="state-box">কোনো নোটিশ নেই।</div>`}
      </div>
    </div>
  `;
}

async function drawProfile(c, s) {
  loading(c, "আমার প্রোফাইল");
  const p = (await loadTeacherProfile(s)) || {};
  c.innerHTML = `
    <div class="page-head"><div><h1>আমার প্রোফাইল</h1><p>গুরুত্বপূর্ণ তথ্য পরিবর্তনের জন্য Admin অনুমোদন প্রয়োজন</p></div></div>
    <div class="section-card">
      <div class="table-wrap">
        <table><tbody>
          <tr><th>Teacher ID</th><td>${esc(p.teacherCode || "যুক্ত হয়নি")}</td></tr>
          <tr><th>নাম</th><td>${esc(p.name || s.displayName || "")}</td></tr>
          <tr><th>পদবি ও বিভাগ</th><td>${esc(p.designation || "")} • ${esc(p.department || "")}</td></tr>
          <tr><th>শিক্ষাগত যোগ্যতা</th><td>${esc(p.qualification || "")}</td></tr>
          <tr><th>মোবাইল ও ঠিকানা</th><td>${esc(p.phone || "")} • ${esc(p.address || "")}</td></tr>
          <tr><th>যোগদানের তারিখ</th><td>${esc(p.joinDate || "")}</td></tr>
          <tr><th>Assigned Class</th><td>${esc((s.assignedClassIds || p.assignedClassIds || []).join(", "))}</td></tr>
          <tr><th>বেতন (অনুমোদিত)</th><td>${p.baseSalary ? `৳ ${toBnNumber(p.baseSalary)}` : "প্রযোজ্য নয়"}</td></tr>
        </tbody></table>
      </div>
      <div style="margin-top:14px;display:flex;flex-wrap:wrap;gap:8px;">
        <button class="btn btn-outline btn-sm" id="tPwdResetBtn">পাসওয়ার্ড পরিবর্তন / রিসেট ইমেইল</button>
      </div>
      <form id="tProfileReqForm" style="margin-top:16px;">
        <div class="form-group"><label>তথ্য পরিবর্তনের আবেদন (Admin অনুমোদন)</label><textarea name="note" rows="2" placeholder="কোন তথ্য পরিবর্তন করতে চান লিখুন..." required></textarea></div>
        <button type="submit" class="btn btn-primary btn-sm" style="width:auto;">আবেদন পাঠান</button>
      </form>
    </div>
  `;
  document.getElementById("tPwdResetBtn").onclick = async () => {
    try { await requestPasswordReset(s.email); showToast("পাসওয়ার্ড রিসেট লিংক পাঠানো হয়েছে।"); } catch (e) { showToast(e.message, "error"); }
  };
  document.getElementById("tProfileReqForm").onsubmit = async (e) => {
    e.preventDefault();
    try { await requestTeacherProfileChange(s, e.target.note.value.trim()); showToast("পরিবর্তনের আবেদন Admin-এ পাঠানো হয়েছে।"); e.target.reset(); } catch (err) { showToast(err.message, "error"); }
  };
}

async function drawStudents(c, s) {
  loading(c, "শ্রেণি ও শিক্ষার্থী তালিকা");
  const classes = await loadAssignedClasses(s);
  const students = await loadClassStudents(s);
  c.innerHTML = `
    <div class="page-head"><div><h1>আমার শ্রেণি ও শিক্ষার্থী</h1><p>কেবল Assigned Class-এর অনুমোদিত তথ্য</p></div></div>
    <div class="section-card">
      <div class="table-toolbar">
        <select id="tClassFilter"><option value="">সকল Assigned Class</option>${classes.map((cl) => `<option value="${esc(cl.id)}">${esc(cl.name)} ${esc(cl.section || "")}</option>`).join("")}</select>
        <input id="tStudentSearch" type="search" placeholder="নাম / ID / রোল খুঁজুন..." />
      </div>
      <div id="tStudentTableWrap"></div>
    </div>
  `;
  function paint() {
    const cls = document.getElementById("tClassFilter").value;
    const q = document.getElementById("tStudentSearch").value.trim().toLowerCase();
    const list = students.filter((st) => (!cls || st.classId === cls) && (!q || JSON.stringify(st).toLowerCase().includes(q)));
    document.getElementById("tStudentTableWrap").innerHTML = list.length
      ? `<div class="table-wrap"><table><thead><tr><th>ID</th><th>নাম</th><th>শ্রেণি</th><th>রোল</th><th>অভিভাবক মোবাইল</th></tr></thead><tbody>${list.map((st) => `<tr><td>${esc(st.studentCode || st.id)}</td><td>${esc(st.name)}</td><td>${esc(st.classId)}</td><td>${toBnNumber(st.rollNo)}</td><td>${esc(st.guardianPhone || "")}</td></tr>`).join("")}</tbody></table></div>`
      : `<div class="state-box">কোনো শিক্ষার্থী পাওয়া যায়নি।</div>`;
  }
  document.getElementById("tClassFilter").onchange = paint;
  document.getElementById("tStudentSearch").oninput = paint;
  paint();
}

async function drawSelfAttendance(c, s) {
  loading(c, "নিজ হাজিরা");
  const rows = await loadTeacherSelfAttendance(s);
  const today = todayIsoDate();
  const todayRow = rows.find(r => r.date === today);
  c.innerHTML = `
    <div class="page-head"><div><h1>নিজ হাজিরা</h1><p>শিক্ষক নিজের আইডি থেকে প্রতিদিন একবার হাজিরা দিতে পারবেন। একই দিনের রেকর্ড পুনরায় দিলে সেটি আপডেট হবে।</p></div></div>
    <div class="section-card" style="margin-bottom:14px;">
      <form id="teacherSelfAttendanceForm" class="modal-form-grid">
        <div class="form-group"><label>তারিখ</label><input type="date" value="${today}" disabled /></div>
        <div class="form-group"><label>আজকের অবস্থা</label><select name="state"><option value="present" ${todayRow?.state === "present" ? "selected" : ""}>উপস্থিত</option><option value="late" ${todayRow?.state === "late" ? "selected" : ""}>বিলম্ব</option><option value="leave" ${todayRow?.state === "leave" ? "selected" : ""}>ছুটি</option></select></div>
        <div class="form-group" style="grid-column:1/-1"><label>মন্তব্য (ঐচ্ছিক)</label><input name="note" value="${esc(todayRow?.remarks || "")}" placeholder="প্রয়োজনে মন্তব্য লিখুন" /></div>
        <div class="modal-form-actions"><button type="submit" class="btn btn-primary btn-sm" style="width:auto;">${todayRow ? "আজকের হাজিরা আপডেট" : "আজকের হাজিরা দিন"}</button></div>
      </form>
    </div>
    <div class="section-card"><h3>নিজ হাজিরার ইতিহাস</h3>
      ${rows.length ? `<div class="table-wrap"><table><thead><tr><th>তারিখ</th><th>অবস্থা</th><th>মন্তব্য</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(r.date)}</td><td>${r.state === "present" ? "উপস্থিত" : r.state === "late" ? "বিলম্ব" : r.state === "leave" ? "ছুটি" : esc(r.state)}</td><td>${esc(r.remarks || "—")}</td></tr>`).join("")}</tbody></table></div>` : `<div class="state-box">এখনো কোনো হাজিরা দেওয়া হয়নি।</div>`}
    </div>`;
  document.getElementById("teacherSelfAttendanceForm").onsubmit = async e => {
    e.preventDefault();
    try { await saveTeacherSelfAttendance(s, e.target.state.value, e.target.note.value.trim()); showToast("নিজ হাজিরা সংরক্ষণ হয়েছে।"); await drawSelfAttendance(c,s); }
    catch(err) { showToast(err.message, "error"); }
  };
}

async function drawAttendance(c, s) {
  loading(c, "শিক্ষার্থী উপস্থিতি");
  const classes = await loadAssignedClasses(s);
  c.innerHTML = `
    <div class="page-head"><div><h1>দ্রুত শিক্ষার্থী উপস্থিতি</h1><p>একই তারিখ ও সেশনে Duplicate প্রতিরোধকৃত</p></div></div>
    <div class="section-card">
      <div class="table-toolbar">
        <select id="attClassSel">${classes.map((cl) => `<option value="${esc(cl.id)}">${esc(cl.name)} ${esc(cl.section || "")}</option>`).join("")}</select>
        <input id="attDate" type="date" value="${todayIsoDate()}" />
        <select id="attSession"><option value="morning">সকাল</option><option value="afternoon">দুপুর</option><option value="full_day">পূর্ণ দিন</option></select>
        <button class="btn btn-outline btn-sm" id="attLoadBtn">তালিকা লোড</button>
        <button class="btn btn-gold btn-sm" id="attAllPresentBtn">সবাই উপস্থিত</button>
      </div>
      <div id="attGrid"><div class="state-box">শ্রেণি নির্বাচন করে "তালিকা লোড" বাটনে ক্লিক করুন।</div></div>
    </div>
  `;
  let loadedStudents = [];
  document.getElementById("attLoadBtn").onclick = async () => {
    const classId = document.getElementById("attClassSel").value;
    if (!classId) return showToast("প্রথমে শ্রেণি নির্বাচন করুন।", "error");
    loadedStudents = await loadClassStudents(s, classId);
    if (!loadedStudents.length) {
      document.getElementById("attGrid").innerHTML = `<div class="state-box">এই শ্রেণিতে কোনো শিক্ষার্থী নেই।</div>`;
      return;
    }
    document.getElementById("attGrid").innerHTML = `
      <form id="attSaveForm">
        <div class="table-wrap"><table><thead><tr><th>রোল</th><th>নাম</th><th>অবস্থা</th><th>মন্তব্য</th></tr></thead>
          <tbody>
            ${loadedStudents.map((st, idx) => `
              <tr>
                <td>${toBnNumber(st.rollNo)}</td>
                <td>${esc(st.name)}</td>
                <td>
                  <select name="st_${idx}">
                    <option value="present">উপস্থিত</option>
                    <option value="absent">অনুপস্থিত</option>
                    <option value="late">বিলম্ব</option>
                    <option value="leave">ছুটি</option>
                  </select>
                </td>
                <td><input name="rm_${idx}" type="text" placeholder="মন্তব্য" style="padding:6px 8px;" /></td>
              </tr>`).join("")}
          </tbody>
        </table></div>
        <div style="margin-top:12px;text-align:right;"><button type="submit" class="btn btn-primary btn-sm" style="width:auto;">উপস্থিতি সংরক্ষণ করুন</button></div>
      </form>
    `;
    document.getElementById("attSaveForm").onsubmit = async (e) => {
      e.preventDefault();
      if (!confirm("আপনি কি নিশ্চিতভাবে এই উপস্থিতি সংরক্ষণ করতে চান?")) return;
      const f = e.target;
      const entries = loadedStudents.map((st, idx) => ({
        studentId: st.id,
        studentName: st.name,
        state: f[`st_${idx}`].value,
        remarks: f[`rm_${idx}`].value.trim(),
      }));
      try {
        const count = await saveBatchAttendance(s, {
          classId,
          date: document.getElementById("attDate").value,
          sessionName: document.getElementById("attSession").value,
          entries,
        });
        showToast(`${toBnNumber(count)} জন শিক্ষার্থীর উপস্থিতি সংরক্ষিত হয়েছে।`);
      } catch (err) {
        showToast(err.message, "error");
      }
    };
  };
  document.getElementById("attAllPresentBtn").onclick = () => {
    document.querySelectorAll("#attSaveForm select").forEach((sel) => (sel.value = "present"));
  };
}

async function drawRoutines(c, s) {
  loading(c, "ক্লাস রুটিন");
  const [allRows, profile] = await Promise.all([loadTeacherRoutines(s), loadTeacherProfile(s)]);
  const department = String(profile?.department || "").trim();
  const normalizeDepartment = value => String(value || "").replace(/\s*বিভাগ\s*/g, "").trim();
  const rows = department ? allRows.filter(r => !r.department || normalizeDepartment(r.department) === normalizeDepartment(department)) : allRows;
  c.innerHTML = `
    <div class="page-head"><div><h1>আমার ক্লাস রুটিন (Read-only)</h1><p>${department ? `বিভাগ: ${esc(department)} • ` : ""}রুটিন পরিবর্তন কেবল Admin করতে পারবেন। কিতাব ও মক্তব বিভাগের রুটিন পৃথক।</p></div></div>
    <div class="section-card">
      ${rows.length ? `<div class="table-wrap"><table><thead><tr><th>বিভাগ</th><th>বার</th><th>পিরিয়ড</th><th>সময়</th><th>শ্রেণি</th><th>বিষয়</th><th>কক্ষ</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.department || department || "—")}</td><td>${esc(r.dayOfWeek)}</td><td>${toBnNumber(r.periodNo)}</td><td>${esc(r.startTime)} - ${esc(r.endTime)}</td><td>${esc(r.classId)}</td><td>${esc(r.subjectId)}</td><td>${esc(r.roomNo)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="state-box">এই বিভাগের জন্য কোনো রুটিন পাওয়া যায়নি।</div>`}
    </div>
  `;
}

async function drawLessons(c, s, defaultType) {
  const isHw = defaultType === "homework";
  loading(c, isHw ? "হোমওয়ার্ক ব্যবস্থাপনা" : "পাঠ পরিকল্পনা ও টিচিং রিপোর্ট");
  const rows = await listTeacherLessons(s, isHw ? "homework" : "");
  c.innerHTML = `
    <div class="page-head"><div><h1>${isHw ? "হোমওয়ার্ক ব্যবস্থাপনা" : "Lesson Plan ও Daily Teaching Report"}</h1></div></div>
    <div class="section-card" style="margin-bottom:14px;">
      <form id="tLessonForm" class="modal-form-grid">
        <div class="form-group"><label>শ্রেণি ID</label><input name="classId" required /></div>
        <div class="form-group"><label>বিষয় ID</label><input name="subjectId" required /></div>
        <div class="form-group"><label>তারিখ / জমার শেষ দিন</label><input name="dueDate" type="date" value="${todayIsoDate()}" required /></div>
        <div class="form-group"><label>ধরন</label><select name="type"><option value="daily_report" ${!isHw ? "selected" : ""}>Daily Teaching Report</option><option value="lesson_plan">Lesson Plan</option><option value="homework" ${isHw ? "selected" : ""}>Homework</option></select></div>
        <div class="form-group"><label>শিরোনাম / Topic</label><input name="title" required /></div>
        <div class="form-group"><label>বইয়ের নাম ও পৃষ্ঠা</label><input name="bookRef" /></div>
        <div class="form-group"><label>সম্পন্ন পাঠ</label><input name="completedLesson" /></div>
        <div class="form-group"><label>বাকি পাঠ</label><input name="remainingLesson" /></div>
        <div class="form-group" style="grid-column:1/-1;"><label>নির্দেশনা / মন্তব্য</label><textarea name="content" rows="2"></textarea></div>
        <div class="modal-form-actions"><button type="submit" class="btn btn-primary btn-sm" style="width:auto;">সংরক্ষণ করুন</button></div>
      </form>
    </div>
    <div class="section-card">
      ${rows.length ? `<ul class="data-list">${rows.map((l) => `<li><div><strong>${esc(l.title)}</strong><div style="font-size:0.8rem;color:var(--text-muted)">${esc(l.classId)} • ${esc(l.subjectId)} • ${esc(l.dueDate || "")}</div></div><span class="status-tag">${esc(l.type)}</span></li>`).join("")}</ul>` : `<div class="state-box">কোনো রেকর্ড পাওয়া যায়নি।</div>`}
    </div>
  `;
  document.getElementById("tLessonForm").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await saveLessonRecord(s, {
        classId: f.classId.value.trim(),
        subjectId: f.subjectId.value.trim(),
        dueDate: f.dueDate.value,
        type: f.type.value,
        title: f.title.value.trim(),
        bookRef: f.bookRef.value.trim(),
        completedLesson: f.completedLesson.value.trim(),
        remainingLesson: f.remainingLesson.value.trim(),
        content: f.content.value.trim(),
      });
      showToast("সফলভাবে সংরক্ষিত হয়েছে (Admin ও Guardian-এ দৃশ্যমান)।");
      drawLessons(c, s, defaultType);
    } catch (err) { showToast(err.message, "error"); }
  };
}

async function drawQuran(c, s) {
  loading(c, "কুরআন, হিফজ ও নাজেরা ব্যবস্থাপনা");
  const rows = await listQuranRecords(s);
  c.innerHTML = `
    <div class="page-head"><div><h1>কুরআন, হিফজ ও নাজেরা ট্র্যাকিং</h1></div></div>
    <div class="section-card" style="margin-bottom:14px;">
      <form id="tQuranForm" class="modal-form-grid">
        <div class="form-group"><label>শিক্ষার্থী ID</label><input name="studentId" required /></div>
        <div class="form-group"><label>শ্রেণি ID</label><input name="classId" required /></div>
        <div class="form-group"><label>ধারা</label><select name="track"><option value="hifz">হিফজ</option><option value="nazera">নাজেরা</option><option value="noorani">নূরানী কায়দা</option><option value="tajweed">তাজবীদ</option><option value="tilawat">তিলাওয়াত</option></select></div>
        <div class="form-group"><label>তারিখ</label><input name="date" type="date" value="${todayIsoDate()}" required /></div>
        <div class="form-group"><label>সবক / সূরা ও আয়াত</label><input name="sabak" /></div>
        <div class="form-group"><label>সবক পারা / পৃষ্ঠা</label><input name="sabakPara" /></div>
        <div class="form-group"><label>আমুখতা / পুনরাবৃত্তি</label><input name="amukhta" /></div>
        <div class="form-group"><label>ভুলের সংখ্যা</label><input name="mistakeCount" type="number" min="0" value="0" /></div>
        <div class="form-group"><label>মূল্যায়ন</label><select name="teacherRating"><option value="excellent">উত্তম</option><option value="good">ভালো</option><option value="needs_focus">মনোযোগ প্রয়োজন</option></select></div>
        <div class="form-group"><label>মন্তব্য</label><input name="note" /></div>
        <div class="modal-form-actions"><button type="submit" class="btn btn-primary btn-sm" style="width:auto;">অগ্রগতি সংরক্ষণ</button></div>
      </form>
    </div>
    <div class="section-card">
      ${rows.length ? `<div class="table-wrap"><table><thead><tr><th>শিক্ষার্থী</th><th>ধারা</th><th>তারিখ</th><th>সবক/সূরা</th><th>ভুল</th><th>মূল্যায়ন</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.studentId)}</td><td>${esc(r.track)}</td><td>${esc(r.date)}</td><td>${esc(r.sabak || "")}</td><td>${toBnNumber(r.mistakeCount || 0)}</td><td>${esc(r.teacherRating || "")}</td></tr>`).join("")}</tbody></table></div>` : `<div class="state-box">কোনো কুরআন অগ্রগতি রেকর্ড নেই।</div>`}
    </div>
  `;
  document.getElementById("tQuranForm").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await saveQuranRecord(s, {
        studentId: f.studentId.value.trim(),
        classId: f.classId.value.trim(),
        track: f.track.value,
        date: f.date.value,
        sabak: f.sabak.value.trim(),
        sabakPara: f.sabakPara.value.trim(),
        amukhta: f.amukhta.value.trim(),
        mistakeCount: Number(f.mistakeCount.value || 0),
        teacherRating: f.teacherRating.value,
        note: f.note.value.trim(),
      });
      showToast("কুরআন/হিফজ অগ্রগতি সংরক্ষিত হয়েছে।");
      drawQuran(c, s);
    } catch (err) { showToast(err.message, "error"); }
  };
}

async function drawMarks(c, s) {
  loading(c, "পরীক্ষার নম্বর এন্ট্রি");
  const exams = await loadTeacherExams(s);
  const classes = await loadAssignedClasses(s);
  c.innerHTML = `
    <div class="page-head"><div><h1>পরীক্ষার নম্বর এন্ট্রি</h1><p>পূর্ণমানের বেশি নম্বর গ্রহণ করা হবে না • প্রকাশের আগে Admin অনুমোদন বাধ্যতামূলক</p></div></div>
    <div class="section-card">
      <div class="table-toolbar">
        <select id="mkExam">${exams.map((ex) => `<option value="${esc(ex.id)}" data-full="${ex.fullMarks || 100}" data-pass="${ex.passMarks || 40}">${esc(ex.title)} (${ex.fullMarks || 100})</option>`).join("")}</select>
        <select id="mkClass">${classes.map((cl) => `<option value="${esc(cl.id)}">${esc(cl.name)}</option>`).join("")}</select>
        <input id="mkSubject" placeholder="Subject ID" style="max-width:140px;" />
        <button class="btn btn-outline btn-sm" id="mkLoadBtn">ছাত্র লোড</button>
      </div>
      <div id="mkWrap"><div class="state-box">পরীক্ষা, শ্রেণি ও Subject ID দিয়ে "ছাত্র লোড" করুন।</div></div>
    </div>
  `;
  document.getElementById("mkLoadBtn").onclick = async () => {
    const examSel = document.getElementById("mkExam");
    const examId = examSel.value;
    const opt = examSel.options[examSel.selectedIndex];
    const fullMarks = Number(opt?.dataset.full || 100);
    const passMarks = Number(opt?.dataset.pass || 40);
    const classId = document.getElementById("mkClass").value;
    const subjectId = document.getElementById("mkSubject").value.trim();
    if (!examId || !classId || !subjectId) return showToast("পরীক্ষা, শ্রেণি ও Subject ID পূরণ করুন।", "error");
    const students = await loadClassStudents(s, classId);
    if (!students.length) return (document.getElementById("mkWrap").innerHTML = `<div class="state-box">কোনো শিক্ষার্থী নেই।</div>`);

    document.getElementById("mkWrap").innerHTML = `
      <form id="mkForm">
        <div class="table-wrap"><table><thead><tr><th>রোল</th><th>নাম</th><th>লিখিত</th><th>মৌখিক</th><th>ব্যবহারিক</th></tr></thead>
          <tbody>${students.map((st, i) => `<tr><td>${toBnNumber(st.rollNo)}</td><td>${esc(st.name)}</td><td><input name="w_${i}" type="number" min="0" max="${fullMarks}" value="0" style="width:76px;" /></td><td><input name="o_${i}" type="number" min="0" max="${fullMarks}" value="0" style="width:76px;" /></td><td><input name="p_${i}" type="number" min="0" max="${fullMarks}" value="0" style="width:76px;" /></td></tr>`).join("")}</tbody>
        </table></div>
        <div style="margin-top:12px;display:flex;gap:8px;justify-content:flex-end;">
          <button type="button" class="btn btn-outline btn-sm" id="mkDraftBtn">Draft সংরক্ষণ</button>
          <button type="submit" class="btn btn-primary btn-sm" style="width:auto;">Admin অনুমোদনে Submit</button>
        </div>
      </form>
    `;
    const save = async (mode) => {
      const f = document.getElementById("mkForm");
      const entries = students.map((st, i) => ({
        studentId: st.id,
        studentName: st.name,
        written: Number(f[`w_${i}`].value || 0),
        oral: Number(f[`o_${i}`].value || 0),
        practical: Number(f[`p_${i}`].value || 0),
      }));
      try {
        await saveExamMarksBatch(s, { examId, classId, subjectId, fullMarks, passMarks, entries, mode });
        showToast(mode === "submitted" ? "নম্বর Admin অনুমোদনের জন্য পাঠানো হয়েছে।" : "Draft সংরক্ষিত হয়েছে।");
      } catch (err) { showToast(err.message, "error"); }
    };
    document.getElementById("mkDraftBtn").onclick = () => save("draft");
    document.getElementById("mkForm").onsubmit = (e) => { e.preventDefault(); save("submitted"); };
  };
}

async function drawPerformance(c, s) {
  loading(c, "শিক্ষার্থীর পারফরম্যান্স");
  const [students, quran] = await Promise.all([loadClassStudents(s), listQuranRecords(s)]);
  const weakIds = new Set(quran.filter((q) => q.teacherRating === "needs_focus").map((q) => q.studentId));
  c.innerHTML = `
    <div class="page-head"><div><h1>শিক্ষার্থী পারফরম্যান্স ও দুর্বল শিক্ষার্থী শনাক্তকরণ</h1></div></div>
    <div class="section-card">
      ${students.length ? `<div class="table-wrap"><table><thead><tr><th>নাম</th><th>শ্রেণি</th><th>রোল</th><th>মূল্যায়ন স্ট্যাটাস</th></tr></thead><tbody>${students.map((st) => `<tr><td>${esc(st.name)}</td><td>${esc(st.classId)}</td><td>${toBnNumber(st.rollNo)}</td><td>${weakIds.has(st.id) ? `<span class="status-tag danger">মনোযোগ প্রয়োজন</span>` : `<span class="status-tag">স্বাভাবিক</span>`}</td></tr>`).join("")}</tbody></table></div>` : `<div class="state-box">কোনো শিক্ষার্থী পাওয়া যায়নি।</div>`}
    </div>
  `;
}

async function drawLeaves(c, s) {
  loading(c, "ছুটির আবেদন ও অনুমোদন");
  const { myLeaves, studentPending } = await listTeacherLeaves(s);
  c.innerHTML = `
    <div class="page-head"><div><h1>ছুটির আবেদন</h1></div></div>
    <div class="section-card" style="margin-bottom:14px;">
      <h3>নিজের ছুটির আবেদন</h3>
      <form id="tOwnLeaveForm" class="modal-form-grid">
        <div class="form-group"><label>ছুটির ধরন</label><select name="leaveType"><option>নৈমিত্তিক</option><option>চিকিৎসা</option><option>জরুরি</option></select></div>
        <div class="form-group"><label>শুরুর তারিখ</label><input name="outDate" type="date" required /></div>
        <div class="form-group"><label>শেষ তারিখ</label><input name="returnDate" type="date" required /></div>
        <div class="form-group"><label>কারণ</label><input name="reason" required /></div>
        <div class="modal-form-actions"><button type="submit" class="btn btn-primary btn-sm" style="width:auto;">আবেদন পাঠান</button></div>
      </form>
    </div>
    <div class="panel-grid">
      <div class="section-card">
        <h3>অভিভাবকের পাঠানো অপেক্ষমাণ আবেদন</h3>
        ${studentPending.length ? `<ul class="data-list">${studentPending.map((l) => `<li><div><strong>${esc(l.studentName)}</strong><div style="font-size:0.8rem;color:var(--text-muted)">${esc(l.outDate)} → ${esc(l.returnDate)} • ${esc(l.reason)}</div></div><div style="display:flex;gap:4px;"><button class="btn btn-primary btn-sm" style="width:auto;" data-slv="${esc(l.id)}" data-ok="1">মঞ্জুর</button><button class="btn btn-outline btn-sm" data-slv="${esc(l.id)}" data-ok="0">বাতিল</button></div></li>`).join("")}</ul>` : `<div class="state-box">কোনো অপেক্ষমাণ শিক্ষার্থী ছুটি নেই।</div>`}
      </div>
      <div class="section-card">
        <h3>আমার ছুটির ইতিহাস</h3>
        ${myLeaves.length ? `<ul class="data-list">${myLeaves.map((l) => `<li><div><strong>${esc(l.outDate)} → ${esc(l.returnDate)}</strong><div style="font-size:0.8rem;color:var(--text-muted)">${esc(l.reason)}</div></div><span class="status-tag gold">${esc(l.status)}</span></li>`).join("")}</ul>` : `<div class="state-box">কোনো আবেদন ইতিহাস নেই।</div>`}
      </div>
    </div>
  `;
  document.getElementById("tOwnLeaveForm").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try { await submitTeacherOwnLeave(s, { leaveType: f.leaveType.value, outDate: f.outDate.value, returnDate: f.returnDate.value, reason: f.reason.value.trim() }); showToast("ছুটির আবেদন পাঠানো হয়েছে।"); drawLeaves(c, s); } catch (err) { showToast(err.message, "error"); }
  };
  c.querySelectorAll("[data-slv]").forEach((b) => {
    b.onclick = async () => {
      try { await decideStudentLeaveAsTeacher(s, b.dataset.slv, b.dataset.ok === "1"); showToast("সিদ্ধান্ত সংরক্ষিত হয়েছে।"); drawLeaves(c, s); } catch (err) { showToast(err.message, "error"); }
    };
  });
}

async function drawCommunication(c, s) {
  loading(c, "যোগাযোগ ও বার্তা");
  const msgs = await listTeacherMessages(s);
  c.innerHTML = `
    <div class="page-head"><div><h1>Admin ও অভিভাবকের সঙ্গে যোগাযোগ</h1></div></div>
    <div class="section-card" style="margin-bottom:14px;">
      <form id="tMsgForm" class="modal-form-grid">
        <div class="form-group"><label>প্রাপক</label><select name="targetRole"><option value="admin">Admin</option><option value="guardian">Guardian</option><option value="mushref">Mushrif</option></select></div>
        <div class="form-group"><label>বিষয়</label><input name="subject" required /></div>
        <div class="form-group"><label>শিক্ষার্থী ID (ঐচ্ছিক)</label><input name="studentId" /></div>
        <div class="form-group" style="grid-column:1/-1;"><label>বার্তা</label><textarea name="details" rows="2" required></textarea></div>
        <div class="modal-form-actions"><button type="submit" class="btn btn-primary btn-sm" style="width:auto;">বার্তা পাঠান</button></div>
      </form>
    </div>
    <div class="section-card">
      ${msgs.length ? `<ul class="data-list">${msgs.map((m) => `<li><div><strong>${esc(m.subject)}</strong><div style="font-size:0.82rem;color:var(--text-muted)">${esc(m.details)}</div></div><span class="status-tag">${esc(m.status)}</span></li>`).join("")}</ul>` : `<div class="state-box">কোনো বার্তা ইতিহাস নেই।</div>`}
    </div>
  `;
  document.getElementById("tMsgForm").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try { await sendTeacherMessage(s, { targetRole: f.targetRole.value, subject: f.subject.value.trim(), details: f.details.value.trim(), studentId: f.studentId.value.trim() }); showToast("বার্তা পাঠানো হয়েছে।"); drawCommunication(c, s); } catch (err) { showToast(err.message, "error"); }
  };
}

async function drawReports(c, s) {
  const reports = [
    { id: "daily_att", label: "Daily Attendance Report", fn: () => listAttendanceRecords(s, "", todayIsoDate()) },
    { id: "monthly_att", label: "Monthly Attendance Report", fn: () => listAttendanceRecords(s) },
    { id: "class_students", label: "Class-wise Student Report", fn: () => loadClassStudents(s) },
    { id: "lesson_rep", label: "Lesson Completion Report", fn: () => listTeacherLessons(s) },
    { id: "hifz_rep", label: "Hifz Progress Report", fn: () => listQuranRecords(s, "hifz") },
    { id: "nazera_rep", label: "Nazera Progress Report", fn: () => listQuranRecords(s, "nazera") },
    { id: "teaching_rep", label: "Daily Teaching Report", fn: () => listTeacherLessons(s, "daily_report") },
  ];
  c.innerHTML = `
    <div class="page-head"><div><h1>শিক্ষক রিপোর্ট সমূহ</h1><p>Excel/CSV ও PDF/Print</p></div></div>
    <div class="kpi-grid">
      ${reports.map((r) => `<div class="kpi-card"><div class="kpi-label">${esc(r.label)}</div><div style="margin-top:10px;display:flex;gap:6px;"><button class="btn btn-outline btn-sm" data-tc="${r.id}">CSV</button><button class="btn btn-gold btn-sm" data-tp="${r.id}">PDF/Print</button></div></div>`).join("")}
    </div>
  `;
  reports.forEach((r) => {
    c.querySelector(`[data-tc="${r.id}"]`).onclick = async () => {
      const rows = await r.fn();
      if (!rows.length) return showToast("কোনো ডেটা নেই।", "error");
      exportRowsToCsv(r.id, rows);
    };
    c.querySelector(`[data-tp="${r.id}"]`).onclick = async () => {
      const rows = await r.fn();
      if (!rows.length) return showToast("কোনো ডেটা নেই।", "error");
      const headers = Object.keys(rows[0]).filter((k) => !["createdAt", "updatedAt", "institutionId"].includes(k)).slice(0, 6);
      printReportHtml(r.label, headers, rows);
    };
  });
}
