/**
 * Developer Mode & Visual System Builder Service (Phase 10 — Complete Specification)
 *
 * STRICT ACCESS CONTROL:
 * - Developer ONLY (legacy Super Admin allowed during migration). Regular Admin and all other
 *   roles are strictly blocked in UI, Firestore Security Rules, and Cloud Functions.
 *
 * DATA SAFETY & NO-CODE GUARANTEE:
 * - Uses 10 dedicated collections: module_configs, form_schemas, field_definitions,
 *   page_layouts, menu_configs, permission_configs, workflow_configs,
 *   notification_configs, published_versions, audit_logs.
 * - Zero eval(), zero arbitrary HTML/JS injection, zero rules/functions editing.
 * - Disabling a module or rolling back a version NEVER deletes business/transaction data.
 */
import {
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  updateDoc,
  query,
  where,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js";
import { db, functions } from "../firebase-init.js";
import { writeAuditLog } from "../audit-service.js";

export const SCHEMA_VERSION = 1;

export const ALL_PANELS = Object.freeze([
  "developer",
  "president",
  "secretary",
  "treasurer",
  "admin",
  "teacher",
  "accountant",
  "guardian",
  "mushref",
  "gatekeeper",
]);

export const FORM_FIELD_TYPES = Object.freeze([
  "text",
  "number",
  "phone",
  "email",
  "date",
  "time",
  "dropdown",
  "multi_select",
  "checkbox",
  "radio",
  "textarea",
  "image_upload",
  "file_upload",
  "table",
  "repeater",
  "section",
  "heading",
  "divider",
]);

export const PAGE_COMPONENTS = Object.freeze([
  "header",
  "footer",
  "title",
  "text_block",
  "image",
  "info_card",
  "stats_card",
  "data_table",
  "search_box",
  "filter",
  "button",
  "form",
  "chart",
  "notice_section",
  "custom_section",
  "divider",
]);

export const PERMISSION_ACTIONS = Object.freeze([
  "view",
  "create",
  "edit",
  "delete",
  "approve",
  "reject",
  "export",
  "print",
  "manage",
]);

export const NOTIFICATION_TRIGGERS = Object.freeze([
  "new_student_admission",
  "attendance_marked",
  "student_absent",
  "leave_request",
  "leave_approved",
  "leave_rejected",
  "fee_due",
  "payment_received",
  "salary_paid",
  "exam_result_published",
  "student_outside",
  "late_return",
  "new_notice",
  "new_complaint",
  "workflow_approval_pending",
]);

export const SAFE_DATA_SOURCES = Object.freeze([
  "students",
  "attendance",
  "lessons",
  "academic_records",
  "exams",
  "results",
  "notices",
  "leave_requests",
  "residential",
  "rooms",
  "meals",
  "visitors",
  "gate_logs",
]);

export const ALLOWED_WORKFLOW_ACTIONS = Object.freeze([
  "notify_role",
  "advance_step",
  "reject_and_return",
  "escalate_admin",
  "mark_completed",
]);

const RESERVED_KEYS = new Set([
  "users",
  "roles",
  "permissions",
  "permission_configs",
  "audit_logs",
  "published_versions",
  "system_versions",
  "__proto__",
  "constructor",
  "prototype",
]);

export function assertSuperAdmin(session) {
  if (!session || !["developer", "super_admin"].includes(session.role)) {
    throw new Error(
      "অননুমোদিত অ্যাক্সেস: Developer Mode শুধুমাত্র Developer ব্যবহার করতে পারবেন।"
    );
  }
  if (!session.institutionId) {
    throw new Error("প্রতিষ্ঠান আইডি পাওয়া যায়নি।");
  }
  return session.institutionId;
}

export function validateConfigKey(raw) {
  const key = String(raw || "").trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{2,48}$/.test(key)) {
    throw new Error("Key অবশ্যই ছোট হাতের ইংরেজি অক্ষর দিয়ে শুরু হতে হবে (৩-৪৯ অক্ষর: a-z, 0-9, _ )।");
  }
  if (RESERVED_KEYS.has(key)) {
    throw new Error(`'${key}' একটি সংরক্ষিত সিস্টেম নাম — ভিন্ন Key ব্যবহার করুন।`);
  }
  return key;
}

