/**
 * Madrasah Management ERP — Main Application Controller (Phase 03 + Phase 04 Admin)
 */
import { isFirebaseConfigured } from "./firebase-config.js";
import {
  isBiometricSupported,
  isBiometricEnabled,
  isBiometricLocked,
  markBiometricLocked,
  enableBiometricLock,
  disableBiometricLock,
  unlockWithBiometric,
} from "./biometric-lock.js";
import {
  loginWithEmail,
  selfRegister,
  logoutUser,
  requestPasswordReset,
  watchAuthSession,
  canAccessPanel,
} from "./auth-service.js";
import {
  ROLE_LABELS_BN,
  PANEL_NAVIGATION,
  resolvePanelKeyForRole,
  findNavItemById,
} from "./navigation-config.js";
import {
  loadAdminDashboard,
  loadTeacherDashboard,
  loadAccountantDashboard,
  loadGuardianDashboard,
  loadMushrefDashboard,
  loadGatekeeperDashboard,
  fetchNotificationsForSession,
  loadLiveWorkflowBadges,
  fetchCollectionPreview,
  clearDashboardCache,
  toBnNumber,
} from "./dashboard-service.js";
import {
  renderAdminModuleView,
  renderAdminUsersView,
  renderAdminReportsView,
  renderAdminSettingsView,
} from "./admin/admin-ui.js";
import { renderGuardianRequestsView } from "./admin/guardian-requests-ui.js";
import { loadInstitutionSettings } from "./admin/admin-crud.service.js";
import { renderTeacherModule } from "./teacher/teacher-ui.js";
import { renderAccountantModule } from "./accountant/accountant-ui.js";
import { renderGuardianModule } from "./guardian/guardian-ui.js";
import { renderMushrifModule } from "./mushrif/mushrif-ui.js";
import { renderGatekeeperModule } from "./gatekeeper/gatekeeper-ui.js";
import { renderPanelConnections } from "./panel-connections-ui.js";
import { renderGovernanceFinance } from "./governance-finance-ui.js";
import { renderDeveloperBuilderView } from "./developer/developer-builder-ui.js";
import { loadSystemModulePanelAssignments } from "./developer/developer-builder.service.js";
import { renderOperationsView } from "./operations/operations-ui.js";
import { renderIntelligencePanel } from "./intelligence/intelligence-ui.js";
import { renderGuardianPrayerView, renderStaffPrayerView } from "./prayer-tracker-ui.js";

const state = {
  session: null,
  panelKey: null,
  activeItemId: "dashboard",
  expandedMenus: new Set(["people_group", "academic", "finance"]),
  modulePanelAccess: {},
};

const el = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function showAuthAlert(message, type = "warning") {
  const box = el("authAlert");
  if (!box) return;
  box.className = `alert alert-${type}`;
  box.textContent = message;
  box.classList.remove("hidden");
}

function hideAuthAlert() {
  const box = el("authAlert");
  if (box) box.classList.add("hidden");
}

function switchAuthTab(mode) {
  const isLogin = mode === "login";
  el("tabLogin").classList.toggle("active", isLogin);
  el("tabRegister").classList.toggle("active", !isLogin);
  el("loginForm").classList.toggle("hidden", !isLogin);
  el("registerForm").classList.toggle("hidden", isLogin);
  hideAuthAlert();
}

function showAuthScreen() {
  el("authScreen").classList.remove("hidden");
  el("appShell").classList.add("hidden");
}

function showAppShell() {
  el("authScreen").classList.add("hidden");
  el("appShell").classList.remove("hidden");
}

function closeMobileSidebar() {
  el("sidebar").classList.remove("open");
  el("sidebarOverlay").classList.remove("open");
}

function renderKpis(kpis) {
  return `
    <div class="kpi-grid">
      ${kpis
        .map(
          (k) => `
        <div class="kpi-card ${k.gold ? "gold" : ""}">
          <div class="kpi-label">${escapeHtml(k.label)}</div>
          <div class="kpi-value">${escapeHtml(k.value)}</div>
          <div class="kpi-sub">${escapeHtml(k.sub || "")}</div>
        </div>
      `
        )
        .join("")}
    </div>
  `;
}

function renderListOrEmpty(items, renderRow, emptyText = "কোনো তথ্য পাওয়া যায়নি।") {
  if (!Array.isArray(items) || items.length === 0) {
    return `<div class="state-box">${escapeHtml(emptyText)}</div>`;
  }
  return `<ul class="data-list">${items.map(renderRow).join("")}</ul>`;
}

function renderHeaderAndProfile() {
  const s = state.session;
  if (!s) return;
  const roleLabel = ROLE_LABELS_BN[s.role] || s.role;
  const initial = (s.displayName || s.email || "ম").trim().charAt(0).toUpperCase();

  el("sidebarRoleLabel").textContent = `${roleLabel} প্যানেল`;
  el("profileAvatar").textContent = initial;
  el("profileName").textContent = s.displayName || s.email;
  el("profileRole").textContent = roleLabel;
  el("profileEmail").textContent = s.email || "";
}


function applyInstitutionBranding(settings) {
  if (!settings) return;
  const name = String(settings.name || "").trim();
  if (name) {
    const sidebarTitle = document.querySelector(".sidebar-brand-text h2");
    if (sidebarTitle) sidebarTitle.textContent = name;
    const authTitle = document.querySelector(".auth-brand h1");
    if (authTitle) authTitle.textContent = name;
    document.title = `${name} — ড্যাশবোর্ড`;
  }
  const logoUrl = String(settings.logoUrl || "").trim();
  if (logoUrl) {
    const iconEl = document.querySelector(".sidebar-brand-icon");
    if (iconEl) {
      iconEl.innerHTML = `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(name || "Logo")}" style="width:100%;height:100%;object-fit:contain;border-radius:8px;" />`;
    }
  }
}
window.applyInstitutionBranding = applyInstitutionBranding;

async function syncInstitutionBranding(institutionId) {
  if (!institutionId) return;
  try {
    const s = await loadInstitutionSettings(institutionId);
    applyInstitutionBranding(s);
  } catch { /* keep default title if offline */ }
}

