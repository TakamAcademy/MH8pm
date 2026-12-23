/**
 * Standalone Notification Management UI
 * Renders:
 *  1. Top-of-Dashboard live alert center (red/yellow badges) + active leave journey strip
 *  2. Full "সব নোটিফিকেশন দেখুন" center view with filters, mark-all-read, quick announcements & leave tracker
 *  3. Reusable 4-step Leave Application Journey Card (Guardian -> Teacher -> Mushrif/Admin -> Gatekeeper)
 */
import { toBnNumber } from "../dashboard-service.js";
import {
  formatRelativeTimeBn,
  detectNotificationCategory,
  categoryLabelBn,
  resolveNotificationPriority,
  resolveTargetNavItem,
  isUnreadByUser,
  markNotificationRead,
  markAllNotificationsRead,
  createNotification,
} from "./notification.service.js";

function esc(v) {
  return String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Returns normalized 4-step journey state for a leave_requests document.
 * Clearly separates "approved_for_gate" (approved but NOT exited yet) from "exited" (gate pass issued & left).
 */
export function describeLeaveJourney(leave) {
  const st = String(leave?.status || "pending_teacher").toLowerCase();
  const trail = Array.isArray(leave?.workflowTrail) ? leave.workflowTrail : [];
  const hasStep = (name) => trail.some((t) => String(t?.step || "").toLowerCase().includes(name));

  // Step 1: Guardian (submitted)
  const stepGuardian = {
    label: "অভিভাবক",
    state: "done",
    text: leave?.requestedByName ? `${leave.requestedByName} আবেদন করেছেন` : "আবেদন জমা হয়েছে",
  };

  // Step 2: Teacher
  let stepTeacher = { label: "শিক্ষক", state: "waiting", text: "অপেক্ষমাণ" };
  if (st === "pending_teacher") {
    stepTeacher = { label: "শিক্ষক", state: "active-yellow", text: "শিক্ষকের কাছে আছে (পেন্ডিং)" };
  } else if (st === "rejected" && !hasStep("approver") && !leave?.finalDecisionByRole) {
    stepTeacher = { label: "শিক্ষক", state: "rejected", text: "শিক্ষক প্রত্যাখ্যান করেছেন" };
  } else {
    stepTeacher = { label: "শিক্ষক", state: "done", text: "মুশরেফের কাছে পাঠানো হয়েছে" };
  }

  // Step 3: Mushrif / Admin
  let stepApprover = { label: "মুশরেফ/অ্যাডমিন", state: "waiting", text: "অপেক্ষমাণ" };
  if (st === "pending_teacher") {
    stepApprover = { label: "মুশরেফ/অ্যাডমিন", state: "waiting", text: "এখনো পৌঁছায়নি" };
  } else if (st === "pending_mushref" || st === "pending_admin") {
    stepApprover = { label: "মুশরেফ/অ্যাডমিন", state: "active-yellow", text: "সিদ্ধান্ত পেন্ডিং আছে" };
  } else if (st === "rejected" && (hasStep("approver") || leave?.finalDecisionByRole)) {
    stepApprover = { label: "মুশরেফ/অ্যাডমিন", state: "rejected", text: "প্রত্যাখ্যাত হয়েছে" };
  } else if (["approved", "approved_for_gate", "gate_held", "exited", "returned", "completed"].includes(st)) {
    stepApprover = { label: "মুশরেফ/অ্যাডমিন", state: "done", text: "অনুমোদিত হয়েছে" };
  }

  // Step 4: Gatekeeper (strictly distinguishes approved_for_gate vs exited vs gate_held vs returned)
  let stepGate = { label: "গেটকিপার", state: "waiting", text: "এখনো পৌঁছায়নি" };
  let overallBadge = { cls: "alert-pill-yellow", text: "প্রক্রিয়াধীন" };

  if (st === "pending_teacher") {
    overallBadge = { cls: "alert-pill-yellow", text: "শিক্ষকের কাছে পেন্ডিং" };
  } else if (st === "pending_mushref" || st === "pending_admin") {
    overallBadge = { cls: "alert-pill-yellow", text: "মুশরেফ/অ্যাডমিনের কাছে পেন্ডিং" };
  } else if (st === "rejected") {
    stepGate = { label: "গেটকিপার", state: "waiting", text: "প্রযোজ্য নয় (প্রত্যাখ্যাত)" };
    overallBadge = { cls: "alert-pill-red", text: "প্রত্যাখ্যাত" };
  } else if (st === "approved" || st === "approved_for_gate") {
    stepGate = { label: "গেটকিপার", state: "active-yellow", text: "যাচাই বাকি — এখনো ছাড়েননি" };
    overallBadge = { cls: "alert-pill-yellow", text: "অনুমোদিত (গেটে অপেক্ষমাণ)" };
  } else if (st === "gate_held") {
    stepGate = { label: "গেটকিপার", state: "rejected", text: "গেটকিপার ছাড়েননি / স্থগিত" };
    overallBadge = { cls: "alert-pill-red", text: "গেটকিপার ছাড়েননি" };
  } else if (st === "exited") {
    stepGate = { label: "গেটকিপার", state: "gate-pass", text: "গেট পাস — বের হয়ে গেছে" };
    overallBadge = { cls: "alert-pill-red", text: "গেট পাস: বের হয়ে গেছে" };
  } else if (st === "returned" || st === "completed") {
    stepGate = { label: "গেটকিপার", state: "done", text: "মাদ্রাসায় ফিরে এসেছে" };
    overallBadge = { cls: "alert-pill-green", text: "ফিরে এসেছে" };
  }

  return {
    steps: [stepGuardian, stepTeacher, stepApprover, stepGate],
    overallBadge,
  };
}

export function buildLeaveJourneyCardHtml(leave) {
  const { steps, overallBadge } = describeLeaveJourney(leave);
  const studentLabel = esc(leave.studentName || leave.studentId || "শিক্ষার্থী");
  const dateRange = [leave.startDate, leave.endDate].filter(Boolean).join(" → ");
  const note = leave.gateHoldReason || leave.finalDecisionRemarks || leave.reason || "";

  return `
    <div class="leave-journey-card">
      <div class="leave-journey-head">
        <div>
          <strong>${studentLabel}</strong>
          ${leave.className ? `<span class="leave-meta-muted"> • ${esc(leave.className)}</span>` : ""}
          ${dateRange ? `<div class="leave-meta-muted">তারিখ: ${esc(dateRange)}</div>` : ""}
        </div>
        <span class="alert-pill ${overallBadge.cls}">${esc(overallBadge.text)}</span>
      </div>
      <div class="leave-stepper">
        ${steps.map((s) => `
          <div class="leave-step leave-step--${s.state}">
            <div class="leave-step-dot"></div>
            <div class="leave-step-body">
              <div class="leave-step-title">${esc(s.label)}</div>
              <div class="leave-step-text">${esc(s.text)}</div>
            </div>
          </div>
        `).join("")}
      </div>
      ${note ? `<div class="leave-journey-note">মন্তব্য: ${esc(note)}</div>` : ""}
    </div>
  `;
}

export function renderDashboardAlertHost(hostEl, session, items, leaves, panelKey, callbacks = {}) {
  if (!hostEl) return;
  const uid = session?.uid;
  const activeLeaves = (leaves || []).slice(0, 4);
  const urgentItems = (items || []).filter((n) => n.actionRequired === true && n.actionCompleted !== true);
  const unreadItems = (items || []).filter((n) => isUnreadByUser(n, uid));
  const topAlerts = (items || []).slice(0, 5);

  if (!topAlerts.length && !activeLeaves.length) {
    hostEl.classList.add("hidden");
    hostEl.innerHTML = "";
    return;
  }

  hostEl.classList.remove("hidden");
  hostEl.innerHTML = `
    <section class="dashboard-alert-box">
      <div class="dashboard-alert-head">
        <div class="dashboard-alert-title-wrap">
          <span class="dashboard-alert-title">🔔 লাইভ অ্যালার্ট ও নোটিফিকেশন কেন্দ্র</span>
          ${urgentItems.length ? `<span class="alert-pill alert-pill-red">জরুরি / অ্যাকশন বাকি: ${toBnNumber(urgentItems.length)}</span>` : ""}
          ${unreadItems.length ? `<span class="alert-pill alert-pill-yellow">নতুন / অপঠিত: ${toBnNumber(unreadItems.length)}</span>` : ""}
          ${!urgentItems.length && !unreadItems.length ? `<span class="alert-pill alert-pill-green">সব পড়া হয়েছে</span>` : ""}
        </div>
        <button type="button" class="btn-mini btn-mini-outline" data-notif-open-center="1">সব নোটিফিকেশন দেখুন</button>
      </div>

      ${topAlerts.length ? `
        <div class="dashboard-alert-list">
          ${topAlerts.map((n) => {
            const pri = resolveNotificationPriority(n);
            const cat = detectNotificationCategory(n);
            const badgeText = pri === "red" ? "অ্যাকশন বাকি" : (pri === "yellow" ? "নতুন" : "সম্পন্ন");
            const badgeCls = pri === "red" ? "alert-pill-red" : (pri === "yellow" ? "alert-pill-yellow" : "alert-pill-green");
            const targetId = resolveTargetNavItem(n, panelKey);
            return `
              <div class="dashboard-alert-row dashboard-alert-row--${pri}">
                <div class="dashboard-alert-row-main">
                  <div class="dashboard-alert-row-top">
                    <span class="alert-pill ${badgeCls}">${esc(badgeText)}</span>
                    <span class="alert-cat-tag">${esc(categoryLabelBn(cat))}</span>
                    <span class="alert-time">${esc(formatRelativeTimeBn(n.createdAt || n.timestamp))}</span>
                  </div>
                  <div class="dashboard-alert-row-title">${esc(n.title || "বিজ্ঞপ্তি")}</div>
                  ${n.body ? `<div class="dashboard-alert-row-body">${esc(n.body)}</div>` : ""}
                </div>
                <div class="dashboard-alert-row-actions">
                  <button type="button" class="btn-mini btn-mini-primary" data-notif-go="${esc(targetId)}" data-notif-id="${esc(n.id)}">দেখুন</button>
                </div>
              </div>
            `;
          }).join("")}
        </div>
      ` : ""}

      ${activeLeaves.length ? `
        <div class="dashboard-leave-tracker">
          <div class="dashboard-leave-tracker-head">
            <span>🚪 ছুটির আবেদনের লাইভ অবস্থা (শুরু থেকে গেট পাস পর্যন্ত)</span>
            <button type="button" class="link-btn" data-notif-go="${esc(resolveTargetNavItem({ category: "leave" }, panelKey))}">সব ছুটি দেখুন →</button>
          </div>
          <div class="leave-journey-grid">
            ${activeLeaves.map((l) => buildLeaveJourneyCardHtml(l)).join("")}
          </div>
        </div>
      ` : ""}
    </section>
  `;

  hostEl.querySelector("[data-notif-open-center]")?.addEventListener("click", () => {
    callbacks.onOpenCenter?.();
  });

  hostEl.querySelectorAll("[data-notif-go]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const targetId = btn.dataset.notifGo;
      const notifId = btn.dataset.notifId;
      if (notifId) {
        await markNotificationRead(session, notifId);
        callbacks.onRefresh?.();
      }
      if (targetId) callbacks.onNavigate?.(targetId);
    });
  });
}