function makeConfigId(prefix) {
  return `${prefix}_${Date.now()}_${Math.floor(100 + Math.random() * 900)}`;
}

async function fetchByInst(colName, institutionId) {
  const q = query(collection(db, colName), where("institutionId", "==", institutionId));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

function sortDesc(rows) {
  return [...rows].sort((a, b) =>
    String(b?.updatedAt?.seconds || b?.createdAt?.seconds || "").localeCompare(
      String(a?.updatedAt?.seconds || a?.createdAt?.seconds || "")
    )
  );
}

// ============================================================================
// Workspace Loader
// ============================================================================
export async function loadDeveloperWorkspace(session) {
  const instId = assertSuperAdmin(session);
  const [
    modules,
    forms,
    fields,
    pages,
    menus,
    permissions,
    workflows,
    notifications,
    versions,
    audits,
  ] = await Promise.all([
    fetchByInst("module_configs", instId),
    fetchByInst("form_schemas", instId),
    fetchByInst("field_definitions", instId),
    fetchByInst("page_layouts", instId),
    fetchByInst("menu_configs", instId),
    fetchByInst("permission_configs", instId),
    fetchByInst("workflow_configs", instId),
    fetchByInst("notification_configs", instId),
    fetchByInst("published_versions", instId),
    fetchByInst("audit_logs", instId),
  ]);

  return {
    modules: sortDesc(modules),
    forms: sortDesc(forms),
    fields: sortDesc(fields),
    pages: sortDesc(pages),
    menus: sortDesc(menus),
    permissions: sortDesc(permissions),
    workflows: sortDesc(workflows),
    notifications: sortDesc(notifications),
    versions: sortDesc(versions),
    audits: sortDesc(audits).slice(0, 100),
  };
}

// ============================================================================
// 1. Module Manager (Enable/Disable never deletes records)
// ============================================================================
export async function createModuleConfig(session, payload) {
  const instId = assertSuperAdmin(session);
  const moduleId = validateConfigKey(payload.moduleId);
  const nameBn = String(payload.nameBn || "").trim();
  const nameEn = String(payload.nameEn || moduleId).trim();
  if (!nameBn) throw new Error("মডিউলের বাংলা নাম লিখুন।");

  const panels = (Array.isArray(payload.panels) ? payload.panels : [payload.panel || "admin"])
    .filter((p) => ALL_PANELS.includes(p));
  if (!panels.length) throw new Error("অন্তত ১টি Panel নির্বাচন করুন।");

  const configurationId = makeConfigId("mod");
  const ref = await addDoc(collection(db, "module_configs"), {
    institutionId: instId,
    configurationId,
    schemaVersion: SCHEMA_VERSION,
    moduleId,
    nameBn,
    nameEn,
    description: String(payload.description || "").trim(),
    icon: String(payload.icon || "🧩").trim(),
    category: String(payload.category || "custom").trim(),
    panels,
    menuPosition: Number(payload.menuPosition || 100),
    parentModule: String(payload.parentModule || "").trim(),
    enabled: true,
    status: "draft",
    versionNumber: 1,
    createdBy: session.uid,
    createdAt: serverTimestamp(),
    updatedBy: session.uid,
    updatedAt: serverTimestamp(),
  });

  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "dev_module_created",
    targetCollection: "module_configs",
    targetId: ref.id,
    details: { moduleId, panels },
  });
  return ref.id;
}

export async function toggleModuleEnabled(session, docId, nextEnabled) {
  const instId = assertSuperAdmin(session);
  const ref = doc(db, "module_configs", docId);
  const snap = await getDoc(ref);
  if (!snap.exists() || snap.data().institutionId !== instId) throw new Error("মডিউল পাওয়া যায়নি।");

  await updateDoc(ref, {
    enabled: Boolean(nextEnabled),
    updatedBy: session.uid,
    updatedAt: serverTimestamp(),
  });
  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: nextEnabled ? "dev_module_enabled" : "dev_module_disabled",
    targetCollection: "module_configs",
    targetId: docId,
    details: { note: "Data preserved — no records deleted" },
  });
}