function renderBreadcrumb() {
  const roleLabel = ROLE_LABELS_BN[state.session?.role] || "";
  const { parent, item } = findNavItemById(state.panelKey, state.activeItemId);
  const parts = [`${roleLabel} প্যানেল`];
  if (parent) parts.push(parent.label);
  if (item) parts.push(`<strong>${escapeHtml(item.label)}</strong>`);
  el("breadcrumb").innerHTML = parts.map((p, i) => (i === parts.length - 1 ? p : escapeHtml(p))).join(" / ");
}

function moduleKeyForNavItem(item) {
  if (item.governanceFinance) return "governance_finance";
  if (item.adminModule) return item.adminModule;
  const map = { students:"students", attendance:"attendance", routines:"routines", lessons:"lessons", homework:"lessons", quran:"academic_records", marks:"marks", performance:"results", leave:"leave_requests", communication:"notices", reports:"reports", fees:"finance_overview", collect:"finance_overview", dues:"finance_overview", salaries:"finance_overview", donations:"finance_overview", expenses:"finance_overview", cashbook:"finance_overview", bank:"finance_overview", residential_exp:"residential", budget:"finance_overview", corrections:"finance_overview", profile:"teachers", dashboard:"" };
  const token = item.teacherModule || item.accountantModule || item.guardianModule || item.mushrefModule || item.gatekeeperModule;
  return map[token] || "";
}
function isModuleVisibleToPanel(item, panel) {
  const key = moduleKeyForNavItem(item);
  if (!key || !Object.prototype.hasOwnProperty.call(state.modulePanelAccess, key)) return true;
  return state.modulePanelAccess[key].includes(panel);
}

function renderSidebar() {
  const navEl = el("sidebarNav");
  const items = (PANEL_NAVIGATION[state.panelKey] || []).map(item => {
    if (!Array.isArray(item.children)) return item;
    return { ...item, children: item.children.filter(child => isModuleVisibleToPanel(child, state.panelKey)) };
  }).filter(item => isModuleVisibleToPanel(item, state.panelKey) && (!Array.isArray(item.children) || item.children.length > 0));
  navEl.innerHTML = "";

  items.forEach((item) => {
    const hasChildren = Array.isArray(item.children) && item.children.length > 0;
    const isExpanded = state.expandedMenus.has(item.id);
    const isActive = state.activeItemId === item.id;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `nav-item ${isActive ? "active" : ""}`;
    btn.innerHTML = `
      <span class="nav-item-left"><span>${item.icon || "•"}</span><span>${escapeHtml(item.label)}</span></span>
      ${hasChildren ? `<span>${isExpanded ? "▾" : "▸"}</span>` : ""}
    `;
    btn.onclick = () => {
      if (hasChildren) {
        if (isExpanded) state.expandedMenus.delete(item.id);
        else state.expandedMenus.add(item.id);
        renderSidebar();
      } else {
        navigateTo(item.id);
      }
    };
    navEl.appendChild(btn);

    if (hasChildren && isExpanded) {
      const subWrap = document.createElement("div");
      subWrap.className = "nav-submenu";
      item.children.forEach((child) => {
        const subBtn = document.createElement("button");
        subBtn.type = "button";
        subBtn.className = `nav-subitem ${state.activeItemId === child.id ? "active" : ""}`;
        subBtn.textContent = child.label;
        subBtn.onclick = () => navigateTo(child.id);
        subWrap.appendChild(subBtn);
      });
      navEl.appendChild(subWrap);
    }
  });
}

function renderLiveBadgesStrip(wf, pk) {
  if (!wf) return "";
  const badges = [];
  if (pk === "teacher" || pk === "admin") {
    const prayerRoute = pk === "teacher" ? "t_prayer" : "admin_prayer";
    if (wf.prayerTodayCount > 0) {
      badges.push(`<button type="button" data-wf-route="${prayerRoute}" style="display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:999px;border:1px solid #dc2626;background:#fef2f2;color:#b91c1c;font-weight:700;font-size:0.82rem;cursor:pointer;">
        <span style="width:9px;height:9px;border-radius:50%;background:#dc2626;display:inline-block;"></span>
        নামাজ রিপোর্ট (আজ ${toBnNumber(wf.prayerTodayCount)}টি নতুন)
      </button>`);
    }
  }
  if (pk === "teacher" && wf.pendingTeacherCount > 0) {
    badges.push(`<button type="button" data-wf-route="t_leave" style="display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:999px;border:1px solid #d97706;background:#fffbeb;color:#92400e;font-weight:700;font-size:0.82rem;cursor:pointer;">
      <span style="width:9px;height:9px;border-radius:50%;background:#f59e0b;display:inline-block;"></span>
      ছুটির আবেদন (শিক্ষক যাচাই: ${toBnNumber(wf.pendingTeacherCount)}টি)
    </button>`);
  }
  if (pk === "mushref" && wf.pendingMushrefCount > 0) {
    badges.push(`<button type="button" data-wf-route="m_leave" style="display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:999px;border:1px solid #d97706;background:#fffbeb;color:#92400e;font-weight:700;font-size:0.82rem;cursor:pointer;">
      <span style="width:9px;height:9px;border-radius:50%;background:#f59e0b;display:inline-block;"></span>
      ছুটির আবেদন (মুশরেফ যাচাই: ${toBnNumber(wf.pendingMushrefCount)}টি)
    </button>`);
  }
  if (pk === "gatekeeper" && wf.readyForGateCount > 0) {
    badges.push(`<button type="button" data-wf-route="gk_leaves" style="display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:999px;border:1px solid #d97706;background:#fffbeb;color:#92400e;font-weight:700;font-size:0.82rem;cursor:pointer;">
      <span style="width:9px;height:9px;border-radius:50%;background:#f59e0b;display:inline-block;"></span>
      গেট পাস অনুমোদিত (${toBnNumber(wf.readyForGateCount)}জন প্রস্তুত)
    </button>`);
  }
  if (pk === "admin" && wf.totalActiveLeaves > 0) {
    badges.push(`<button type="button" data-wf-route="leave_requests" style="display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:999px;border:1px solid #d97706;background:#fffbeb;color:#92400e;font-weight:700;font-size:0.82rem;cursor:pointer;">
      <span style="width:9px;height:9px;border-radius:50%;background:#f59e0b;display:inline-block;"></span>
      চলমান ছুটির আবেদন (${toBnNumber(wf.totalActiveLeaves)}টি)
    </button>`);
  }
  if (badges.length === 0) return "";
  return `<div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px;">${badges.join("")}</div>`;
}