export function renderNotificationCenterView(container, session, items, leaves, panelKey, callbacks = {}) {
  const uid = session?.uid;
  const canAnnounce = ["admin", "super_admin", "mushref"].includes(session?.role);
  let activeFilter = "all";

  function draw() {
    const filtered = (items || []).filter((n) => {
      if (activeFilter === "all") return true;
      if (activeFilter === "unread") return isUnreadByUser(n, uid);
      if (activeFilter === "urgent") return n.actionRequired === true && n.actionCompleted !== true;
      return detectNotificationCategory(n) === activeFilter;
    });

    const filters = [
      { id: "all", label: `সব (${toBnNumber((items || []).length)})` },
      { id: "urgent", label: `অ্যাকশন বাকি (${toBnNumber((items || []).filter((n) => n.actionRequired && !n.actionCompleted).length)})` },
      { id: "unread", label: `অপঠিত (${toBnNumber((items || []).filter((n) => isUnreadByUser(n, uid)).length)})` },
      { id: "leave", label: "ছুটি" },
      { id: "gate", label: "গেট ও যাতায়াত" },
      { id: "homework", label: "হোমওয়ার্ক" },
      { id: "notice", label: "প্রশাসনিক ঘোষণা" },
    ];

    container.innerHTML = `
      <div class="page-head">
        <div>
          <h1>🔔 নোটিফিকেশন ও অ্যাকশন কেন্দ্র</h1>
          <p>সব প্যানেলের লাইভ বিজ্ঞপ্তি, প্রশাসনিক ঘোষণা ও ছুটির আবেদনের পূর্ণ গতিপথ এক জায়গায়।</p>
        </div>
        <button type="button" id="ncMarkAllBtn" class="btn-mini btn-mini-primary">সব পড়া হয়েছে চিহ্নিত করুন</button>
      </div>

      ${canAnnounce ? `
        <section class="section-card" style="margin-bottom:16px;">
          <h3 style="margin-top:0;">📢 নতুন প্রশাসনিক ঘোষণা পাঠান</h3>
          <form id="ncAnnounceForm" class="nc-announce-form">
            <input id="ncAnnTitle" type="text" placeholder="ঘোষণার শিরোনাম (যেমন: আগামীকালের বিশেষ নির্দেশনা)" required />
            <input id="ncAnnBody" type="text" placeholder="সংক্ষিপ্ত বার্তা লিখুন" required />
            <select id="ncAnnTarget">
              <option value="all">সবার জন্য (সব প্যানেল)</option>
              <option value="teacher">শুধু শিক্ষক</option>
              <option value="guardian">শুধু অভিভাবক</option>
              <option value="mushref">শুধু মুশরেফ</option>
              <option value="gatekeeper">শুধু গেটকিপার</option>
              <option value="accountant">শুধু হিসাবরক্ষক</option>
            </select>
            <select id="ncAnnPriority">
              <option value="normal">সাধারণ (হলুদ ব্যাজ)</option>
              <option value="urgent">জরুরি / অ্যাকশন প্রয়োজন (লাল ব্যাজ)</option>
            </select>
            <button type="submit" class="btn-mini btn-mini-primary">পাঠান</button>
          </form>
        </section>
      ` : ""}

      <div class="notif-chip-bar">
        ${filters.map((f) => `
          <button type="button" class="notif-chip ${activeFilter === f.id ? "active" : ""}" data-nc-filter="${f.id}">${esc(f.label)}</button>
        `).join("")}
      </div>

      <section class="section-card" style="margin-bottom:16px;">
        ${filtered.length ? `
          <div class="dashboard-alert-list">
            ${filtered.map((n) => {
              const pri = resolveNotificationPriority(n);
              const cat = detectNotificationCategory(n);
              const badgeCls = pri === "red" ? "alert-pill-red" : (pri === "yellow" ? "alert-pill-yellow" : "alert-pill-green");
              const badgeText = pri === "red" ? "জরুরি / অ্যাকশন বাকি" : (pri === "yellow" ? "অপঠিত" : "পড়া হয়েছে");
              const targetId = resolveTargetNavItem(n, panelKey);
              return `
                <div class="dashboard-alert-row dashboard-alert-row--${pri}">
                  <div class="dashboard-alert-row-main">
                    <div class="dashboard-alert-row-top">
                      <span class="alert-pill ${badgeCls}">${esc(badgeText)}</span>
                      <span class="alert-cat-tag">${esc(categoryLabelBn(cat))}</span>
                      <span class="alert-time">${esc(formatRelativeTimeBn(n.createdAt || n.timestamp))}</span>
                    </div>
                    <div class="dashboard-alert-row-title">${esc(n.title || "বিজ্ঞপ্তি")}</div>
                    ${n.body ? `<div class="dashboard-alert-row-body">${esc(n.body)}</div>` : ""}
                  </div>
                  <div class="dashboard-alert-row-actions">
                    <button type="button" class="btn-mini btn-mini-primary" data-nc-go="${esc(targetId)}" data-nc-id="${esc(n.id)}">সংশ্লিষ্ট পেজে যান</button>
                    ${isUnreadByUser(n, uid) ? `<button type="button" class="btn-mini btn-mini-outline" data-nc-read="${esc(n.id)}">পড়া হয়েছে</button>` : ""}
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        ` : `<div class="state-box">এই ফিল্টারে কোনো নোটিফিকেশন পাওয়া যায়নি।</div>`}
      </section>

      <section class="section-card">
        <h3 style="margin-top:0;">🚪 ছুটির আবেদনের পূর্ণ লাইভ ট্র্যাকার (অভিভাবক → শিক্ষক → মুশরেফ/অ্যাডমিন → গেটকিপার)</h3>
        ${(leaves || []).length
          ? `<div class="leave-journey-grid">${leaves.map((l) => buildLeaveJourneyCardHtml(l)).join("")}</div>`
          : `<div class="state-box">এখনো কোনো ছুটির আবেদন পাওয়া যায়নি।</div>`}
      </section>
    `;

    container.querySelectorAll("[data-nc-filter]").forEach((b) => {
      b.onclick = () => {
        activeFilter = b.dataset.ncFilter;
        draw();
      };
    });

    container.querySelector("#ncMarkAllBtn")?.addEventListener("click", async () => {
      await markAllNotificationsRead(session, items);
      callbacks.onRefresh?.();
    });

    container.querySelectorAll("[data-nc-read]").forEach((b) => {
      b.onclick = async () => {
        await markNotificationRead(session, b.dataset.ncRead);
        callbacks.onRefresh?.();
      };
    });

    container.querySelectorAll("[data-nc-go]").forEach((b) => {
      b.onclick = async () => {
        if (b.dataset.ncId) await markNotificationRead(session, b.dataset.ncId);
        callbacks.onRefresh?.();
        callbacks.onNavigate?.(b.dataset.ncGo);
      };
    });

    container.querySelector("#ncAnnounceForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = container.querySelector("#ncAnnTitle").value.trim();
      const body = container.querySelector("#ncAnnBody").value.trim();
      const target = container.querySelector("#ncAnnTarget").value;
      const priority = container.querySelector("#ncAnnPriority").value;
      await createNotification(session, {
        title,
        body,
        category: "notice",
        priority,
        actionRequired: priority === "urgent",
        targetRoles: [target],
      });
      callbacks.onRefresh?.();
    });
  }

  draw();
}
