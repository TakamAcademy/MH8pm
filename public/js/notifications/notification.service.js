/**
 * Standalone Notification Management Service
 * Centralizes notification fetching, unread/action badges, Bangla relative time,
 * module deep-link mapping, read-state updates, and leave-journey reads across all 6 panels.
 */
import {
  collection,
  doc,
  getDocs,
  addDoc,
  updateDoc,
  query,
  where,
  limit,
  serverTimestamp,
  arrayUnion,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { db } from "../firebase-init.js";
import { toBnNumber } from "../dashboard-service.js";
import { PANEL_NAVIGATION } from "../navigation-config.js";

function toMillis(val) {
  if (!val) return 0;
  if (typeof val === "number") return val;
  if (typeof val.toMillis === "function") return val.toMillis();
  if (typeof val.seconds === "number") return val.seconds * 1000;
  const parsed = Date.parse(String(val));
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function formatRelativeTimeBn(val) {
  const ms = toMillis(val);
  if (!ms) return "এইমাত্র";
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return "এইমাত্র";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${toBnNumber(diffMin)} মিনিট আগে`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${toBnNumber(diffHr)} ঘণ্টা আগে`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${toBnNumber(diffDay)} দিন আগে`;
  try {
    return new Date(ms).toLocaleDateString("bn-BD");
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

export function detectNotificationCategory(n) {
  const explicit = String(n?.category || n?.sourceModule || "").toLowerCase();
  if (["leave", "leave_requests"].includes(explicit)) return "leave";
  if (["homework", "lessons"].includes(explicit)) return "homework";
  if (["gate", "gate_logs", "exit", "return"].includes(explicit)) return "gate";
  if (["fee", "fees", "payment", "invoices", "dues"].includes(explicit)) return "fee";
  if (["complaint", "complaints"].includes(explicit)) return "complaint";
  if (["notice", "notices", "announcement"].includes(explicit)) return "notice";

  const text = `${n?.title || ""} ${n?.body || ""}`.toLowerCase();
  if (n?.leaveId || /ছুটি|leave|অনুমোদন|গেট পাস|প্রত্যাখ্যাত/.test(text)) {
    if (/গেট|exit|return|বের|ফিরে|স্থগিত|হস্তান্তর/.test(text)) return "gate";
    return "leave";
  }
  if (/হোমওয়ার্ক|homework|বাড়ির কাজ|পাঠ/.test(text)) return "homework";
  if (/গেট|exit|return|বাইরে|হস্তান্তর/.test(text)) return "gate";
  if (/ফি|বকেয়া|বেতন|পেমেন্ট|রসিদ|fee/.test(text)) return "fee";
  if (/অভিযোগ|complaint/.test(text)) return "complaint";
  if (/ঘোষণা|নোটিশ|নির্দেশনা|notice/.test(text)) return "notice";
  return "general";
}

export function categoryLabelBn(cat) {
  const map = {
    leave: "ছুটির আবেদন",
    homework: "হোমওয়ার্ক",
    gate: "গেট ও যাতায়াত",
    fee: "ফি ও হিসাব",
    complaint: "অভিযোগ",
    notice: "প্রশাসনিক ঘোষণা",
    general: "বিজ্ঞপ্তি",
  };
  return map[cat] || "বিজ্ঞপ্তি";
}

export function resolveNotificationPriority(n) {
  if (n?.priority === "urgent" || (n?.actionRequired === true && n?.actionCompleted !== true)) {
    return "red";
  }
  if (n?.priority === "warning" || n?.isRead !== true) {
    return "yellow";
  }
  return "green";
}

export function resolveTargetNavItem(n, panelKey) {
  const cat = detectNotificationCategory(n);
  const byPanel = {
    admin: {
      leave: "leave_requests",
      gate: "leave_requests",
      homework: "lessons",
      fee: "finance_overview",
      complaint: "complaints",
      notice: "notices",
      general: "notifications",
    },
    teacher: {
      leave: "t_leave",
      gate: "t_leave",
      homework: "t_homework",
      fee: "dashboard",
      complaint: "t_comm",
      notice: "t_comm",
      general: "notifications",
    },
    accountant: {
      leave: "dashboard",
      gate: "dashboard",
      homework: "dashboard",
      fee: "acc_dues",
      complaint: "acc_corrections",
      notice: "dashboard",
      general: "notifications",
    },
    guardian: {
      leave: "g_leave",
      gate: "g_residential",
      homework: "g_homework",
      fee: "g_fees",
      complaint: "g_comm",
      notice: "g_comm",
      general: "notifications",
    },
    mushref: {
      leave: "m_leave",
      gate: "m_exit_return",
      homework: "dashboard",
      fee: "dashboard",
      complaint: "m_discipline",
      notice: "dashboard",
      general: "notifications",
    },
    gatekeeper: {
      leave: "gk_leaves",
      gate: "gk_exit",
      homework: "dashboard",
      fee: "dashboard",
      complaint: "gk_incidents",
      notice: "dashboard",
      general: "notifications",
    },
  };
  return n?.targetRoute || byPanel[panelKey]?.[cat] || "dashboard";
}

export function isUnreadByUser(n, uid) {
  if (n?.isRead === true) return false;
  const readBy = Array.isArray(n?.readBy) ? n.readBy : [];
  return !readBy.includes(uid);
}

export async function fetchNotifications(session, maxRows = 60) {
  if (!session?.institutionId) return [];
  try {
    const q = query(
      collection(db, "notifications"),
      where("institutionId", "==", session.institutionId),
      limit(maxRows)
    );
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const role = session.role;
    const isAdminLike = role === "admin" || role === "super_admin";

    const filtered = rows.filter((n) => {
      const uids = Array.isArray(n.targetUids) ? n.targetUids : [];
      const roles = Array.isArray(n.targetRoles) ? n.targetRoles : [];
      if (uids.includes(session.uid)) return true;
      if (roles.includes("all")) return true;
      if (roles.includes(role)) return true;
      if (isAdminLike && (roles.includes("admin") || roles.includes("super_admin"))) return true;
      return false;
    });

    filtered.sort((a, b) => toMillis(b.createdAt || b.timestamp) - toMillis(a.createdAt || a.timestamp));
    return filtered;
  } catch {
    return [];
  }
}

export function computeModuleBadges(items, panelKey, uid) {
  const byItemId = {};
  const byParentId = {};

  (items || []).forEach((n) => {
    const urgent = n.actionRequired === true && n.actionCompleted !== true;
    const unread = isUnreadByUser(n, uid);
    if (!urgent && !unread) return;

    const targetId = resolveTargetNavItem(n, panelKey);
    if (!byItemId[targetId]) {
      byItemId[targetId] = { total: 0, urgent: 0, unread: 0 };
    }
    byItemId[targetId].total += 1;
    if (urgent) byItemId[targetId].urgent += 1;
    if (unread) byItemId[targetId].unread += 1;
  });

  // Roll child counts up to parent groups so collapsed sidebar groups also show red badges
  const navList = PANEL_NAVIGATION[panelKey] || [];
  navList.forEach((group) => {
    if (!Array.isArray(group.children)) return;
    let total = 0;
    let urgent = 0;
    let unread = 0;
    group.children.forEach((child) => {
      const c = byItemId[child.id];
      if (c) {
        total += c.total;
        urgent += c.urgent;
        unread += c.unread;
      }
    });
    if (total > 0) {
      byParentId[group.id] = { total, urgent, unread };
    }
  });

  return { byItemId, byParentId };
}

export async function markNotificationRead(session, notifId) {
  if (!session?.uid || !notifId) return;
  try {
    await updateDoc(doc(db, "notifications", notifId), {
      readBy: arrayUnion(session.uid),
      updatedAt: serverTimestamp(),
      updatedBy: session.uid,
    });
  } catch {
    // Non-blocking UI feedback
  }
}

export async function markAllNotificationsRead(session, items) {
  if (!session?.uid || !Array.isArray(items)) return;
  const unreadItems = items.filter((n) => isUnreadByUser(n, session.uid));
  await Promise.allSettled(unreadItems.map((n) => markNotificationRead(session, n.id)));
}

export async function createNotification(session, payload) {
  if (!session?.institutionId) throw new Error("প্রতিষ্ঠান আইডি পাওয়া যায়নি।");
  const title = String(payload.title || "").trim();
  const body = String(payload.body || "").trim();
  if (!title) throw new Error("নোটিফিকেশনের শিরোনাম লিখুন।");

  const ref = await addDoc(collection(db, "notifications"), {
    institutionId: session.institutionId,
    title,
    body,
    category: payload.category || "notice",
    sourceModule: payload.sourceModule || payload.category || "notice",
    priority: payload.priority || (payload.actionRequired ? "urgent" : "normal"),
    targetRoles: Array.isArray(payload.targetRoles) && payload.targetRoles.length
      ? payload.targetRoles
      : ["all"],
    targetUids: Array.isArray(payload.targetUids) ? payload.targetUids : [],
    targetRoute: payload.targetRoute || "",
    studentId: payload.studentId || "",
    leaveId: payload.leaveId || "",
    actionRequired: Boolean(payload.actionRequired),
    actionCompleted: false,
    isRead: false,
    readBy: [],
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    createdByRole: session.role || "",
    createdByName: session.displayName || session.email || session.role || "",
  });
  return ref.id;
}

export async function fetchLeaveApplicationsForPanel(session, maxRows = 30) {
  if (!session?.institutionId) return [];
  try {
    const q = query(
      collection(db, "leave_requests"),
      where("institutionId", "==", session.institutionId),
      limit(maxRows)
    );
    const snap = await getDocs(q);
    let rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

    if (session.role === "guardian") {
      const linked = Array.isArray(session.linkedStudentIds) ? session.linkedStudentIds : [];
      if (linked.length > 0) {
        rows = rows.filter((r) => linked.includes(r.studentId) || r.createdBy === session.uid);
      } else {
        rows = rows.filter((r) => r.createdBy === session.uid);
      }
    }

    rows.sort((a, b) => {
      const ta = toMillis(a.updatedAt || a.createdAt || a.startDate);
      const tb = toMillis(b.updatedAt || b.createdAt || b.startDate);
      return tb - ta;
    });
    return rows;
  } catch {
    return [];
  }
}