export async function duplicateModuleConfig(session, docId) {
  const instId = assertSuperAdmin(session);
  const snap = await getDoc(doc(db, "module_configs", docId));
  if (!snap.exists() || snap.data().institutionId !== instId) throw new Error("মডিউল পাওয়া যায়নি।");
  const d = snap.data();
  const suffix = String(Date.now()).slice(-4);
  return await createModuleConfig(session, {
    moduleId: `${d.moduleId}_copy_${suffix}`.slice(0, 48),
    nameBn: `${d.nameBn} (কপি)`,
    nameEn: `${d.nameEn} Copy`,
    description: d.description,
    icon: d.icon,
    category: d.category,
    panels: d.panels,
    menuPosition: Number(d.menuPosition || 100) + 1,
    parentModule: d.parentModule,
  });
}

// ============================================================================
// 2. Visual Form Builder (18 Field Types + Permanent Field IDs)
// ============================================================================
export async function saveFormSchema(session, payload) {
  const instId = assertSuperAdmin(session);
  const formKey = validateConfigKey(payload.formKey);
  const titleBn = String(payload.titleBn || "").trim();
  if (!titleBn) throw new Error("ফর্মের নাম লিখুন।");
  const rawFields = Array.isArray(payload.fields) ? payload.fields : [];
  if (!rawFields.length) throw new Error("অন্তত ১টি Field যোগ করুন।");

  const safeCollection = SAFE_DATA_SOURCES.includes(payload.targetCollection)
    ? payload.targetCollection
    : `custom_form_submissions`;

  const fields = rawFields.map((f, idx) => ({
    fieldId: f.fieldId || `fld_${validateConfigKey(f.key || `f_${idx + 1}`)}`,
    key: validateConfigKey(f.key || `field_${idx + 1}`),
    labelBn: String(f.labelBn || f.key).trim(),
    type: FORM_FIELD_TYPES.includes(f.type) ? f.type : "text",
    placeholder: String(f.placeholder || "").trim(),
    defaultValue: String(f.defaultValue || ""),
    required: Boolean(f.required),
    readOnly: Boolean(f.readOnly),
    hidden: Boolean(f.hidden),
    min: f.min ?? null,
    max: f.max ?? null,
    minLength: f.minLength ?? null,
    maxLength: f.maxLength ?? null,
    helpText: String(f.helpText || "").trim(),
    options: Array.isArray(f.options) ? f.options.map((o) => String(o).trim()).filter(Boolean) : [],
    visibleRoles: Array.isArray(f.visibleRoles) && f.visibleRoles.length ? f.visibleRoles : [...ALL_PANELS],
    editRoles: Array.isArray(f.editRoles) && f.editRoles.length ? f.editRoles : ["admin"],
    order: idx + 1,
  }));

  const configurationId = makeConfigId("frm");
  const ref = await addDoc(collection(db, "form_schemas"), {
    institutionId: instId,
    configurationId,
    schemaVersion: SCHEMA_VERSION,
    formKey,
    titleBn,
    moduleId: String(payload.moduleId || "").trim(),
    targetCollection: safeCollection,
    columns: Number(payload.columns || 2),
    fields,
    status: "draft",
    versionNumber: 1,
    createdBy: session.uid,
    createdAt: serverTimestamp(),
    updatedBy: session.uid,
    updatedAt: serverTimestamp(),
  });

  // Also persist normalized field_definitions for permanent ID tracking
  for (const f of fields) {
    await addDoc(collection(db, "field_definitions"), {
      institutionId: instId,
      configurationId: makeConfigId("fld"),
      schemaVersion: SCHEMA_VERSION,
      formId: ref.id,
      formKey,
      ...f,
      status: "draft",
      versionNumber: 1,
      createdBy: session.uid,
      createdAt: serverTimestamp(),
      updatedBy: session.uid,
      updatedAt: serverTimestamp(),
    });
  }

  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "dev_form_created",
    targetCollection: "form_schemas",
    targetId: ref.id,
    details: { formKey, fieldCount: fields.length, targetCollection: safeCollection },
  });
  return ref.id;
}

