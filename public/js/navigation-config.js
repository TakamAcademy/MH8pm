/**
 * Role-Specific Sidebar Navigation Configuration for All 6 Panels (Phase 03 + Phase 04 Admin Complete)
 * Zero dead routes — every item maps to a live Firestore-backed view or Admin CRUD module.
 */
export const ROLE_LABELS_BN = Object.freeze({
  developer: "ডেভেলপার",
  super_admin: "সুপার অ্যাডমিন (পুরোনো)",
  president: "সভাপতি",
  secretary: "সাধারণ সম্পাদক",
  treasurer: "কোষাধ্যক্ষ",
  admin: "অ্যাডমিন",
  teacher: "শিক্ষক",
  accountant: "হিসাবরক্ষক",
  guardian: "অভিভাবক",
  mushref: "মুশরেফ",
  gatekeeper: "গেটকিপার",
});

export const PANEL_NAVIGATION = Object.freeze({
  developer: [
    { id: "dashboard", label: "ডেভেলপার ড্যাশবোর্ড", icon: "🛠️" },
    { id: "panel_connections", label: "মডিউল ও প্যানেল সংযোগ", icon: "🔗", panelSpecial: "connections" },
    { id: "governance_finance", label: "আর্থিক ও কমিটি ব্যবস্থাপনা", icon: "🏛️", governanceFinance: true },
    { id: "developer_builder", label: "সিস্টেম ও প্যানেল নিয়ন্ত্রণ", icon: "⚙️", adminSpecial: "developer" },
    { id: "developer_guardian_requests", label: "অভিভাবকের আবেদন", icon: "👨‍👩‍👦", adminSpecial: "guardian_requests" },
    { id: "developer_users", label: "সকল অ্যাকাউন্ট ও রোল নিয়ন্ত্রণ", icon: "👥", adminSpecial: "users" },
    { id: "developer_reports", label: "সিস্টেম রিপোর্ট", icon: "📈", adminSpecial: "reports" },
    { id: "developer_audit", label: "অডিট লগ", icon: "🛡️", collection: "audit_logs" },
  ],
  president: [
    { id: "dashboard", label: "সভাপতি ড্যাশবোর্ড", icon: "📊" },
    { id: "panel_connections", label: "মডিউল ও প্যানেল সংযোগ", icon: "🔗", panelSpecial: "connections" },
    { id: "governance_finance", label: "আর্থিক ও কমিটি ব্যবস্থাপনা", icon: "🏛️", governanceFinance: true },
    { id: "president_reports", label: "প্রতিষ্ঠানের রিপোর্ট", icon: "📈", collection: "audit_logs" },
  ],
  secretary: [
    { id: "dashboard", label: "সাধারণ সম্পাদক ড্যাশবোর্ড", icon: "📊" },
    { id: "panel_connections", label: "মডিউল ও প্যানেল সংযোগ", icon: "🔗", panelSpecial: "connections" },
    { id: "governance_finance", label: "আর্থিক ও কমিটি ব্যবস্থাপনা", icon: "🏛️", governanceFinance: true },
    { id: "secretary_notices", label: "নোটিশ ও যোগাযোগ", icon: "📢", collection: "notices" },
  ],
  treasurer: [
    { id: "dashboard", label: "কোষাধ্যক্ষ ড্যাশবোর্ড", icon: "📊" },
    { id: "panel_connections", label: "মডিউল ও প্যানেল সংযোগ", icon: "🔗", panelSpecial: "connections" },
    { id: "governance_finance", label: "আর্থিক ও কমিটি ব্যবস্থাপনা", icon: "🏛️", governanceFinance: true },
    { id: "treasurer_invoices", label: "ফি ও বিল", icon: "🧾", collection: "invoices" },
    { id: "treasurer_payments", label: "জমা ও পেমেন্ট", icon: "💳", collection: "payments" },
    { id: "treasurer_expenses", label: "ব্যয়", icon: "📉", collection: "expenses" },
    { id: "treasurer_salaries", label: "বেতন", icon: "👥", collection: "salaries" },
    { id: "treasurer_donations", label: "দান ও অনুদান", icon: "🤲", collection: "donations" },
  ],
  admin: [
    { id: "dashboard", label: "অ্যাডমিন ড্যাশবোর্ড", icon: "📊" },
    { id: "panel_connections", label: "মডিউল ও প্যানেল সংযোগ", icon: "🔗", panelSpecial: "connections" },
    { id: "governance_finance", label: "আর্থিক ও কমিটি ব্যবস্থাপনা", icon: "🏛️", governanceFinance: true },
    {
      id: "people_group",
      label: "শিক্ষার্থী, শিক্ষক ও স্টাফ",
      icon: "👥",
      children: [
        { id: "students", label: "শিক্ষার্থী ব্যবস্থাপনা", adminModule: "students" },
        { id: "guardians", label: "অভিভাবক ব্যবস্থাপনা", adminModule: "guardians" },
        { id: "teachers", label: "শিক্ষক ব্যবস্থাপনা", adminModule: "teachers" },
        { id: "employees", label: "কর্মচারী ব্যবস্থাপনা", adminModule: "employees" },
      ],
    },
    {
      id: "academic",
      label: "একাডেমিক ও পরীক্ষা",
      icon: "🎓",
      children: [
        { id: "classes", label: "শ্রেণি ও শাখা", adminModule: "classes" },
        { id: "subjects", label: "বিষয় ব্যবস্থাপনা", adminModule: "subjects" },
        { id: "enrollments", label: "ভর্তি ও প্রমোশন", adminModule: "enrollments" },
        { id: "attendance", label: "উপস্থিতি ব্যবস্থাপনা", adminModule: "attendance" },
        { id: "routines", label: "রুটিন ব্যবস্থাপনা", adminModule: "routines" },
        { id: "lessons", label: "পাঠ পরিকল্পনা ও অগ্রগতি", adminModule: "lessons" },
        { id: "academic_records", label: "কুরআন, হিফজ ও নাজেরা", adminModule: "academic_records" },
        { id: "exams", label: "পরীক্ষা ব্যবস্থাপনা", adminModule: "exams" },
        { id: "results", label: "ফলাফল ও মার্কশিট অনুমোদন", adminModule: "results" },
      ],
    },
    {
      id: "finance",
      label: "আবাসিক, ফি ও ছুটি",
      icon: "💰",
      children: [
        { id: "residential", label: "আবাসিক ব্যবস্থাপনা", adminModule: "residential" },
        { id: "finance_overview", label: "ফি ও আর্থিক সারসংক্ষেপ", adminModule: "finance_overview" },
        { id: "leave_requests", label: "ছুটি ব্যবস্থাপনা", adminModule: "leave_requests" },
      ],
    },
    { id: "notices", label: "নোটিশ ও যোগাযোগ", icon: "📢", adminModule: "notices" },
    { id: "complaints", label: "অভিযোগ ব্যবস্থাপনা", icon: "⚠️", adminModule: "complaints" },
    { id: "guardian_requests", label: "অভিভাবকের আবেদন", icon: "👨‍👩‍👦", adminSpecial: "guardian_requests" },
    { id: "admin_prayer", label: "পারিবারিক নামাজ", icon: "🕌", adminSpecial: "prayer" },
    { id: "admin_users", label: "ব্যবহারকারী ও রোল", icon: "🔐", adminSpecial: "users" },
    { id: "admin_reports", label: "রিপোর্ট ও অ্যানালিটিক্স", icon: "📈", adminSpecial: "reports" },
    { id: "admin_settings", label: "সিস্টেম সেটিংস", icon: "⚙️", adminSpecial: "settings" },
    { id: "admin_developer", label: "Developer Mode (Builder)", icon: "🛠️", adminSpecial: "developer" },
    { id: "admin_operations", label: "Monitoring & Maintenance", icon: "📡", adminSpecial: "operations" },
    { id: "admin_intelligence", label: "Automation & ERP Assistant", icon: "⚙️", adminSpecial: "intelligence" },
    { id: "audit_logs", label: "অডিট লগ", icon: "🛡️", collection: "audit_logs" },
  ],

  teacher: [
    { id: "dashboard", label: "শিক্ষক ড্যাশবোর্ড", icon: "📊", teacherModule: "dashboard" },
    { id: "panel_connections", label: "মডিউল ও প্যানেল সংযোগ", icon: "🔗", panelSpecial: "connections" },
    { id: "governance_finance", label: "আর্থিক ও কমিটি ব্যবস্থাপনা", icon: "🏛️", governanceFinance: true },
    { id: "t_profile", label: "আমার প্রোফাইল", icon: "👤", teacherModule: "profile" },
    { id: "t_self_attendance", label: "নিজ হাজিরা", icon: "🕘", teacherModule: "self_attendance" },
    { id: "t_students", label: "ক্লাস ও শিক্ষার্থী", icon: "🏫", teacherModule: "students" },
    { id: "t_attendance", label: "শিক্ষার্থী উপস্থিতি", icon: "✅", teacherModule: "attendance" },
    { id: "t_routines", label: "ক্লাস রুটিন", icon: "🗓️", teacherModule: "routines" },
    { id: "t_lessons", label: "পাঠ পরিকল্পনা ও রিপোর্ট", icon: "📘", teacherModule: "lessons" },
    { id: "t_homework", label: "হোমওয়ার্ক", icon: "📝", teacherModule: "homework" },
    { id: "t_quran", label: "কুরআন, হিফজ ও নাজেরা", icon: "📖", teacherModule: "quran" },
    { id: "t_prayer", label: "পারিবারিক নামাজ", icon: "🕌", teacherSpecial: "prayer" },
    { id: "t_marks", label: "পরীক্ষার নম্বর এন্ট্রি", icon: "🏆", teacherModule: "marks" },
    { id: "t_performance", label: "শিক্ষার্থী পারফরম্যান্স", icon: "📈", teacherModule: "performance" },
    { id: "t_leave", label: "ছুটির আবেদন ও অনুমোদন", icon: "🚪", teacherModule: "leave" },
    { id: "t_comm", label: "যোগাযোগ ও নোটিশ", icon: "💬", teacherModule: "communication" },
    { id: "t_reports", label: "রিপোর্ট সমূহ", icon: "📄", teacherModule: "reports" },
  ],

  accountant: [
    { id: "dashboard", label: "হিসাবরক্ষক ড্যাশবোর্ড", icon: "📊", accountantModule: "dashboard" },
    { id: "panel_connections", label: "মডিউল ও প্যানেল সংযোগ", icon: "🔗", panelSpecial: "connections" },
    { id: "governance_finance", label: "আর্থিক ও কমিটি ব্যবস্থাপনা", icon: "🏛️", governanceFinance: true },
    { id: "acc_fees", label: "শিক্ষার্থী ফি ব্যবস্থাপনা", icon: "🏷️", accountantModule: "fees" },
    { id: "acc_collect", label: "ফি আদায় ও রসিদ", icon: "💵", accountantModule: "collect" },
    { id: "acc_dues", label: "বকেয়া তালিকা", icon: "📄", accountantModule: "dues" },
    { id: "acc_salaries", label: "বেতন ব্যবস্থাপনা", icon: "💳", accountantModule: "salaries" },
    { id: "acc_donations", label: "দান ও অনুদান", icon: "🤲", accountantModule: "donations" },
    { id: "acc_expenses", label: "খরচ ব্যবস্থাপনা", icon: "🧾", accountantModule: "expenses" },
    { id: "acc_cashbook", label: "ক্যাশবুক ও লেজার", icon: "📒", accountantModule: "cashbook" },
    { id: "acc_bank", label: "ব্যাংক ও লেনদেন", icon: "🏦", accountantModule: "bank" },
    { id: "acc_residential", label: "আবাসিক ও খাবার ব্যয়", icon: "🍽️", accountantModule: "residential_exp" },
    { id: "acc_budget", label: "বাজেট ও পরিকল্পনা", icon: "🎯", accountantModule: "budget" },
    { id: "acc_corrections", label: "সংশোধন অনুরোধ", icon: "🛠️", accountantModule: "corrections" },
    { id: "acc_reports", label: "আর্থিক রিপোর্ট", icon: "📈", accountantModule: "reports" },
  ],

  guardian: [
    { id: "dashboard", label: "অভিভাবক ড্যাশবোর্ড", icon: "📊", guardianModule: "dashboard" },
    { id: "panel_connections", label: "মডিউল ও প্যানেল সংযোগ", icon: "🔗", panelSpecial: "connections" },
    { id: "governance_finance", label: "আর্থিক ও কমিটি ব্যবস্থাপনা", icon: "🏛️", governanceFinance: true },
    { id: "g_profile", label: "আমার প্রোফাইল", icon: "👤", guardianModule: "profile" },
    { id: "g_children", label: "সন্তানদের তালিকা ও লিংক", icon: "🧒", guardianModule: "children" },
    { id: "g_attendance", label: "সন্তানের উপস্থিতি", icon: "✅", guardianModule: "attendance" },
    { id: "g_lessons", label: "দৈনিক পড়াশোনার রিপোর্ট", icon: "📘", guardianModule: "lessons" },
    { id: "g_homework", label: "হোমওয়ার্ক", icon: "📝", guardianModule: "homework" },
    { id: "g_quran", label: "হিফজ ও নাজেরা অগ্রগতি", icon: "📖", guardianModule: "quran" },
    { id: "g_prayer", label: "আমল ও আখলাক", icon: "🕌", guardianSpecial: "prayer" },
    { id: "g_results", label: "পরীক্ষার ফলাফল", icon: "🏆", guardianModule: "results" },
    { id: "g_routine", label: "রুটিন ও ক্যালেন্ডার", icon: "🗓️", guardianModule: "routine" },
    { id: "g_fees", label: "ফি ও পেমেন্ট ইতিহাস", icon: "💳", guardianModule: "fees" },
    { id: "g_online_pay", label: "অনলাইন পেমেন্ট (প্রস্তুতি)", icon: "🌐", guardianModule: "online_payment" },
    { id: "g_leave", label: "ছুটির আবেদন", icon: "🚪", guardianModule: "leave" },
    { id: "g_residential", label: "আবাসিক ও গেট লগ", icon: "🏠", guardianModule: "residential" },
    { id: "g_comm", label: "নোটিশ ও অভিযোগ", icon: "💬", guardianModule: "communication" },
    { id: "g_reports", label: "রিপোর্ট ও PDF ডাউনলোড", icon: "📄", guardianModule: "reports" },
  ],

  mushref: [
    { id: "dashboard", label: "মুশরেফ ড্যাশবোর্ড", icon: "📊", mushrefModule: "dashboard" },
    { id: "panel_connections", label: "মডিউল ও প্যানেল সংযোগ", icon: "🔗", panelSpecial: "connections" },
    { id: "governance_finance", label: "আর্থিক ও কমিটি ব্যবস্থাপনা", icon: "🏛️", governanceFinance: true },
    { id: "m_students", label: "আবাসিক শিক্ষার্থী", icon: "🛏️", mushrefModule: "students" },
    { id: "m_hostels", label: "হোস্টেল ও রুম", icon: "🏢", mushrefModule: "hostels" },
    { id: "m_seats", label: "সিট বরাদ্দ ও স্থানান্তর", icon: "🏠", mushrefModule: "seats" },
    { id: "m_attendance", label: "আবাসিক উপস্থিতি (৩ সেশন)", icon: "✅", mushrefModule: "attendance" },
    { id: "m_meals", label: "খাবার ও মেনু", icon: "🍽️", mushrefModule: "meals" },
    { id: "m_food_purchases", label: "বাজার ও খাদ্য ক্রয়", icon: "🛒", mushrefModule: "food_purchases" },
    { id: "m_routine", label: "দৈনিক আবাসিক রুটিন", icon: "🗓️", mushrefModule: "routine" },
    { id: "m_health", label: "স্বাস্থ্য ও চিকিৎসা", icon: "🩺", mushrefModule: "health" },
    { id: "m_leave", label: "ছুটির আবেদন যাচাই", icon: "🚪", mushrefModule: "leave" },
    { id: "m_outside", label: "বাইরে যাওয়ার অনুমতি", icon: "🚶", mushrefModule: "outside" },
    { id: "m_exit_return", label: "Exit ও Return মনিটরিং", icon: "🔁", mushrefModule: "exit_return" },
    { id: "m_discipline", label: "শৃঙ্খলা পর্যবেক্ষণ", icon: "⚠️", mushrefModule: "discipline" },
    { id: "m_reports", label: "আবাসিক রিপোর্ট", icon: "📈", mushrefModule: "reports" },
  ],

  gatekeeper: [
    { id: "dashboard", label: "গেটকিপার ড্যাশবোর্ড", icon: "📊", gatekeeperModule: "dashboard" },
    { id: "panel_connections", label: "মডিউল ও প্যানেল সংযোগ", icon: "🔗", panelSpecial: "connections" },
    { id: "governance_finance", label: "আর্থিক ও কমিটি ব্যবস্থাপনা", icon: "🏛️", governanceFinance: true },
    { id: "gk_verify", label: "শিক্ষার্থী ও অভিভাবক যাচাই", icon: "🪪", gatekeeperModule: "verify" },
    { id: "gk_entry", label: "শিক্ষার্থী Entry", icon: "🟢", gatekeeperModule: "entry" },
    { id: "gk_exit", label: "শিক্ষার্থী Exit ও হস্তান্তর", icon: "🔴", gatekeeperModule: "exit" },
    { id: "gk_leaves", label: "ছুটি যাচাই (Leave Verification)", icon: "📋", gatekeeperModule: "leaves" },
    { id: "gk_handover", label: "Handover রেকর্ড", icon: "🤝", gatekeeperModule: "handover" },
    { id: "gk_return", label: "প্রত্যাবর্তন (Return)", icon: "🔁", gatekeeperModule: "return" },
    { id: "gk_outside", label: "বাইরে থাকা শিক্ষার্থী", icon: "🚶", gatekeeperModule: "outside" },
    { id: "gk_visitors", label: "ভিজিটর ও পাস ব্যবস্থাপনা", icon: "🧑‍🤝‍🧑", gatekeeperModule: "visitors" },
    { id: "gk_staff", label: "শিক্ষক/কর্মচারী Entry/Exit", icon: "👨‍🏫", gatekeeperModule: "staff_gate" },
    { id: "gk_incidents", label: "জরুরি ঘটনা (Incident)", icon: "🚨", gatekeeperModule: "incidents" },
    { id: "gk_registers", label: "সকল গেট রেজিস্টার", icon: "📒", gatekeeperModule: "registers" },
    { id: "gk_qr", label: "QR Code প্রস্তুতি", icon: "📱", gatekeeperModule: "qr_prep" },
    { id: "gk_reports", label: "গেট ও নিরাপত্তা রিপোর্ট", icon: "📈", gatekeeperModule: "reports" },
  ],
});

export function resolvePanelKeyForRole(role) {
  if (role === "developer") return "developer";
  if (role === "president") return "president";
  if (role === "secretary") return "secretary";
  if (role === "treasurer") return "treasurer";
  if (role === "super_admin" || role === "admin") return "admin";
  if (role === "teacher") return "teacher";
  if (role === "accountant") return "accountant";
  if (role === "guardian") return "guardian";
  if (role === "mushref") return "mushref";
  if (role === "gatekeeper") return "gatekeeper";
  return null;
}

export function findNavItemById(panelKey, itemId) {
  const list = PANEL_NAVIGATION[panelKey] || [];
  for (const item of list) {
    if (item.id === itemId) return { parent: null, item };
    if (Array.isArray(item.children)) {
      const child = item.children.find((c) => c.id === itemId);
      if (child) return { parent: item, item: child };
    }
  }
  return { parent: null, item: list[0] || null };
}