function renderLeaveHistoryCard(wf) {
  if (!wf || !Array.isArray(wf.leaveHistory)) return "";
  const statusPill = (st, label) => {
    const cls = ["pending_teacher", "pending_mushref"].includes(st)
      ? "warn"
      : st === "rejected"
        ? "danger"
        : "";
    return `<span class="status-tag ${cls}">${escapeHtml(label)}</span>`;
  };
  return `
    <div class="section-card" style="margin-top:16px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
        <h3 style="margin:0;">ছুটি ও গেট পাস লগ হিস্ট্রি (স্থায়ী রেকর্ড)</h3>
        <select id="leaveHistRangeSel" style="padding:5px 8px;border:1px solid var(--border);border-radius:8px;font-size:0.8rem;background:#fff;">
          <option value="30">গত ১ মাস (৩০ দিন)</option>
          <option value="180" selected>গত ৬ মাস</option>
          <option value="365">গত ১ বছর</option>
          <option value="all">সব রেকর্ড</option>
        </select>
      </div>
      <div id="leaveHistBody"></div>
    </div>
  `;
}

function bindLeaveHistoryFilter(wf) {
  const sel = el("leaveHistRangeSel");
  const body = el("leaveHistBody");
  if (!sel || !body || !wf) return;
  const draw = () => {
    const val = sel.value;
    const now = new Date();
    const rows = wf.leaveHistory.filter((r) => {
      if (val === "all" || !r.date) return true;
      const days = Number(val) || 180;
      const dt = new Date(r.date + "T00:00:00");
      if (isNaN(dt.getTime())) return true;
      return (now - dt) / (1000 * 60 * 60 * 24) <= days;
    });
    if (rows.length === 0) {
      body.innerHTML = `<div class="state-box" style="padding:10px;">এই সময়ে কোনো ছুটি বা গেট পাসের হিস্ট্রি নেই।</div>`;
      return;
    }
    body.innerHTML = `<ul class="data-list">${rows.slice(0, 50).map((l) => {
      const cls = ["pending_teacher", "pending_mushref", "approved_for_gate", "approved"].includes(l.status)
        ? "warn"
        : l.status === "rejected"
          ? "danger"
          : "";
      return `<li>
        <div>
          <strong>${escapeHtml(l.studentName)}</strong>
          <div style="color:var(--text-muted);font-size:0.78rem;">${escapeHtml(l.date || "")}${l.returnDate ? " → " + escapeHtml(l.returnDate) : ""}${l.reason ? " • " + escapeHtml(l.reason) : ""}</div>
        </div>
        <span class="status-tag ${cls}">${escapeHtml(l.statusLabel)}</span>
      </li>`;
    }).join("")}</ul>`;
  };
  sel.onchange = draw;
  draw();
}

let _notifTimer = null;
function startNotificationPolling() {
  if (_notifTimer) clearInterval(_notifTimer);
  _notifTimer = setInterval(() => {
    if (state.session) refreshNotifications();
  }, 45000);
}

async function refreshNotifications() {
  const badge = el("notifBadge");
  const listEl = el("notifList");
  if (!state.session) return;
  try {
    const items = await fetchNotificationsForSession(state.session);
    if (items.length > 0) {
      badge.textContent = toBnNumber(items.length);
      badge.classList.remove("hidden");
      listEl.innerHTML = items
        .map((n, idx) => {
          const dotColor = n.tone === "red" ? "#dc2626" : n.tone === "yellow" ? "#f59e0b" : "#059669";
          const bgTint = n.tone === "red" ? "#fef2f2" : n.tone === "yellow" ? "#fffbeb" : "#ffffff";
          return `<div class="dropdown-item" data-notif-idx="${idx}" data-notif-route="${escapeHtml(n.route || "")}" style="cursor:${n.route ? "pointer" : "default"};background:${bgTint};border-left:3px solid ${dotColor};margin-bottom:4px;border-radius:6px;">
            <strong style="display:flex;align-items:center;gap:6px;"><span style="width:8px;height:8px;border-radius:50%;background:${dotColor};display:inline-block;"></span>${escapeHtml(n.title || "বিজ্ঞপ্তি")}</strong>
            <small style="color:var(--text-muted)">${escapeHtml(n.body || "")}</small>
          </div>`;
        })
        .join("");
      listEl.querySelectorAll("[data-notif-route]").forEach((row) => {
        const route = row.getAttribute("data-notif-route");
        if (route) {
          row.onclick = () => {
            el("notifMenu").classList.add("hidden");
            navigateTo(route);
          };
        }
      });
    } else {
      badge.classList.add("hidden");
      listEl.innerHTML = `<div class="state-box" style="padding:10px;">নতুন কোনো নোটিফিকেশন নেই।</div>`;
    }
  } catch {
    badge.classList.add("hidden");
    listEl.innerHTML = `<div class="state-box error" style="padding:10px;">নোটিফিকেশন লোড করা যায়নি।</div>`;
  }
}

function renderLoading(title) {
  el("contentArea").innerHTML = `
    <div class="page-head"><div><h1>${escapeHtml(title)}</h1><p>Firebase Firestore থেকে তথ্য লোড হচ্ছে...</p></div></div>
    <div class="section-card"><div class="state-box">⏳ লোড হচ্ছে... অনুগ্রহ করে অপেক্ষা করুন।</div></div>
  `;
}

function renderError(title, err) {
  el("contentArea").innerHTML = `
    <div class="page-head"><div><h1>${escapeHtml(title)}</h1></div><button class="btn btn-outline btn-sm" id="retryBtn">পুনরায় চেষ্টা করুন</button></div>
    <div class="section-card"><div class="state-box error">তথ্য লোড করা যায়নি: ${escapeHtml(err?.message || "Permission বা সংযোগ ত্রুটি।")}</div></div>
  `;
  const r = el("retryBtn");
  if (r) r.onclick = () => navigateTo(state.activeItemId);
}

