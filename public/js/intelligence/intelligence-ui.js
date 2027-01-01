/**
 * PHASE 14 — Advanced Automation, Smart Reports, Analytics & Rule-Based ERP Assistant UI
 * Theme: Emerald Green (#0b6e4f), White & Gold (#c9972c)
 * Zero fake data, zero dead buttons, strict permission enforcement.
 */
import {
  AUTOMATION_TEMPLATES,
  REPORT_MODULES,
  formatTaka,
  todayISO,
  listAutomations,
  createAutomationRule,
  toggleAutomationStatus,
  triggerAutomationViaCloudFunction,
  listAutomationExecutions,
  listAutomationErrors,
  runSmartReport,
  saveReportConfig,
  exportReportToCsv,
  fetchRealAnalytics,
  askRuleBasedAssistant,
} from "./automation.service.js";

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderSvgBarChart(entries, barColor = "#0b6e4f") {
  if (!entries.length) {
    return `<p style="color:#6b7280;font-size:0.9rem;">Firestore-এ এখনো পর্যাপ্ত বাস্তব ডেটা নেই।</p>`;
  }
  const maxVal = Math.max(...entries.map(([, v]) => Number(v) || 0), 1);
  const rowsHtml = entries.map(([label, value]) => {
    const num = Number(value) || 0;
    const pct = Math.max(2, Math.round((num / maxVal) * 100));
    return `
      <div style="margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;font-size:0.85rem;margin-bottom:2px;">
          <span>${esc(label)}</span><strong>${esc(num)}</strong>
        </div>
        <div style="background:#e5e7eb;border-radius:6px;height:12px;overflow:hidden;">
          <div style="background:${barColor};width:${pct}%;height:100%;border-radius:6px;"></div>
        </div>
      </div>`;
  }).join("");
  return `<div style="margin-top:8px;">${rowsHtml}</div>`;
}