// ============================================================================
// 3. Visual Page Builder (16 Safe Declarative Components)
// ============================================================================
export async function savePageLayout(session, payload) {
  const instId = assertSuperAdmin(session);
  const pageKey = validateConfigKey(payload.pageKey);
  const titleBn = String(payload.titleBn || "").trim();
  if (!titleBn) throw new Error("পেজের শিরোনাম লিখুন।");

  const components = (Array.isArray(payload.components) ? payload.components : []).map((c, idx) => ({
    componentId: c.componentId || `cmp_${idx + 1}_${Date.now()}`,
    type: PAGE_COMPONENTS.includes(c.type) ? c.type : "text_block",
    title: String(c.title || "").trim(),
    content: String(c.content || "").trim(),
    dataSource: SAFE_DATA_SOURCES.includes(c.dataSource) ? c.dataSource : "",
    columns: Number(c.columns || 1),
    visibleRoles: Array.isArray(c.visibleRoles) && c.visibleRoles.length ? c.visibleRoles : [...ALL_PANELS],
    order: idx + 1,
  }));

  const ref = await addDoc(collection(db, "page_layouts"), {
    institutionId: instId,
    configurationId: makeConfigId("pag"),
    schemaVersion: SCHEMA_VERSION,
    pageKey,
    titleBn,
    panel: ALL_PANELS.includes(payload.panel) ? payload.panel : "admin",
    components,
    status: "draft",
    versionNumber: 1,
    createdBy: session.uid,
    createdAt: serverTimestamp(),
    updatedBy: session.uid,
    updatedAt: serverTimestamp(),
  });

  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "dev_page_created",
    targetCollection: "page_layouts",
    targetId: ref.id,
    details: { pageKey, componentCount: components.length },
  });
  return ref.id;
}

// ============================================================================
// 4. Menu Builder
// ============================================================================
export async function saveMenuConfig(session, payload) {
  const instId = assertSuperAdmin(session);
  const menuKey = validateConfigKey(payload.menuKey);
  const labelBn = String(payload.labelBn || "").trim();
  if (!labelBn) throw new Error("মেনুর নাম লিখুন।");

  const ref = await addDoc(collection(db, "menu_configs"), {
    institutionId: instId,
    configurationId: makeConfigId("mnu"),
    schemaVersion: SCHEMA_VERSION,
    menuKey,
    labelBn,
    icon: String(payload.icon || "📌").trim(),
    panel: ALL_PANELS.includes(payload.panel) ? payload.panel : "admin",
    parentMenuKey: String(payload.parentMenuKey || "").trim(),
    targetLinkKey: String(payload.targetLinkKey || "").trim(),
    order: Number(payload.order || 50),
    visibleRoles: Array.isArray(payload.visibleRoles) && payload.visibleRoles.length ? payload.visibleRoles : [...ALL_PANELS],
    enabled: true,
    status: "draft",
    versionNumber: 1,
    createdBy: session.uid,
    createdAt: serverTimestamp(),
    updatedBy: session.uid,
    updatedAt: serverTimestamp(),
  });

  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "dev_menu_created",
    targetCollection: "menu_configs",
    targetId: ref.id,
    details: { menuKey, panel: payload.panel },
  });
  return ref.id;
}

// ============================================================================
// 5. Permission Builder (9 Actions x 6 Roles)
// ============================================================================
export async function savePermissionConfig(session, { resourceKey, roleMatrix }) {
  const instId = assertSuperAdmin(session);
  const cleanKey = validateConfigKey(resourceKey);
  const sanitized = {};
  for (const role of ALL_PANELS) {
    const r = roleMatrix?.[role] || {};
    sanitized[role] = {};
    for (const action of PERMISSION_ACTIONS) {
      sanitized[role][action] = Boolean(r[action]);
    }
  }
  const ref = await addDoc(collection(db, "permission_configs"), {
    institutionId: instId,
    configurationId: makeConfigId("prm"),
    schemaVersion: SCHEMA_VERSION,
    resourceKey: cleanKey,
    roleMatrix: sanitized,
    status: "draft",
    versionNumber: 1,
    createdBy: session.uid,
    createdAt: serverTimestamp(),
    updatedBy: session.uid,
    updatedAt: serverTimestamp(),
  });
  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "dev_permission_updated",
    targetCollection: "permission_configs",
    targetId: ref.id,
    details: { resourceKey: cleanKey },
  });
  return ref.id;
}

