/**
 * Phase 12 Operations, Monitoring, Help Center & Maintenance UI.
 * Super Admin gets full operations tabs; other roles see only their authorized Help Center
 * and Change Request submission form.
 */
import {
  FUTURE_ROADMAP,
  loadOperationsOverview,
  logSystemError,
  resolveSystemError,
  createMaintenanceTask,
  completeMaintenanceTask,
  recordBackupLog,
  submitChangeRequest,
  updateChangeRequestStatus,
  recordReleaseLog,
  getRoleTrainingGuide,
} from "./operations.service.js";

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

function kpi(label, val, color = "#0b6e4f") {
  return `<div style="background:#fff;border:1px solid #e1ebe5;border-top:3px solid ${color};border-radius:10px;padding:12px;">
    <div style="font-size:12px;color:#556f63;">${esc(label)}</div>
    <div style="font-size:18px;font-weight:700;color:#143829;margin-top:4px;">${esc(val)}</div>
  </div>`;
}

let activeTab = "monitoring";

const TABS = [
  { id: "monitoring", label: "📡 Monitoring" },
  { id: "errors", label: "🐞 Error Logs" },
  { id: "maintenance", label: "🧰 Maintenance" },
  { id: "backups", label: "💾 Backups" },
  { id: "security", label: "🛡️ Security Review" },
  { id: "changes", label: "💡 Change Requests" },
  { id: "releases", label: "🚀 Releases" },
  { id: "roadmap", label: "🗺️ Future Roadmap" },
  { id: "help", label: "🎓 Help & Training" },
];