export async function renderIntelligencePanel(container, session) {
  const isAuthorizedAdmin = ["developer", "super_admin", "admin"].includes(session.role);
  if (!isAuthorizedAdmin) {
    container.innerHTML = `
      <div class="card" style="border-left:4px solid #dc2626;padding:18px;">
        <h3>প্রবেশাধিকার সংরক্ষিত</h3>
        <p>Automation Engine, Monitoring ও Admin Intelligence প্যানেল কেবল অনুমোদিত Admin বা Super Admin ব্যবহার করতে পারবেন।</p>
      </div>`;
    return;
  }

  let activeTab = "automation";
  let lastReportResult = null;
  const chatHistory = [
    {
      sender: "assistant",
      text: "স্বাগতম! আমি Rule-based ERP Assistant (কোনো বাহ্যিক AI সংযুক্ত নয়)। আপনি উপস্থিতি, বকেয়া, Pending Marks, আবাসিক ছুটি বা Pending Workflow সম্পর্কে প্রশ্ন করতে পারেন।",
    },
  ];

  container.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:16px;">
      <div>
        <h2 style="margin:0;color:#0b6e4f;">Automation, Smart Reports &amp; ERP Assistant (PHASE 14)</h2>
        <p style="margin:4px 0 0;color:#4b5563;font-size:0.9rem;">বিদ্যমান Firebase Backend ও Role Permission অনুসারে পরিচালিত — কোনো Fake Data বা অটো-পেমেন্ট নেই।</p>
      </div>
      <span style="background:#fef3c7;color:#92400e;border:1px solid #c9972c;border-radius:999px;padding:4px 12px;font-size:0.8rem;font-weight:600;">
        Rule-based Assistant (External AI: Off)
      </span>
    </div>

    <div id="p14-tabs" style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px;">
      <button class="btn p14-tab" data-tab="automation">⚙️ Automation Engine</button>
      <button class="btn p14-tab" data-tab="monitoring">📡 Monitoring</button>
      <button class="btn p14-tab" data-tab="reports">📑 Smart Report Builder</button>
      <button class="btn p14-tab" data-tab="analytics">📊 Smart Analytics</button>
      <button class="btn p14-tab" data-tab="assistant">💬 ERP Assistant</button>
    </div>

    <div id="p14-status" style="margin-bottom:12px;"></div>
    <div id="p14-body"></div>
  `;

  const statusBox = container.querySelector("#p14-status");
  const bodyBox = container.querySelector("#p14-body");

  function setStatus(msg, type = "info") {
    const bg = type === "error" ? "#fee2e2" : type === "success" ? "#dcfce7" : "#e0f2fe";
    const fg = type === "error" ? "#991b1b" : type === "success" ? "#166534" : "#075985";
    statusBox.innerHTML = msg
      ? `<div style="background:${bg};color:${fg};padding:10px 14px;border-radius:8px;font-size:0.9rem;">${esc(msg)}</div>`
      : "";
  }

  function highlightTabs() {
    container.querySelectorAll(".p14-tab").forEach((btn) => {
      const isAct = btn.dataset.tab === activeTab;
      btn.style.background = isAct ? "#0b6e4f" : "#ffffff";
      btn.style.color = isAct ? "#ffffff" : "#0b6e4f";
      btn.style.border = "1px solid #0b6e4f";
    });
  }

  async function renderAutomationTab() {
    bodyBox.innerHTML = `<p>Automation তালিকা লোড হচ্ছে...</p>`;
    let rules = [];
    try {
      rules = await listAutomations(session.institutionId, 100);
    } catch (err) {
      setStatus(`Automation লোড ব্যর্থ: ${err.message}`, "error");
    }

    const templateOptions = AUTOMATION_TEMPLATES.map(
      (t) => `<option value="${esc(t.id)}">[${esc(t.category)}] ${esc(t.name)}${t.requiresApproval ? " (Approval Required)" : ""}</option>`
    ).join("");

    const rowsHtml = rules.length === 0
      ? `<tr><td colspan="6" style="text-align:center;color:#6b7280;padding:16px;">কোনো Automation Rule এখনো তৈরি করা হয়নি।</td></tr>`
      : rules.map((r) => `
        <tr>
          <td><strong>${esc(r.name)}</strong><br><small style="color:#6b7280;">${esc(r.triggerEvent)} • ${esc(r.category)}</small></td>
          <td>${esc(r.targetPanel)} / ${esc(r.assignedRole)}</td>
          <td>${esc(r.schedule)}</td>
          <td><span style="padding:2px 8px;border-radius:12px;font-size:0.78rem;background:${r.status === "active" ? "#dcfce7" : "#f3f4f6"};color:${r.status === "active" ? "#166534" : "#374151"};">${esc(r.status)}</span></td>
          <td>${esc(r.executionCount || 0)}</td>
          <td style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn p14-toggle" data-id="${esc(r.id)}" data-status="${esc(r.status)}">${r.status === "active" ? "Pause" : "Activate"}</button>
            <button class="btn p14-run" data-id="${esc(r.id)}">Run (Safe)</button>
          </td>
        </tr>`).join("");

    bodyBox.innerHTML = `
      <div class="card" style="margin-bottom:16px;padding:16px;">
        <h3 style="margin-top:0;">নতুন Automation তৈরি করুন (অনুমোদিত Template)</h3>
        <form id="p14-auto-form" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;">
          <label>Template
            <select id="p14-template" class="input" required>${templateOptions}</select>
          </label>
          <label>Automation Name
            <input id="p14-name" class="input" placeholder="ঐচ্ছিক কাস্টম নাম" />
          </label>
          <label>Schedule
            <select id="p14-schedule" class="input">
              <option value="event">Event-based</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
          </label>
          <label>Condition (বর্ণনা)
            <input id="p14-cond" class="input" placeholder="যেমন: অনুপস্থিত >= 3 দিন" />
          </label>
          <div style="display:flex;align-items:flex-end;">
            <button type="submit" class="btn" style="background:#0b6e4f;color:#fff;">Automation সংরক্ষণ করুন</button>
          </div>
        </form>
        <p style="font-size:0.8rem;color:#6b7280;margin-top:8px;">* নিরাপত্তা নীতি: কোনো Automation নিজে থেকে অর্থ স্থানান্তর, Payment Success বা অনুমোদন ছাড়া Result Publish করতে পারবে না। Duplicate Trigger প্রতিরোধে Idempotency Key সক্রিয় থাকে।</p>
      </div>

      <div class="card" style="padding:16px;overflow-x:auto;">
        <h3 style="margin-top:0;">সক্রিয় ও সংরক্ষিত Automations (${rules.length})</h3>
        <table class="table" style="width:100%;border-collapse:collapse;">
          <thead>
            <tr><th>নাম ও Trigger</th><th>Target / Role</th><th>Schedule</th><th>Status</th><th>Executions</th><th>Action</th></tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;

    bodyBox.querySelector("#p14-auto-form").onsubmit = async (e) => {
      e.preventDefault();
      try {
        await createAutomationRule(session, {
          templateId: bodyBox.querySelector("#p14-template").value,
          name: bodyBox.querySelector("#p14-name").value,
          schedule: bodyBox.querySelector("#p14-schedule").value,
          conditions: bodyBox.querySelector("#p14-cond").value,
        });
        setStatus("নতুন Automation Rule সফলভাবে সংরক্ষিত হয়েছে।", "success");
        renderAutomationTab();
      } catch (err) {
        setStatus(`সংরক্ষণ ব্যর্থ: ${err.message}`, "error");
      }
    };

    bodyBox.querySelectorAll(".p14-toggle").forEach((btn) => {
      btn.onclick = async () => {
        const next = btn.dataset.status === "active" ? "inactive" : "active";
        try {
          await toggleAutomationStatus(session, btn.dataset.id, next);
          setStatus(`Automation স্ট্যাটাস '${next}' করা হয়েছে।`, "success");
          renderAutomationTab();
        } catch (err) {
          setStatus(`স্ট্যাটাস আপডেট ব্যর্থ: ${err.message}`, "error");
        }
      };
    });

    bodyBox.querySelectorAll(".p14-run").forEach((btn) => {
      btn.onclick = async () => {
        try {
          const res = await triggerAutomationViaCloudFunction(btn.dataset.id, todayISO(), "manual");
          setStatus(`Cloud Function উত্তর: ${res?.status || "completed"} (${res?.message || "Duplicate-safe"})`, "success");
          renderAutomationTab();
        } catch (err) {
          setStatus(`Automation রান করতে Cloud Function সংযোগ প্রয়োজন (লাইভ ডিপ্লয়মেন্টে পরীক্ষা করুন): ${err.message}`, "error");
        }
      };
    });
  }

  async function renderMonitoringTab() {
    bodyBox.innerHTML = `<p>Monitoring তথ্য লোড হচ্ছে...</p>`;
    let rules = [];
    let execs = [];
    let errors = [];
    try {
      [rules, execs, errors] = await Promise.all([
        listAutomations(session.institutionId, 100),
        listAutomationExecutions(session.institutionId, 50),
        listAutomationErrors(session.institutionId, 50),
      ]);
    } catch (err) {
      setStatus(`Monitoring ডেটা লোড ব্যর্থ: ${err.message}`, "error");
    }

    const totalAuto = rules.length;
    const activeAuto = rules.filter((r) => r.status === "active").length;
    const successCount = execs.filter((e) => e.status === "success").length;
    const failedCount = execs.filter((e) => e.status === "failed").length;
    const pendingCount = execs.filter((e) => e.status === "pending").length;
    const lastExec = execs[0]?.executedAt?.toDate ? execs[0].executedAt.toDate().toLocaleString() : "এখনো হয়নি";

    bodyBox.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-bottom:16px;">
        <div class="card" style="padding:14px;"><small>Total Automations</small><h3 style="margin:4px 0 0;color:#0b6e4f;">${totalAuto}</h3></div>
        <div class="card" style="padding:14px;"><small>Active Automations</small><h3 style="margin:4px 0 0;color:#0b6e4f;">${activeAuto}</h3></div>
        <div class="card" style="padding:14px;"><small>Successful Runs</small><h3 style="margin:4px 0 0;color:#166534;">${successCount}</h3></div>
        <div class="card" style="padding:14px;"><small>Failed Runs</small><h3 style="margin:4px 0 0;color:#dc2626;">${failedCount}</h3></div>
        <div class="card" style="padding:14px;"><small>Pending Jobs</small><h3 style="margin:4px 0 0;color:#b45309;">${pendingCount}</h3></div>
        <div class="card" style="padding:14px;"><small>Last Execution</small><div style="font-weight:600;font-size:0.85rem;margin-top:4px;">${esc(lastExec)}</div></div>
      </div>

      <div class="card" style="padding:16px;margin-bottom:16px;overflow-x:auto;">
        <h3 style="margin-top:0;">Execution History (সর্বশেষ ৫০)</h3>
        <table class="table" style="width:100%;">
          <thead><tr><th>Idempotency Key</th><th>Action</th><th>Status</th><th>Message</th><th>Retry</th></tr></thead>
          <tbody>
            ${execs.length === 0 ? `<tr><td colspan="5" style="text-align:center;color:#6b7280;padding:12px;">কোনো Execution লগ এখনো নেই।</td></tr>` : execs.map((x) => `
              <tr>
                <td><code>${esc(x.id)}</code></td>
                <td>${esc(x.actionTemplate || "-")}</td>
                <td>${esc(x.status)}</td>
                <td>${esc(x.message || "-")}</td>
                <td>${x.status === "failed" ? `<button class="btn p14-retry" data-id="${esc(x.automationId)}" data-retry="${esc(x.id)}">Retry</button>` : "-"}</td>
              </tr>`).join("")}
          </tbody>
        </table>
      </div>

      <div class="card" style="padding:16px;overflow-x:auto;">
        <h3 style="margin-top:0;color:#991b1b;">Error Log (${errors.length})</h3>
        <table class="table" style="width:100%;">
          <thead><tr><th>Automation ID</th><th>Error Details</th><th>Retry Status</th></tr></thead>
          <tbody>
            ${errors.length === 0 ? `<tr><td colspan="3" style="text-align:center;color:#6b7280;padding:12px;">কোনো ত্রুটি লগ পাওয়া যায়নি।</td></tr>` : errors.map((er) => `
              <tr><td>${esc(er.automationId)}</td><td>${esc(er.errorMessage)}</td><td>${esc(er.retryStatus || "pending")}</td></tr>`).join("")}
          </tbody>
        </table>
      </div>
    `;

    bodyBox.querySelectorAll(".p14-retry").forEach((btn) => {
      btn.onclick = async () => {
        try {
          await triggerAutomationViaCloudFunction(btn.dataset.id, todayISO(), "retry", btn.dataset.retry);
          setStatus("Retry অনুরোধ পাঠানো হয়েছে।", "success");
          renderMonitoringTab();
        } catch (err) {
          setStatus(`Retry ব্যর্থ: ${err.message}`, "error");
        }
      };
    });
  }

  function renderReportBuilderTab() {
    const allowedModules = REPORT_MODULES.filter((m) => m.allowedRoles.includes(session.role));
    const modOpts = allowedModules.map((m) => `<option value="${esc(m.id)}">${esc(m.label)}</option>`).join("");

    bodyBox.innerHTML = `
      <div class="card" style="padding:16px;margin-bottom:16px;">
        <h3 style="margin-top:0;">Visual Smart Report Builder</h3>
        <form id="p14-report-form" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;">
          <label>Report Title <input id="r-title" class="input" placeholder="মাসিক রিপোর্ট" /></label>
          <label>Module <select id="r-module" class="input">${modOpts}</select></label>
          <label>Date From <input id="r-from" type="date" class="input" /></label>
          <label>Date To <input id="r-to" type="date" class="input" /></label>
          <label>Class Filter <input id="r-class" class="input" placeholder="যেমন: হিফজ" /></label>
          <label>Section Filter <input id="r-sec" class="input" placeholder="যেমন: A" /></label>
          <label>Student Filter <input id="r-student" class="input" placeholder="শিক্ষার্থীর নাম" /></label>
          <label>Teacher Filter <input id="r-teacher" class="input" placeholder="শিক্ষকের নাম" /></label>
          <label>Group By <select id="r-group" class="input"><option value="">None</option><option value="status">Status</option><option value="className">Class</option></select></label>
          <label>Sort By <select id="r-sort" class="input"><option value="">Default</option><option value="date">Date</option><option value="name">Name</option><option value="status">Status</option></select></label>
          <div style="grid-column:1 / -1;" id="r-fields-wrap"></div>
          <div style="grid-column:1 / -1;display:flex;flex-wrap:wrap;gap:8px;margin-top:6px;">
            <button type="submit" class="btn" style="background:#0b6e4f;color:#fff;">রিপোর্ট তৈরি করুন</button>
            <button type="button" id="r-save" class="btn">Config সংরক্ষণ</button>
            <button type="button" id="r-csv" class="btn">Excel/CSV Export</button>
            <button type="button" id="r-print" class="btn">Print / PDF</button>
          </div>
        </form>
      </div>
      <div id="p14-report-output"></div>
    `;

    const modSelect = bodyBox.querySelector("#r-module");
    const fieldsWrap = bodyBox.querySelector("#r-fields-wrap");
    const outBox = bodyBox.querySelector("#p14-report-output");

    function renderFieldChecks() {
      const m = REPORT_MODULES.find((x) => x.id === modSelect.value);
      fieldsWrap.innerHTML = `<div style="font-size:0.85rem;margin-bottom:4px;"><strong>Data Fields:</strong></div>` +
        (m ? m.fields.map((f) => `<label style="margin-right:12px;font-size:0.85rem;"><input type="checkbox" class="r-field" value="${esc(f)}" checked /> ${esc(f)}</label>`).join("") : "");
    }
    modSelect.onchange = renderFieldChecks;
    renderFieldChecks();

    function getCfg() {
      return {
        title: bodyBox.querySelector("#r-title").value.trim(),
        moduleId: modSelect.value,
        dateFrom: bodyBox.querySelector("#r-from").value,
        dateTo: bodyBox.querySelector("#r-to").value,
        classFilter: bodyBox.querySelector("#r-class").value.trim(),
        sectionFilter: bodyBox.querySelector("#r-sec").value.trim(),
        studentFilter: bodyBox.querySelector("#r-student").value.trim(),
        teacherFilter: bodyBox.querySelector("#r-teacher").value.trim(),
        groupBy: bodyBox.querySelector("#r-group").value,
        sortBy: bodyBox.querySelector("#r-sort").value,
        fields: Array.from(bodyBox.querySelectorAll(".r-field:checked")).map((c) => c.value),
      };
    }

    bodyBox.querySelector("#p14-report-form").onsubmit = async (e) => {
      e.preventDefault();
      try {
        lastReportResult = await runSmartReport(session, getCfg());
        const groupEntries = Object.entries(lastReportResult.groupCounts || {});
        const ths = lastReportResult.selectedFields.map((f) => `<th>${esc(f)}</th>`).join("");
        const trs = lastReportResult.rows.length === 0
          ? `<tr><td colspan="${lastReportResult.selectedFields.length}" style="text-align:center;color:#6b7280;padding:12px;">নির্বাচিত ফিল্টারে কোনো বাস্তব রেকর্ড পাওয়া যায়নি।</td></tr>`
          : lastReportResult.rows.map((r) => `<tr>${lastReportResult.selectedFields.map((f) => `<td>${esc(r[f] ?? "-")}</td>`).join("")}</tr>`).join("");

        outBox.innerHTML = `
          <div class="card" style="padding:16px;overflow-x:auto;">
            <h3 style="margin-top:0;">${esc(lastReportResult.title)} (মোট রেকর্ড: ${lastReportResult.totalRows})</h3>
            ${groupEntries.length ? renderSvgBarChart(groupEntries, "#c9972c") : ""}
            <table class="table" style="width:100%;margin-top:12px;">
              <thead><tr>${ths}</tr></thead>
              <tbody>${trs}</tbody>
            </table>
          </div>`;
        setStatus("বাস্তব Firestore ডেটা থেকে রিপোর্ট প্রস্তুত হয়েছে।", "success");
      } catch (err) {
        setStatus(`রিপোর্ট তৈরি ব্যর্থ: ${err.message}`, "error");
      }
    };

    bodyBox.querySelector("#r-save").onclick = async () => {
      try {
        await saveReportConfig(session, getCfg());
        setStatus("Report কনফিগারেশন সংরক্ষিত হয়েছে।", "success");
      } catch (err) {
        setStatus(`সংরক্ষণ ব্যর্থ: ${err.message}`, "error");
      }
    };
    bodyBox.querySelector("#r-csv").onclick = () => {
      if (!lastReportResult) return setStatus("প্রথমে রিপোর্ট তৈরি করুন।", "error");
      exportReportToCsv(lastReportResult);
    };
    bodyBox.querySelector("#r-print").onclick = () => window.print();
  }

  async function renderAnalyticsTab() {
    bodyBox.innerHTML = `<p>বাস্তব Firestore Analytics লোড হচ্ছে...</p>`;
    try {
      const data = await fetchRealAnalytics(session);
      const a = data.academic;
      const f = data.financial;
      const r = data.residential;

      bodyBox.innerHTML = `
        ${a ? `
          <div class="card" style="padding:16px;margin-bottom:16px;">
            <h3 style="margin-top:0;color:#0b6e4f;">Academic Analytics (বাস্তব ডেটা)</h3>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;">
              <div><small>মোট শিক্ষার্থী</small><h3>${a.totalStudents}</h3></div>
              <div><small>উপস্থিত রেকর্ড</small><h3>${a.attendancePresent}</h3></div>
              <div><small>অনুপস্থিত রেকর্ড</small><h3>${a.attendanceAbsent}</h3></div>
              <div><small>Pass / Fail</small><h3>${a.passCount} / ${a.failCount}</h3></div>
              <div><small>Quran/Hifz রেকর্ড</small><h3>${a.hifzRecords}</h3></div>
            </div>
            <h4 style="margin-bottom:4px;">শ্রেণিভিত্তিক শিক্ষার্থী সংখ্যা</h4>
            ${renderSvgBarChart(Object.entries(a.classCounts), "#0b6e4f")}
          </div>` : ""}

        ${f ? `
          <div class="card" style="padding:16px;margin-bottom:16px;">
            <h3 style="margin-top:0;color:#0b6e4f;">Financial Analytics (বাস্তব ডেটা)</h3>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;">
              <div><small>চলতি মাসের আয়</small><h3>${formatTaka(f.monthlyIncomePaisa)}</h3></div>
              <div><small>চলতি মাসের ব্যয়</small><h3>${formatTaka(f.monthlyExpensePaisa)}</h3></div>
              <div><small>মোট ফি আদায়</small><h3>${formatTaka(f.feeCollectedPaisa)}</h3></div>
              <div><small>মোট বকেয়া</small><h3>${formatTaka(f.feeDuePaisa)}</h3></div>
              <div><small>বেতন সারসংক্ষেপ</small><h3>${formatTaka(f.salaryPaisa)}</h3></div>
              <div><small>দান ও অনুদান</small><h3>${formatTaka(f.donationPaisa)}</h3></div>
            </div>
          </div>` : ""}

        ${r ? `
          <div class="card" style="padding:16px;">
            <h3 style="margin-top:0;color:#0b6e4f;">Residential Analytics (বাস্তব ডেটা)</h3>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;">
              <div><small>বরাদ্দকৃত সিট</small><h3>${r.allocatedSeats}</h3></div>
              <div><small>মোট ছুটির আবেদন</small><h3>${r.totalLeaves}</h3></div>
              <div><small>অনুমোদিত ছুটি</small><h3>${r.activeApprovedLeaves}</h3></div>
              <div><small>Meal প্ল্যান</small><h3>${r.mealPlanCount}</h3></div>
            </div>
          </div>` : ""}
      `;
    } catch (err) {
      setStatus(`Analytics লোড ব্যর্থ: ${err.message}`, "error");
    }
  }

  function renderAssistantTab() {
    const sampleQuestions = [
      "আজ মোট কতজন ছাত্র উপস্থিত?",
      "কোন ক্লাসে অনুপস্থিত বেশি?",
      "এই মাসে মোট কত টাকা জমা হয়েছে?",
      "কতজন ছাত্রের বেতন বকেয়া?",
      "কোন শিক্ষকের Marks Submission বাকি?",
      "কতজন আবাসিক ছাত্র ছুটিতে আছে?",
      "আজ কোন কোন Workflow Pending?",
    ];

    const msgsHtml = chatHistory.map((m) => `
      <div style="margin-bottom:10px;display:flex;justify-content:${m.sender === "user" ? "flex-end" : "flex-start"};">
        <div style="max-width:85%;padding:10px 14px;border-radius:12px;background:${m.sender === "user" ? "#0b6e4f" : "#f3f4f6"};color:${m.sender === "user" ? "#fff" : "#111827"};font-size:0.92rem;">
          ${esc(m.text)}
        </div>
      </div>`).join("");

    bodyBox.innerHTML = `
      <div class="card" style="padding:16px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
          <h3 style="margin:0;">Rule-based ERP Assistant</h3>
          <small style="color:#92400e;">External AI সংযুক্ত নয় • Read-Only • Permission-Aware</small>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;">
          ${sampleQuestions.map((q) => `<button type="button" class="btn p14-qchip" data-q="${esc(q)}" style="font-size:0.8rem;">${esc(q)}</button>`).join("")}
        </div>
        <div id="p14-chat" style="border:1px solid #e5e7eb;border-radius:10px;padding:12px;min-height:180px;max-height:320px;overflow-y:auto;background:#fff;margin-bottom:10px;">
          ${msgsHtml}
        </div>
        <form id="p14-chat-form" style="display:flex;gap:8px;">
          <input id="p14-chat-input" class="input" style="flex:1;" placeholder="আপনার প্রশ্ন লিখুন..." required />
          <button type="submit" class="btn" style="background:#0b6e4f;color:#fff;">জিজ্ঞাসা করুন</button>
        </form>
      </div>
    `;

    const submitQuestion = async (q) => {
      const clean = String(q || "").trim();
      if (!clean) return;
      chatHistory.push({ sender: "user", text: clean });
      try {
        const res = await askRuleBasedAssistant(session, clean);
        chatHistory.push({ sender: "assistant", text: res.answer });
      } catch (err) {
        chatHistory.push({ sender: "assistant", text: `তথ্য আনতে সমস্যা হয়েছে: ${err.message}` });
      }
      renderAssistantTab();
    };

    bodyBox.querySelector("#p14-chat-form").onsubmit = (e) => {
      e.preventDefault();
      submitQuestion(bodyBox.querySelector("#p14-chat-input").value);
    };
    bodyBox.querySelectorAll(".p14-qchip").forEach((chip) => {
      chip.onclick = () => submitQuestion(chip.dataset.q);
    });
  }

  async function switchTab(tab) {
    activeTab = tab;
    setStatus("");
    highlightTabs();
    if (tab === "automation") await renderAutomationTab();
    else if (tab === "monitoring") await renderMonitoringTab();
    else if (tab === "reports") renderReportBuilderTab();
    else if (tab === "analytics") await renderAnalyticsTab();
    else if (tab === "assistant") renderAssistantTab();
  }

  container.querySelectorAll(".p14-tab").forEach((btn) => {
    btn.onclick = () => switchTab(btn.dataset.tab);
  });

  await switchTab("automation");
}