// ============================================================================
// 6. Workflow Builder (Approved Action Templates Only)
// ============================================================================
export async function saveWorkflowConfig(session, payload) {
  const instId = assertSuperAdmin(session);
  const workflowKey = validateConfigKey(payload.workflowKey);
  const titleBn = String(payload.titleBn || "").trim();
  if (!titleBn) throw new Error("ওয়ার্কফ্লোর নাম লিখুন।");
  const steps = (Array.isArray(payload.steps) ? payload.steps : []).map((s, idx) => ({
    order: idx + 1,
    stepName: String(s.stepName || `ধাপ ${idx + 1}`).trim(),
    assignedRole: ALL_PANELS.includes(s.assignedRole) ? s.assignedRole : "admin",
    actionTemplate: ALLOWED_WORKFLOW_ACTIONS.includes(s.actionTemplate) ? s.actionTemplate : "advance_step",
    deadlineHours: Number(s.deadlineHours || 24),
    notifyOnPending: Boolean(s.notifyOnPending ?? true),
    escalateToAdmin: Boolean(s.escalateToAdmin ?? false),
  }));
  if (!steps.length) throw new Error("অন্তত ১টি ওয়ার্কফ্লো ধাপ দিন।");

  const ref = await addDoc(collection(db, "workflow_configs"), {
    institutionId: instId,
    configurationId: makeConfigId("wfl"),
    schemaVersion: SCHEMA_VERSION,
    workflowKey,
    titleBn,
    description: String(payload.description || "").trim(),
    triggerEvent: NOTIFICATION_TRIGGERS.includes(payload.triggerEvent) ? payload.triggerEvent : "leave_request",
    startingRole: ALL_PANELS.includes(payload.startingRole) ? payload.startingRole : "guardian",
    steps,
    enabled: true,
    status: "draft",
    versionNumber: 1,
    createdBy: session.uid,
    createdAt: serverTimestamp(),
    updatedBy: session.uid,
    updatedAt: serverTimestamp(),
  });
  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "dev_workflow_created",
    targetCollection: "workflow_configs",
    targetId: ref.id,
    details: { workflowKey, stepCount: steps.length },
  });
  return ref.id;
}

// ============================================================================
// 7. Notification Builder
// ============================================================================
export async function saveNotificationConfig(session, payload) {
  const instId = assertSuperAdmin(session);
  const configKey = validateConfigKey(payload.configKey);
  const nameBn = String(payload.nameBn || "").trim();
  const templateBn = String(payload.templateBn || "").trim();
  if (!nameBn || !templateBn) throw new Error("নোটিফিকেশনের নাম ও বার্তা টেমপ্লেট লিখুন।");

  const ref = await addDoc(collection(db, "notification_configs"), {
    institutionId: instId,
    configurationId: makeConfigId("ntf"),
    schemaVersion: SCHEMA_VERSION,
    configKey,
    nameBn,
    triggerEvent: NOTIFICATION_TRIGGERS.includes(payload.triggerEvent) ? payload.triggerEvent : "new_notice",
    recipientRole: ALL_PANELS.includes(payload.recipientRole) ? payload.recipientRole : "admin",
    targetPanel: ALL_PANELS.includes(payload.targetPanel) ? payload.targetPanel : "admin",
    templateBn,
    priority: ["low", "normal", "high", "critical"].includes(payload.priority) ? payload.priority : "normal",
    inAppEnabled: Boolean(payload.inAppEnabled ?? true),
    fcmEnabled: Boolean(payload.fcmEnabled ?? false),
    enabled: true,
    status: "draft",
    versionNumber: 1,
    createdBy: session.uid,
    createdAt: serverTimestamp(),
    updatedBy: session.uid,
    updatedAt: serverTimestamp(),
  });
  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "dev_notification_created",
    targetCollection: "notification_configs",
    targetId: ref.id,
    details: { configKey, triggerEvent: payload.triggerEvent },
  });
  return ref.id;
}

// ============================================================================
// 8. Version & Publish Manager + Safe Rollback (Cloud Function Hook + Fallback)
// ============================================================================
const PUBLISHABLE = new Set([
  "module_configs",
  "form_schemas",
  "page_layouts",
  "menu_configs",
  "permission_configs",
  "workflow_configs",
  "notification_configs",
]);