async function renderDashboardView() {
  const roleLabel = ROLE_LABELS_BN[state.session.role] || "";
  const title = `${roleLabel} ড্যাশবোর্ড`;
  renderLoading(title);

  try {
    let html = "";
    const pk = state.panelKey;
    const wf = await loadLiveWorkflowBadges(state.session).catch(() => null);
    const liveStrip = renderLiveBadgesStrip(wf, pk);
    const showHistory = ["admin", "teacher", "mushref", "gatekeeper"].includes(pk);

    if (pk === "admin") {
      const data = await loadAdminDashboard(state.session);
      const acct = data.accountSummary || { totalAccounts: 0, activeAccounts: 0, pendingAccounts: 0, byRole: {} };
      const roleRows = [
        ["developer", "ডেভেলপার"],
        ["super_admin", "পুরোনো সুপার অ্যাডমিন"],
        ["president", "সভাপতি"],
        ["secretary", "সাধারণ সম্পাদক"],
        ["treasurer", "কোষাধ্যক্ষ"],
        ["admin", "অ্যাডমিন"],
        ["teacher", "শিক্ষক (Teacher)"],
        ["guardian", "অভিভাবক (Guardian)"],
        ["accountant", "হিসাবরক্ষক (Accountant)"],
        ["mushref", "মুশরেফ (Mushrif)"],
        ["gatekeeper", "গেটকিপার (Gatekeeper)"],
      ];
      html = `
        <div class="page-head">
          <div><h1>অ্যাডমিন ড্যাশবোর্ড</h1><p>কেন্দ্রীয় নিয়ন্ত্রণ ব্যবস্থা (লাইভ Firestore)</p></div>
          <span class="role-pill">🛡️ ${escapeHtml(roleLabel)}</span>
        </div>
        ${liveStrip}
        ${renderKpis(data.kpis)}
        <div class="section-card" style="margin-bottom:18px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
            <h3 style="margin:0;">প্যানেলভিত্তিক অ্যাকাউন্ট সংখ্যা (লাইভ)</h3>
            <button type="button" class="btn btn-outline btn-sm" id="dashGoUsersBtn">ব্যবহারকারী ও রোল দেখুন</button>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px;">
            ${roleRows.map(([rk, label]) => {
              const info = (acct.byRole && acct.byRole[rk]) || { total: 0, active: 0, pending: 0 };
              return `<div style="border:1px solid var(--border);border-radius:10px;padding:10px 12px;background:#fff;">
                <div style="font-size:0.78rem;color:var(--text-muted);">${escapeHtml(label)}</div>
                <div style="font-size:1.25rem;font-weight:700;color:var(--emerald-900);margin:2px 0;">${toBnNumber(info.active)} <span style="font-size:0.75rem;font-weight:500;color:var(--text-muted);">সক্রিয়</span></div>
                <div style="font-size:0.72rem;color:${info.pending > 0 ? "var(--warning)" : "var(--text-muted)"};">মোট ${toBnNumber(info.total)} • পেন্ডিং ${toBnNumber(info.pending)}</div>
              </div>`;
            }).join("")}
          </div>
        </div>
        <div class="panel-grid">
          <div class="section-card">
            <h3>সাম্প্রতিক নোটিশ</h3>
            ${renderListOrEmpty(data.notices, (n) => `<li><div><strong>${escapeHtml(n.title || "শিরোনামহীন")}</strong><div style="color:var(--text-muted);font-size:0.8rem;">${escapeHtml(n.publishDate || "")}</div></div><span class="status-tag">সক্রিয়</span></li>`, "কোনো নোটিশ পাওয়া যায়নি।")}
          </div>
          <div class="section-card">
            <h3>গুরুত্বপূর্ণ কার্যক্রম (Audit Log)</h3>
            ${renderListOrEmpty(data.audits, (a) => `<li><div><strong>${escapeHtml(a.summary || a.action)}</strong><div style="color:var(--text-muted);font-size:0.78rem;">${escapeHtml(a.actorRole || "")} • ${escapeHtml(a.entityCollection || "")}</div></div><span class="status-tag gold">${escapeHtml(a.action || "LOG")}</span></li>`, "এখনো কোনো অডিট লগ তৈরি হয়নি।")}
          </div>
        </div>
      `;
    } else if (["developer", "president", "secretary", "treasurer"].includes(pk)) {
      const roleDescriptions = {
        developer: "সকল প্যানেল, অ্যাকাউন্ট, রোল, পারমিশন ও সিস্টেম নিরাপত্তার সর্বোচ্চ নিয়ন্ত্রণ।",
        president: "প্রতিষ্ঠানের সার্বিক অগ্রগতি ও গুরুত্বপূর্ণ কার্যক্রম পর্যবেক্ষণ।",
        secretary: "প্রশাসনিক কার্যক্রম, নোটিশ ও সমন্বয় ব্যবস্থাপনা।",
        treasurer: "প্রতিষ্ঠানের বাজেট, আয়-ব্যয় ও আর্থিক প্রতিবেদন পর্যবেক্ষণ।",
      };
      html = `
        <div class="page-head"><div><h1>${escapeHtml(roleLabel)} ড্যাশবোর্ড</h1><p>${escapeHtml(roleDescriptions[pk])}</p></div><span class="role-pill">🔐 ${escapeHtml(roleLabel)}</span></div>
        ${liveStrip}
        <div class="section-card"><h3>আপনার প্যানেল</h3><p>আপনার নির্ধারিত দায়িত্ব ও অনুমতি অনুযায়ী মেনু থেকে কার্যক্রম পরিচালনা করুন।</p>
        ${pk === "developer" ? '<p><strong>সতর্কতা:</strong> অ্যাকাউন্ট/রোল পরিবর্তন ও সিস্টেম কনফিগারেশন কেবল Developer কর্তৃক অনুমোদিত হবে।</p>' : ""}
        </div>`;
    } else if (pk === "teacher") {
      const data = await loadTeacherDashboard(state.session);
      html = `
        <div class="page-head"><div><h1>শিক্ষক ড্যাশবোর্ড</h1><p>নিজের ক্লাস, রুটিন, উপস্থিতি ও পাঠদানের সারসংক্ষেপ</p></div><span class="role-pill">👨‍🏫 ${escapeHtml(roleLabel)}</span></div>
        ${liveStrip}
        ${renderKpis(data.kpis)}
        <div class="panel-grid">
          <div class="section-card"><h3>সাম্প্রতিক পাঠ ও অগ্রগতি</h3>${renderListOrEmpty(data.lessons, (l) => `<li><div><strong>${escapeHtml(l.title || "পাঠ")}</strong><div style="color:var(--text-muted);font-size:0.8rem;">${escapeHtml(l.dueDate || "")}</div></div><span class="status-tag">পাঠ</span></li>`, "কোনো পাঠ রেকর্ড পাওয়া যায়নি।")}</div>
          <div class="section-card"><h3>নোটিশ বোর্ড</h3>${renderListOrEmpty(data.notices, (n) => `<li><div><strong>${escapeHtml(n.title || "")}</strong></div><span class="status-tag">নোটিশ</span></li>`, "কোনো নোটিশ নেই।")}</div>
        </div>
      `;
    } else if (pk === "accountant") {
      const data = await loadAccountantDashboard(state.session);
      html = `
        <div class="page-head"><div><h1>হিসাবরক্ষক ড্যাশবোর্ড</h1><p>আয়, ব্যয়, বকেয়া ফি ও সর্বশেষ লেনদেন</p></div><span class="role-pill">💰 ${escapeHtml(roleLabel)}</span></div>
        ${renderKpis(data.kpis)}
        <div class="panel-grid">
          <div class="section-card"><h3>সর্বশেষ পেমেন্ট লেনদেন</h3>${renderListOrEmpty(data.payments, (p) => `<li><div><strong>${escapeHtml(p.receiptNo || p.id)}</strong><div style="color:var(--text-muted);font-size:0.8rem;">${escapeHtml(p.paymentMethod || "")}</div></div><span class="status-tag gold">৳ ${toBnNumber(p.amount || 0)}</span></li>`, "কোনো পেমেন্ট লেনদেন নেই।")}</div>
          <div class="section-card"><h3>সাম্প্রতিক ব্যয়</h3>${renderListOrEmpty(data.expenses, (e) => `<li><div><strong>${escapeHtml(e.title || e.category || "ব্যয়")}</strong><div style="color:var(--text-muted);font-size:0.8rem;">${escapeHtml(e.date || "")}</div></div><span class="status-tag warn">৳ ${toBnNumber(e.amount || 0)}</span></li>`, "কোনো ব্যয় রেকর্ড নেই।")}</div>
        </div>
      `;
    } else if (pk === "guardian") {
      const data = await loadGuardianDashboard(state.session);
      html = `
        <div class="page-head"><div><h1>অভিভাবক ড্যাশবোর্ড</h1><p>সন্তানের পড়াশোনা, উপস্থিতি, ফলাফল ও বকেয়া ফি</p></div><span class="role-pill">👨‍👩‍👦 ${escapeHtml(roleLabel)}</span></div>
        ${renderKpis(data.kpis)}
        <div class="panel-grid">
          <div class="section-card"><h3>যুক্ত সন্তানের তথ্য</h3>${renderListOrEmpty(data.children, (c) => `<li><div><strong>${escapeHtml(c.name || "")}</strong><div style="color:var(--text-muted);font-size:0.8rem;">রোল: ${toBnNumber(c.rollNo || "")}</div></div><span class="status-tag">সক্রিয়</span></li>`, "আপনার অ্যাকাউন্টের সাথে এখনো কোনো সন্তান যুক্ত করা হয়নি।")}</div>
          <div class="section-card"><h3>নোটিশ বোর্ড</h3>${renderListOrEmpty(data.notices, (n) => `<li><div><strong>${escapeHtml(n.title || "")}</strong></div><span class="status-tag">নোটিশ</span></li>`, "কোনো নোটিশ নেই।")}</div>
        </div>
      `;
    } else if (pk === "mushref") {
      const data = await loadMushrefDashboard(state.session);
      html = `
        <div class="page-head"><div><h1>মুশরেফ ড্যাশবোর্ড</h1><p>আবাসিক শিক্ষার্থী, রুম/সিট, খাবার ও ছুটির আবেদন</p></div><span class="role-pill">🏠 ${escapeHtml(roleLabel)}</span></div>
        ${liveStrip}
        ${renderKpis(data.kpis)}
        <div class="panel-grid">
          <div class="section-card"><h3>অপেক্ষমাণ ছুটির আবেদন</h3>${renderListOrEmpty(data.leaves, (l) => `<li><div><strong>${escapeHtml(l.studentName || l.studentId || "শিক্ষার্থী")}</strong><div style="color:var(--text-muted);font-size:0.8rem;">${escapeHtml(l.outDate || "")} → ${escapeHtml(l.returnDate || "")}</div></div><span class="status-tag warn">অপেক্ষমাণ</span></li>`, "কোনো অপেক্ষমাণ ছুটির আবেদন নেই।")}</div>
          <div class="section-card"><h3>সাম্প্রতিক গেট যাতায়াত</h3>${renderListOrEmpty(data.gateLogs, (g) => `<li><div><strong>${escapeHtml(g.studentId || "")}</strong></div><span class="status-tag">${g.direction === "in" ? "প্রবেশ" : "বাইরে"}</span></li>`, "কোনো গেট লগ পাওয়া যায়নি।")}</div>
        </div>
      `;
    } else if (pk === "gatekeeper") {
      const data = await loadGatekeeperDashboard(state.session);
      html = `
        <div class="page-head"><div><h1>গেটকিপার ড্যাশবোর্ড</h1><p>শিক্ষার্থী প্রবেশ/বাহির, অনুমোদিত ছুটি ও ভিজিটর রেজিস্টার</p></div><span class="role-pill">🚪 ${escapeHtml(roleLabel)}</span></div>
        ${liveStrip}
        ${renderKpis(data.kpis)}
        <div class="panel-grid">
          <div class="section-card"><h3>অনুমোদিত ছুটির তালিকা (গেট পাস)</h3>${renderListOrEmpty(data.approvedLeaves, (l) => `<li><div><strong>${escapeHtml(l.studentName || l.studentId || "শিক্ষার্থী")}</strong><div style="color:var(--text-muted);font-size:0.8rem;">পাস: ${escapeHtml(l.gatePassId || "ইস্যুকৃত")}</div></div><span class="status-tag gold">অনুমোদিত</span></li>`, "বর্তমানে কোনো অনুমোদিত গেট পাস নেই।")}</div>
          <div class="section-card"><h3>সাম্প্রতিক ভিজিটর রেজিস্টার</h3>${renderListOrEmpty(data.visitors, (v) => `<li><div><strong>${escapeHtml(v.visitorName || "ভিজিটর")}</strong><div style="color:var(--text-muted);font-size:0.8rem;">${escapeHtml(v.purpose || "")}</div></div><span class="status-tag">এন্ট্রি</span></li>`, "কোনো ভিজিটর রেকর্ড নেই।")}</div>
        </div>
      `;
    }

    el("contentArea").innerHTML = html + (showHistory ? renderLeaveHistoryCard(wf) : "");
    const goUsersBtn = el("dashGoUsersBtn");
    if (goUsersBtn) goUsersBtn.onclick = () => navigateTo("admin_users");
    el("contentArea").querySelectorAll("[data-wf-route]").forEach((btn) => {
      btn.onclick = () => navigateTo(btn.getAttribute("data-wf-route"));
    });
    if (showHistory) bindLeaveHistoryFilter(wf);
  } catch (err) {
    renderError(title, err);
  }
}