export async function renderOperationsView(container, session) {
  if (!session || !["developer", "super_admin"].includes(session.role)) {
    return renderHelpCenterOnly(container, session);
  }
  container.innerHTML = `<div style="padding:20px;color:#0b6e4f;">Monitoring লোড হচ্ছে...</div>`;
  try {
    const ov = await loadOperationsOverview(session);
    container.innerHTML = `
      <h2 style="margin-top:0;color:#0b6e4f;">Monitoring, Maintenance & Release Operations (Phase 12)</h2>
      ${!ov.firebaseConfigured ? notice("লাইভ Firebase Config এখনো যুক্ত করা হয়নি। নিচের স্ট্যাটাস কোনো ভুয়া বা কৃত্রিম ডেটা নয়; আসল প্রজেক্ট সংযুক্ত হলে লাইভ মেট্রিক্স দেখা যাবে।", "warn") : ""}
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px;">
        ${TABS.map((t) => `<button data-op-tab="${t.id}" style="padding:7px 12px;border-radius:8px;border:1px solid ${activeTab === t.id ? "#0b6e4f" : "#cbd5cf"};background:${activeTab === t.id ? "#0b6e4f" : "#fff"};color:${activeTab === t.id ? "#fff" : "#163026"};cursor:pointer;font-size:12px;font-weight:600;">${esc(t.label)}</button>`).join("")}
      </div>
      <div id="opBody"></div>
    `;
    container.querySelectorAll("[data-op-tab]").forEach((b) => {
      b.addEventListener("click", async () => {
        activeTab = b.dataset.opTab;
        await renderOperationsView(container, session);
      });
    });

    const body = container.querySelector("#opBody");
    if (activeTab === "monitoring") return viewMonitoring(body, ov);
    if (activeTab === "errors") return viewErrors(body, container, session, ov);
    if (activeTab === "maintenance") return viewMaintenance(body, container, session, ov);
    if (activeTab === "backups") return viewBackups(body, container, session, ov);
    if (activeTab === "security") return viewSecurity(body, ov);
    if (activeTab === "changes") return viewChanges(body, container, session, ov);
    if (activeTab === "releases") return viewReleases(body, container, session, ov);
    if (activeTab === "roadmap") return viewRoadmap(body);
    if (activeTab === "help") return renderHelpCenterOnly(body, session);
  } catch (err) {
    container.innerHTML = notice(err.message || String(err), "danger");
  }
}

function viewMonitoring(body, ov) {
  const conn = ov.firebaseConfigured ? "সংযুক্ত" : "অপেক্ষমাণ (Placeholder)";
  body.innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;">
      ${kpi("Firebase Config", conn, ov.firebaseConfigured ? "#0b6e4f" : "#c9972c")}
      ${kpi("Critical Open Errors", ov.openCriticalErrors, ov.openCriticalErrors ? "#b42318" : "#0b6e4f")}
      ${kpi("Total Open Errors", ov.openErrorsTotal, "#c9972c")}
      ${kpi("Pending Maintenance", ov.pendingMaintenance)}
      ${kpi("Last Backup Status", ov.lastBackup ? ov.lastBackup.backupStatus : "নেই")}
      ${kpi("Last Restore Test", ov.lastRestore ? "verified" : "not_tested", "#c9972c")}
      ${kpi("Change Requests", ov.changeRequestsCount)}
      ${kpi("Latest Release", ov.latestRelease ? `v${ov.latestRelease.version}` : "1.0.0-draft")}
    </div>
  `;
}

function viewErrors(body, container, session, ov) {
  body.innerHTML = `
    <form id="opErrForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;margin-bottom:12px;">
      <select name="severity" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;"><option value="low">low</option><option value="medium" selected>medium</option><option value="high">high</option><option value="critical">critical</option></select>
      <input name="affectedModule" placeholder="Affected Module" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="description" required placeholder="Error বিবরণ (Password/Secret স্বয়ংক্রিয়ভাবে রেডাক্ট হবে)" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <button type="submit" style="padding:8px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">Error লগ করুন</button>
    </form>
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;">
      ${ov.errors.map((e) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-top:1px dashed #e1ebe5;font-size:13px;"><span><strong>[${esc(e.severity)}]</strong> ${esc(e.affectedModule)}: ${esc(e.description)} (${esc(e.resolutionStatus)})</span>${e.resolutionStatus !== "resolved" ? `<button data-res-err="${esc(e.id)}" style="padding:3px 8px;background:#0b6e4f;color:#fff;border:none;border-radius:5px;cursor:pointer;">Resolve</button>` : ""}</div>`).join("") || `<div style="font-size:13px;color:#667;">কোনো Error লগ নেই।</div>`}
    </div>
  `;
  body.querySelector("#opErrForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    await logSystemError(session, Object.fromEntries(new FormData(e.target).entries()));
    toast("Error লগ সংরক্ষিত হয়েছে।");
    await renderOperationsView(container, session);
  });
  body.querySelectorAll("[data-res-err]").forEach((b) => b.addEventListener("click", async () => {
    await resolveSystemError(session, b.dataset.resErr, "Resolved by Super Admin");
    toast("Error সমাধান হিসেবে চিহ্নিত হয়েছে।");
    await renderOperationsView(container, session);
  }));
}

function viewMaintenance(body, container, session, ov) {
  body.innerHTML = `
    <form id="opMntForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;margin-bottom:12px;">
      <input name="title" required placeholder="টাস্ক শিরোনাম" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="category" placeholder="ক্যাটাগরি (security/index/backup)" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="deadline" type="date" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <button type="submit" style="padding:8px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">টাস্ক যোগ</button>
    </form>
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;">
      ${ov.tasks.map((t) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-top:1px dashed #e1ebe5;font-size:13px;"><span><strong>${esc(t.title)}</strong> (${esc(t.status)} • Deadline: ${esc(t.deadline || "-")})</span>${t.status !== "completed" ? `<button data-done-t="${esc(t.id)}" style="padding:3px 8px;background:#0b6e4f;color:#fff;border:none;border-radius:5px;cursor:pointer;">সম্পন্ন</button>` : ""}</div>`).join("") || `<div style="font-size:13px;color:#667;">কোনো Maintenance টাস্ক নেই।</div>`}
    </div>
  `;
  body.querySelector("#opMntForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    await createMaintenanceTask(session, Object.fromEntries(new FormData(e.target).entries()));
    toast("Maintenance টাস্ক তৈরি হয়েছে।");
    await renderOperationsView(container, session);
  });
  body.querySelectorAll("[data-done-t]").forEach((b) => b.addEventListener("click", async () => {
    await completeMaintenanceTask(session, b.dataset.doneT, "Verified completed");
    toast("টাস্ক সম্পন্ন হয়েছে।");
    await renderOperationsView(container, session);
  }));
}

function viewBackups(body, container, session, ov) {
  body.innerHTML = `
    ${notice("গুরুত্বপূর্ণ: এখানে কেবল বাস্তব GCS Export/Import এর রেকর্ড সংরক্ষণ করুন। Test Restore না করে verified নির্বাচন করবেন না।", "warn")}
    <form id="opBkForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;margin-bottom:12px;">
      <input name="location" required placeholder="gs://bucket/path" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <select name="backupStatus" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;"><option value="pending">pending</option><option value="completed">completed</option><option value="failed">failed</option></select>
      <select name="restoreTestStatus" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;"><option value="not_tested">not_tested</option><option value="verified">verified</option><option value="failed">failed</option></select>
      <button type="submit" style="padding:8px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">Backup লগ সংরক্ষণ</button>
    </form>
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;">
      ${ov.backups.map((b) => `<div style="padding:5px 0;border-top:1px dashed #e1ebe5;font-size:13px;"><code>${esc(b.location)}</code> • Backup: <strong>${esc(b.backupStatus)}</strong> • Restore Test: <strong>${esc(b.restoreTestStatus)}</strong></div>`).join("") || `<div style="font-size:13px;color:#667;">কোনো Backup লগ নেই।</div>`}
    </div>
  `;
  body.querySelector("#opBkForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    await recordBackupLog(session, Object.fromEntries(new FormData(e.target).entries()));
    toast("Backup লগ সংরক্ষিত হয়েছে।");
    await renderOperationsView(container, session);
  });
}

function viewSecurity(body, ov) {
  body.innerHTML = `
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;">
      <h3 style="margin-top:0;color:#0b6e4f;">সাম্প্রতিক Security Audit Trail</h3>
      ${ov.recentSecurityAudits.map((a) => `<div style="font-size:13px;padding:5px 0;border-top:1px dashed #e1ebe5;"><strong>${esc(a.action)}</strong> • ${esc(a.actorRole)} • ${esc(a.targetCollection || "-")}</div>`).join("") || `<div style="font-size:13px;color:#667;">কোনো অডিট লগ পাওয়া যায়নি।</div>`}
    </div>
  `;
}

function viewChanges(body, container, session, ov) {
  body.innerHTML = `
    <form id="opCrForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;display:grid;gap:8px;margin-bottom:12px;">
      <input name="title" required placeholder="Feature / Change Request শিরোনাম" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <textarea name="description" required rows="2" placeholder="বিস্তারিত বিবরণ" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;"></textarea>
      <button type="submit" style="padding:8px 14px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;justify-self:start;">অনুরোধ জমা দিন</button>
    </form>
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;">
      ${ov.requests.map((r) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-top:1px dashed #e1ebe5;font-size:13px;"><span><strong>${esc(r.title)}</strong> (${esc(r.status)})</span><button data-cr-app="${esc(r.id)}" style="padding:3px 8px;background:#0b6e4f;color:#fff;border:none;border-radius:5px;cursor:pointer;">Approve</button></div>`).join("") || `<div style="font-size:13px;color:#667;">কোনো Change Request নেই।</div>`}
    </div>
  `;
  body.querySelector("#opCrForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    await submitChangeRequest(session, Object.fromEntries(new FormData(e.target).entries()));
    toast("Change Request জমা হয়েছে।");
    await renderOperationsView(container, session);
  });
  body.querySelectorAll("[data-cr-app]").forEach((b) => b.addEventListener("click", async () => {
    await updateChangeRequestStatus(session, b.dataset.crApp, "approved", "Approved for dev/staging");
    toast("অনুরোধটি Approved হয়েছে (Staging টেস্টের পরে Production)।");
    await renderOperationsView(container, session);
  }));
}

function viewReleases(body, container, session, ov) {
  body.innerHTML = `
    <form id="opRelForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;margin-bottom:12px;">
      <input name="version" required placeholder="ভার্সন (যেমন: 1.0.1)" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="previousVersion" placeholder="পূর্ববর্তী ভার্সন" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <select name="deploymentStatus" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;"><option value="staging">staging</option><option value="production">production</option><option value="rolled_back">rolled_back</option></select>
      <input name="changeLog" placeholder="পরিবর্তনের বিবরণ" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <button type="submit" style="padding:8px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">Release লগ</button>
    </form>
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;">
      ${ov.releases.map((r) => `<div style="padding:5px 0;border-top:1px dashed #e1ebe5;font-size:13px;"><strong>v${esc(r.version)}</strong> (${esc(r.deploymentStatus)}) — ${esc(r.changeLog)}</div>`).join("") || `<div style="font-size:13px;color:#667;">কোনো Release লগ নেই।</div>`}
    </div>
  `;
  body.querySelector("#opRelForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    await recordReleaseLog(session, Object.fromEntries(new FormData(e.target).entries()));
    toast("Release লগ সংরক্ষিত হয়েছে।");
    await renderOperationsView(container, session);
  });
}

function viewRoadmap(body) {
  body.innerHTML = `
    ${notice("নিচের সব ফিচার 'Future Enhancement' (Planned) হিসেবে তালিকাভুক্ত; বাস্তবে Integration না হওয়া পর্যন্ত এগুলো সক্রিয় হিসেবে দেখানো হয় না।", "info")}
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:10px;">
      ${FUTURE_ROADMAP.map((r) => `<div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;font-size:13px;"><strong>${esc(r.name)}</strong><div style="color:#c9972c;font-size:11px;margin-top:4px;">Status: Planned Future</div></div>`).join("")}
    </div>
  `;
}

export function renderHelpCenterOnly(container, session) {
  const guide = getRoleTrainingGuide(session?.role);
  container.innerHTML = `
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:16px;">
      <h3 style="margin-top:0;color:#0b6e4f;">🎓 Help Center ও প্রশিক্ষণ গাইড (${esc(session?.role || "user")})</h3>
      <ul style="font-size:14px;line-height:1.8;">
        ${guide.map((g) => `<li>${esc(g)}</li>`).join("")}
      </ul>
      ${notice("বিস্তারিত ছয়-প্যানেল ম্যানুয়াল: docs/phase12/TRAINING_MANUALS_ALL_6_PANELS.md", "info")}
    </div>
  `;
}