export async function publishConfiguration(session, colName, docId, changeSummary = "") {
  const instId = assertSuperAdmin(session);
  if (!PUBLISHABLE.has(colName)) throw new Error("অবৈধ Configuration Collection।");

  // Prefer server-side Cloud Function when deployed
  if (functions) {
    try {
      const fn = httpsCallable(functions, "publishBuilderConfig");
      const res = await fn({ colName, docId, changeSummary });
      if (res?.data?.ok) return res.data;
    } catch {
      // Fallback to direct Firestore publish under strict Super Admin Firestore Rules
    }
  }

  const ref = doc(db, colName, docId);
  const snap = await getDoc(ref);
  if (!snap.exists() || snap.data().institutionId !== instId) {
    throw new Error("Configuration পাওয়া যায়নি।");
  }
  const data = snap.data();
  const nextVersion = Number(data.versionNumber || 1) + (data.status === "published" ? 1 : 0);

  await updateDoc(ref, {
    status: "published",
    versionNumber: nextVersion,
    publishedBy: session.uid,
    publishedAt: serverTimestamp(),
    updatedBy: session.uid,
    updatedAt: serverTimestamp(),
  });

  const vRef = await addDoc(collection(db, "published_versions"), {
    institutionId: instId,
    configurationId: data.configurationId || docId,
    schemaVersion: SCHEMA_VERSION,
    targetCollection: colName,
    targetDocId: docId,
    versionNumber: nextVersion,
    changeSummary: String(changeSummary || "Published via Developer Mode").trim(),
    snapshotJson: JSON.stringify({ ...data, status: "published", versionNumber: nextVersion }),
    publishedBy: session.uid,
    publishedAt: serverTimestamp(),
    status: "published",
    createdBy: session.uid,
    createdAt: serverTimestamp(),
    updatedBy: session.uid,
    updatedAt: serverTimestamp(),
  });

  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "dev_config_published",
    targetCollection: colName,
    targetId: docId,
    details: { versionNumber: nextVersion, versionRecordId: vRef.id },
  });
  return { ok: true, versionNumber: nextVersion, versionRecordId: vRef.id };
}

export async function rollbackToVersion(session, versionRecordId) {
  const instId = assertSuperAdmin(session);
  const vSnap = await getDoc(doc(db, "published_versions", versionRecordId));
  if (!vSnap.exists() || vSnap.data().institutionId !== instId) {
    throw new Error("ভার্সন রেকর্ড পাওয়া যায়নি।");
  }
  const v = vSnap.data();
  const targetRef = doc(db, v.targetCollection, v.targetDocId);
  const restored = JSON.parse(v.snapshotJson || "{}");
  delete restored.createdAt;
  delete restored.publishedAt;

  await updateDoc(targetRef, {
    ...restored,
    status: "published",
    restoredFromVersion: v.versionNumber,
    updatedBy: session.uid,
    updatedAt: serverTimestamp(),
  });

  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "dev_config_rolled_back",
    targetCollection: v.targetCollection,
    targetId: v.targetDocId,
    details: { restoredVersion: v.versionNumber, note: "Transaction data untouched" },
  });
  return { ok: true, restoredVersion: v.versionNumber };
}

export function exportFullBlueprintJson(ws) {
  const payload = JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      schemaVersion: SCHEMA_VERSION,
      modules: ws.modules,
      forms: ws.forms,
      pages: ws.pages,
      menus: ws.menus,
      permissions: ws.permissions,
      workflows: ws.workflows,
      notifications: ws.notifications,
    },
    null,
    2
  );
  const blob = new Blob([payload], { type: "application/json;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `madrasa_erp_dev_blueprint_v${SCHEMA_VERSION}_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}


// Built-in ERP module -> panel visibility settings (Developer controlled).
export async function loadSystemModulePanelAssignments(session) {
  const q = query(collection(db, "module_configs"), where("institutionId", "==", session.institutionId));
  const snap = await getDocs(q);
  const map = {};
  snap.docs.forEach(d => { const x=d.data(); if (x.systemModuleKey && Array.isArray(x.panels)) map[x.systemModuleKey]=x.panels; });
  return map;
}