async function renderCollectionView(item) {
  const colName = item.collection;
  renderLoading(item.label);
  try {
    const rows = await fetchCollectionPreview(colName, state.session, 50);
    let body = "";
    if (rows.length === 0) {
      body = `<div class="state-box"><strong>${escapeHtml(item.label)}</strong> মডিউলে এখনো কোনো রেকর্ড সংরক্ষিত হয়নি।<br><small>Collection: <code>${escapeHtml(colName)}</code></small></div>`;
    } else {
      const sampleKeys = Object.keys(rows[0]).filter((k) => !["createdAt", "updatedAt", "deletedAt", "institutionId"].includes(k)).slice(0, 6);
      body = `<div class="table-wrap"><table><thead><tr>${sampleKeys.map((k) => `<th>${escapeHtml(k)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${sampleKeys.map((k) => `<td>${escapeHtml(typeof r[k] === "object" && r[k] !== null ? JSON.stringify(r[k]) : r[k])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    }
    el("contentArea").innerHTML = `
      <div class="page-head"><div><h1>${escapeHtml(item.label)}</h1><p>লাইভ Firestore কালেকশন: <code>${escapeHtml(colName)}</code></p></div><button class="btn btn-outline btn-sm" id="reloadColBtn">রিফ্রেশ</button></div>
      <div class="section-card">${body}</div>
    `;
    const rb = el("reloadColBtn");
    if (rb) rb.onclick = () => renderCollectionView(item);
  } catch (err) {
    renderError(item.label, err);
  }
}

async function navigateTo(itemId) {
  if (!state.session) return showAuthScreen();
  if (!canAccessPanel(state.session.role, state.panelKey)) {
    el("contentArea").innerHTML = `<div class="section-card"><div class="state-box error">অননুমোদিত অ্যাক্সেস!</div></div>`;
    return;
  }

  const { item } = findNavItemById(state.panelKey, itemId);
  if (item && !isModuleVisibleToPanel(item, state.panelKey)) {
    el("contentArea").innerHTML = `<div class="section-card"><div class="state-box error">এই মডিউলটি বর্তমানে আপনার প্যানেলে প্রদর্শনের জন্য অনুমোদিত নয়।</div></div>`;
    return;
  }
  state.activeItemId = itemId;
  closeMobileSidebar();
  renderSidebar();
  renderBreadcrumb();
  const content = el("contentArea");

  if (item?.governanceFinance) {
    await renderGovernanceFinance(content, state.session);
  } else if (item?.panelSpecial === "connections") {
    renderPanelConnections(content, state.panelKey);
  } else if (state.panelKey === "developer" && item?.adminSpecial === "developer") {
    await renderDeveloperBuilderView(content, state.session);
  } else if (state.panelKey === "developer" && item?.adminSpecial === "guardian_requests") {
    await renderGuardianRequestsView(content, state.session);
  } else if (state.panelKey === "developer" && item?.adminSpecial === "users") {
    await renderAdminUsersView(content, state.session);
  } else if (state.panelKey === "developer" && item?.adminSpecial === "reports") {
    await renderAdminReportsView(content, state.session);
  } else if (state.panelKey === "teacher" && item?.teacherSpecial === "prayer") {
    await renderStaffPrayerView(content, state.session);
  } else if (state.panelKey === "teacher") {
    await renderTeacherModule(content, item?.teacherModule || "dashboard", state.session);
  } else if (state.panelKey === "accountant") {
    await renderAccountantModule(content, item?.accountantModule || "dashboard", state.session);
  } else if (state.panelKey === "guardian" && item?.guardianSpecial === "prayer") {
    await renderGuardianPrayerView(content, state.session);
  } else if (state.panelKey === "guardian") {
    await renderGuardianModule(content, item?.guardianModule || "dashboard", state.session);
  } else if (state.panelKey === "mushref") {
    await renderMushrifModule(content, item?.mushrefModule || "dashboard", state.session);
  } else if (state.panelKey === "gatekeeper") {
    await renderGatekeeperModule(content, item?.gatekeeperModule || "dashboard", state.session);
  } else if (!item || item.id === "dashboard") {
    await renderDashboardView();
  } else if (state.panelKey === "admin" && item.adminModule) {
    await renderAdminModuleView(content, item.adminModule, state.session);
  } else if (state.panelKey === "admin" && item.adminSpecial === "prayer") {
    await renderStaffPrayerView(content, state.session);
  } else if (state.panelKey === "admin" && item.adminSpecial === "users") {
    await renderAdminUsersView(content, state.session);
  } else if (state.panelKey === "admin" && item.adminSpecial === "reports") {
    await renderAdminReportsView(content, state.session);
  } else if (state.panelKey === "admin" && item.adminSpecial === "settings") {
    await renderAdminSettingsView(content, state.session);
  } else if (state.panelKey === "admin" && item.adminSpecial === "guardian_requests") {
    await renderGuardianRequestsView(content, state.session);
  } else if (state.panelKey === "admin" && item.adminSpecial === "developer") {
    await renderDeveloperBuilderView(content, state.session);
  } else if (state.panelKey === "admin" && item.adminSpecial === "operations") {
    await renderOperationsView(content, state.session);
  } else if (state.panelKey === "admin" && item.adminSpecial === "intelligence") {
    await renderIntelligencePanel(content, state.session);
  } else if (item.collection) {
    await renderCollectionView(item);
  }
}

function enterSession(session) {
  const panelKey = resolvePanelKeyForRole(session.role);
  if (!panelKey) {
    showAuthAlert("আপনার অ্যাকাউন্টের সাথে কোনো বৈধ প্যানেল রোল যুক্ত নেই।", "danger");
    showAuthScreen();
    return;
  }
  state.session = session;
  state.panelKey = panelKey;
  state.activeItemId = "dashboard";

  showAppShell();
  renderHeaderAndProfile();
  syncInstitutionBranding(session.institutionId);
  renderSidebar();
  renderBreadcrumb();
  loadSystemModulePanelAssignments(session).then(map => { state.modulePanelAccess = map || {}; renderSidebar(); }).catch(() => {});
  refreshNotifications();
  startNotificationPolling();
  renderDashboardView();
}

function bindEvents() {
  el("tabLogin").onclick = () => switchAuthTab("login");
  el("tabRegister").onclick = () => switchAuthTab("register");

  el("loginForm").onsubmit = async (e) => {
    e.preventDefault();
    hideAuthAlert();
    if (!isFirebaseConfigured()) {
      showAuthAlert("Firebase কনফিগারেশন এখনো সম্পন্ন হয়নি। public/js/firebase-config.js ফাইলে আপনার প্রজেক্টের তথ্য বসান।", "warning");
      return;
    }
    try {
      const btn = el("loginSubmitBtn");
      btn.disabled = true;
      btn.textContent = "যাচাই হচ্ছে...";
      const session = await loginWithEmail(el("loginIdentifier").value.trim(), el("loginPassword").value);
      enterSession(session);
    initTopbarClock(session);
    if (isBiometricLocked() && el("bioLockOverlay")) {
      el("bioLockOverlay").classList.remove("hidden");
    }
    } catch (err) {
      const msg = String(err.message || "");
      if (msg.includes("pending")) showAuthAlert("আপনার অ্যাকাউন্টটি এখনো Pending অবস্থায় আছে। অ্যাডমিন অনুমোদনের পর লগইন করুন।", "warning");
      else if (msg.includes("suspended")) showAuthAlert("আপনার অ্যাকাউন্টটি সাময়িকভাবে স্থগিত (Suspended) করা হয়েছে।", "danger");
      else if (msg.includes("disabled")) showAuthAlert("আপনার অ্যাকাউন্টটি নিষ্ক্রিয় (Disabled) করা হয়েছে।", "danger");
      else showAuthAlert(`লগইন ব্যর্থ হয়েছে: ${msg}`, "danger");
    } finally {
      const btn = el("loginSubmitBtn");
      btn.disabled = false;
      btn.textContent = "লগইন করুন";
    }
  };

  el("registerForm").onsubmit = async (e) => {
    e.preventDefault();
    hideAuthAlert();
    if (!isFirebaseConfigured()) {
      showAuthAlert("Firebase কনফিগারেশন এখনো সম্পন্ন হয়নি।", "warning");
      return;
    }
    try {
      await selfRegister({
        displayName: el("regName").value.trim(),
        phone: el("regPhone").value.trim(),
        email: el("regEmail").value.trim(),
        password: el("regPassword").value,
      });
      showAuthAlert("রেজিস্ট্রেশন সফল! অ্যাকাউন্ট Pending অবস্থায় আছে।", "success");
      switchAuthTab("login");
    } catch (err) {
      showAuthAlert(`রেজিস্ট্রেশন ব্যর্থ হয়েছে: ${err.message}`, "danger");
    }
  };

  el("forgotPassBtn").onclick = async () => {
    const email = el("loginIdentifier").value.trim();
    if (!email) return showAuthAlert("প্রথমে Email লিখুন।", "info");
    if (!isFirebaseConfigured()) return showAuthAlert("Firebase কনফিগারেশন সম্পন্ন করুন।", "warning");
    try {
      await requestPasswordReset(email);
      showAuthAlert("পাসওয়ার্ড রিসেট লিংক পাঠানো হয়েছে।", "success");
    } catch (err) {
      showAuthAlert(`রিসেট লিংক পাঠানো যায়নি: ${err.message}`, "danger");
    }
  };

  el("hamburgerBtn").onclick = () => {
    el("sidebar").classList.toggle("open");
    el("sidebarOverlay").classList.toggle("open");
  };
  el("sidebarOverlay").onclick = closeMobileSidebar;

  const doLogout = async () => {
    try {
      clearDashboardCache();
      await logoutUser();
    } catch { /* ignore */ }
    state.session = null;
    state.panelKey = null;
    showAuthScreen();
  };
  el("sidebarLogoutBtn").onclick = doLogout;
  el("menuLogoutBtn").onclick = doLogout;

  const notifBtn = el("notifBtn");
  const notifMenu = el("notifMenu");
  const notifRefreshBtn = el("notifRefreshBtn");
  const profileBtn = el("profileBtn");
  const profileMenu = el("profileMenu");

  if (notifBtn && notifMenu) {
    notifBtn.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const willOpen = notifMenu.classList.contains("hidden");
      notifMenu.classList.toggle("hidden", !willOpen);
      notifBtn.setAttribute("aria-expanded", willOpen ? "true" : "false");
      if (profileMenu) profileMenu.classList.add("hidden");
      if (willOpen) await refreshNotifications();
    });
    notifMenu.addEventListener("click", (e) => {
      e.stopPropagation();
    });
  }
  if (notifRefreshBtn) {
    notifRefreshBtn.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      clearDashboardCache();
      await refreshNotifications();
    });
  }
  if (profileBtn && profileMenu) {
    profileBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      profileMenu.classList.toggle("hidden");
      if (notifMenu) notifMenu.classList.add("hidden");
      if (notifBtn) notifBtn.setAttribute("aria-expanded", "false");
    });
  }
  el("refreshDashBtn").onclick = () => {
    clearDashboardCache();
    navigateTo(state.activeItemId);
    refreshNotifications();
    el("profileMenu").classList.add("hidden");
  };


  // Fingerprint Quick-Lock / Unlock wiring
  const bioBtn = el("bioLockBtn");
  const bioOverlay = el("bioLockOverlay");
  const bioUnlockBtn = el("bioUnlockBtn");
  const bioFallbackLogoutBtn = el("bioFallbackLogoutBtn");
  if (bioBtn) {
    const syncBioLabel = () => {
      bioBtn.textContent = isBiometricEnabled() ? "🔒 লক করুন" : "👆 ফিঙ্গারপ্রিন্ট";
    };
    syncBioLabel();
    bioBtn.onclick = async () => {
      if (!isBiometricSupported()) {
        alert("এই ব্রাউজার/ডিভাইসে ফিঙ্গারপ্রিন্ট সাপোর্ট পাওয়া যায়নি।");
        return;
      }
      if (!isBiometricEnabled()) {
        try {
          await enableBiometricLock(state.session?.email || "user@madrasa.org");
          syncBioLabel();
          alert("ফিঙ্গারপ্রিন্ট লক চালু হয়েছে! এখন থেকে 🔒 চাপলেই লক/আনলক করতে পারবেন।");
        } catch (err) {
          alert(`ফিঙ্গারপ্রিন্ট চালু করা যায়নি: ${err.message}`);
        }
      } else {
        markBiometricLocked(true);
        if (bioOverlay) bioOverlay.classList.remove("hidden");
      }
    };
    if (bioUnlockBtn) {
      bioUnlockBtn.onclick = async () => {
        try {
          await unlockWithBiometric();
          if (bioOverlay) bioOverlay.classList.add("hidden");
        } catch (err) {
          alert(`আনলক ব্যর্থ হয়েছে: ${err.message}`);
        }
      };
    }
    if (bioFallbackLogoutBtn) {
      bioFallbackLogoutBtn.onclick = async () => {
        await disableBiometricLock();
        if (bioOverlay) bioOverlay.classList.add("hidden");
        syncBioLabel();
        doLogout();
      };
    }
  }

  document.addEventListener("click", (e) => {
    const nm = el("notifMenu");
    const nb = el("notifBtn");
    const pm = el("profileMenu");
    const pb = el("profileBtn");
    if (nm && nb && !nm.contains(e.target) && !nb.contains(e.target)) {
      nm.classList.add("hidden");
      nb.setAttribute("aria-expanded", "false");
    }
    if (pm && pb && !pm.contains(e.target) && !pb.contains(e.target)) {
      pm.classList.add("hidden");
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (el("notifMenu")) el("notifMenu").classList.add("hidden");
      if (el("notifBtn")) el("notifBtn").setAttribute("aria-expanded", "false");
      if (el("profileMenu")) el("profileMenu").classList.add("hidden");
    }
  });
}

function init() {
  bindEvents();
  if (!isFirebaseConfigured()) {
    showAuthScreen();
    showAuthAlert("Firebase Configuration Required: public/js/firebase-config.js ফাইলে আপনার প্রজেক্টের কী বসান।", "info");
    return;
  }
  watchAuthSession((session) => {
    if (!session) return showAuthScreen();
    if (session.accountStatus !== "active") {
      showAuthScreen();
      showAuthAlert(`আপনার অ্যাকাউন্ট স্ট্যাটাস '${session.accountStatus}'।`, "warning");
      return;
    }
    enterSession(session);
    initTopbarClock(session);
    if (isBiometricLocked() && el("bioLockOverlay")) {
      el("bioLockOverlay").classList.remove("hidden");
    }
  });
}

init();


// Live Bengali Clock & Date controlled from Admin Settings
let _clockTimer = null;
let _clockSettings = { topbarClockMode: "all", topbarClockPanels: ["admin", "teacher", "guardian"] };

function shouldShowClock(panelKey) {
  const mode = _clockSettings.topbarClockMode || "all";
  if (mode === "off") return false;
  if (mode === "all") return true;
  if (mode === "admin_only") return panelKey === "admin";
  if (mode === "staff_only") return panelKey !== "guardian";
  if (mode === "custom") {
    const arr = Array.isArray(_clockSettings.topbarClockPanels) ? _clockSettings.topbarClockPanels : [];
    return arr.includes(panelKey);
  }
  return true;
}

function updateClockText() {
  const box = el("topbarClock");
  if (!box) return;
  if (!state.panelKey || !shouldShowClock(state.panelKey)) {
    box.classList.add("hidden");
    return;
  }
  box.classList.remove("hidden");
  const now = new Date();
  const months = ["জানুয়ারি","ফেব্রুয়ারি","মার্চ","এপ্রিল","মে","জুন","জুলাই","আগস্ট","সেপ্টেম্বর","অক্টোবর","নভেম্বর","ডিসেম্বর"];
  const bn = (n) => String(n).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[d]);
  let h = now.getHours();
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  const min = String(now.getMinutes()).padStart(2, "0");
  const sec = String(now.getSeconds()).padStart(2, "0");
  box.textContent = `📅 ${bn(now.getDate())} ${months[now.getMonth()]} ${bn(now.getFullYear())} • ⏰ ${bn(h)}:${bn(min)}:${bn(sec)} ${ampm}`;
}

window.applyTopbarClockSettings = (s) => {
  if (s) {
    _clockSettings = {
      topbarClockMode: s.topbarClockMode || "all",
      topbarClockPanels: Array.isArray(s.topbarClockPanels) ? s.topbarClockPanels : ["admin", "teacher", "guardian"],
    };
  }
  updateClockText();
};

async function initTopbarClock(session) {
  try {
    const s = await loadInstitutionSettings(session.institutionId);
    window.applyTopbarClockSettings(s);
  } catch {
    updateClockText();
  }
  if (!_clockTimer) _clockTimer = setInterval(updateClockText, 1000);
}
