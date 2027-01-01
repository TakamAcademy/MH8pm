/**
 * Developer Mode & Visual System Builder UI (Phase 10 — Complete Specification)
 * Super Admin ONLY. Emerald Green / White / Gold Bengali responsive dashboard.
 * Includes Drag-and-Drop + mobile Up/Down reorder fallback and Desktop/Tablet/Mobile preview.
 */
import { ADMIN_MODULE_DEFS } from "../admin/admin-modules.config.js";
import { doc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { db } from "../firebase-init.js";
import {
  ALL_PANELS,
  FORM_FIELD_TYPES,
  PAGE_COMPONENTS,
  PERMISSION_ACTIONS,
  NOTIFICATION_TRIGGERS,
  SAFE_DATA_SOURCES,
  ALLOWED_WORKFLOW_ACTIONS,
  loadDeveloperWorkspace,
  createModuleConfig,
  toggleModuleEnabled,
  duplicateModuleConfig,
  saveFormSchema,
  savePageLayout,
  saveMenuConfig,
  savePermissionConfig,
  saveWorkflowConfig,
  saveNotificationConfig,
  publishConfiguration,
  rollbackToVersion,
  exportFullBlueprintJson,
} from "./developer-builder.service.js";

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

const DEV_TABS = [
  { id: "dashboard", label: "📊 ড্যাশবোর্ড" },
  { id: "modules", label: "🧩 Module Manager" },
  { id: "connections", label: "🔗 মডিউল-প্যানেল সংযোগ" },
  { id: "forms", label: "📝 Form Builder" },
  { id: "pages", label: "📄 Page Builder" },
  { id: "menus", label: "🧭 Menu Builder" },
  { id: "permissions", label: "🔐 Permission Builder" },
  { id: "workflows", label: "🔁 Workflow Builder" },
  { id: "notifications", label: "🔔 Notification Builder" },
  { id: "versions", label: "🚀 Version & Publish" },
  { id: "history", label: "🕒 Audit History" },
];

let activeTab = "dashboard";
let previewDevice = "desktop"; // desktop | tablet | mobile
let draftFields = [{ fieldId: "fld_title", key: "title", labelBn: "শিরোনাম", type: "text", required: true }];
let draftComponents = [{ type: "title", title: "নতুন পেজ", content: "বিবরণ এখানে প্রদর্শিত হবে" }];
let draftSteps = [{ stepName: "প্রাথমিক যাচাই", assignedRole: "teacher", actionTemplate: "advance_step", deadlineHours: 24 }];

function moveItem(arr, idx, dir) {
  const ni = idx + dir;
  if (ni < 0 || ni >= arr.length) return;
  [arr[idx], arr[ni]] = [arr[ni], arr[idx]];
}

function previewWidthStyle() {
  if (previewDevice === "mobile") return "max-width:360px;margin:0 auto;";
  if (previewDevice === "tablet") return "max-width:720px;margin:0 auto;";
  return "max-width:100%;";
}

function pubAction(col, row) {
  const btn = `<button data-pub-col="${col}" data-pub-id="${esc(row.id)}" style="padding:4px 10px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:12px;">${row.status === "published" ? "পুনরায় Publish" : "Publish"}</button>`;
  return row.status === "published" ? `<span style="color:#0b6e4f;font-weight:600;margin-right:6px;">v${esc(row.versionNumber || 1)}</span>${btn}` : btn;
}

export async function renderDeveloperBuilderView(container, session) {
  if (!session || !["developer", "super_admin"].includes(session.role)) {
    container.innerHTML = notice(
      "অননুমোদিত অ্যাক্সেস (403): Developer Mode ও Visual System Builder শুধুমাত্র Developer (এবং স্থানান্তরকালীন পুরোনো Super Admin) ব্যবহার করতে পারবেন।",
      "danger"
    );
    return;
  }

  container.innerHTML = `<div style="padding:20px;color:#0b6e4f;">Developer Mode লোড হচ্ছে...</div>`;
  try {
    const ws = await loadDeveloperWorkspace(session);
    container.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px;">
        <div>
          <h2 style="margin:0;color:#0b6e4f;">🛠️ Developer Mode & Visual System Builder</h2>
          <div style="font-size:12px;color:#556f63;">Developer Only • সর্বোচ্চ নিয়ন্ত্রণ • No-Code Customization (Module, Form, Page, Menu, Permission, Workflow, Notification)</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${session.role === "super_admin" ? '<button id="btnMigrateDeveloper" style="padding:8px 12px;background:#0b6e4f;color:#fff;border:none;border-radius:8px;cursor:pointer;font-weight:600;">⬆️ Developer রোলে স্থানান্তর</button>' : ""}
          <button id="btnDevExport" style="padding:8px 12px;background:#c9972c;color:#fff;border:none;border-radius:8px;cursor:pointer;font-weight:600;">📥 Blueprint JSON</button>
        </div>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px;">
        ${DEV_TABS.map((t) => `<button data-tab="${t.id}" style="padding:7px 12px;border-radius:8px;border:1px solid ${activeTab === t.id ? "#0b6e4f" : "#cbd5cf"};background:${activeTab === t.id ? "#0b6e4f" : "#fff"};color:${activeTab === t.id ? "#fff" : "#163026"};cursor:pointer;font-size:12px;font-weight:600;">${esc(t.label)}</button>`).join("")}
      </div>
      <div id="devBody"></div>
    `;

    const migrateBtn = container.querySelector("#btnMigrateDeveloper");
    if (migrateBtn) migrateBtn.addEventListener("click", async () => {
      if (!confirm("আপনার বর্তমান Super Admin অ্যাকাউন্ট Developer রোলে স্থানান্তর করবেন?")) return;
      try {
        await migrateLegacySuperAdminToDeveloper();
        toast("রোল স্থানান্তর হয়েছে। নিরাপদে লগআউট করে আবার লগইন করুন।");
      } catch (err) { toast(err.message || "স্থানান্তর ব্যর্থ হয়েছে।", true); }
    });

    container.querySelector("#btnDevExport").addEventListener("click", () => {
      exportFullBlueprintJson(ws);
      toast("Blueprint JSON ডাউনলোড হয়েছে।");
    });

    container.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        activeTab = btn.dataset.tab;
        await renderDeveloperBuilderView(container, session);
      });
    });

    const body = container.querySelector("#devBody");
    if (activeTab === "dashboard") return renderOverview(body, ws);
    if (activeTab === "modules") return renderModules(body, container, session, ws);
    if (activeTab === "connections") return renderConnections(body, container, session, ws);
    if (activeTab === "forms") return renderForms(body, container, session, ws);
    if (activeTab === "pages") return renderPages(body, container, session, ws);
    if (activeTab === "menus") return renderMenus(body, container, session, ws);
    if (activeTab === "permissions") return renderPermissions(body, container, session, ws);
    if (activeTab === "workflows") return renderWorkflows(body, container, session, ws);
    if (activeTab === "notifications") return renderNotifications(body, container, session, ws);
    if (activeTab === "versions") return renderVersions(body, container, session, ws);
    if (activeTab === "history") return renderHistory(body, ws);
  } catch (err) {
    container.innerHTML = notice(err.message || String(err), "danger");
  }
}

function bindPublish(root, container, session) {
  root.querySelectorAll("[data-pub-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("আপনি কি নিশ্চিতভাবে এই Configuration লাইভ সিস্টেমে Publish করতে চান?")) return;
      try {
        const res = await publishConfiguration(session, btn.dataset.pubCol, btn.dataset.pubId, "Published via Developer Mode");
        toast(`সফলভাবে Publish হয়েছে (v${res.versionNumber})।`);
        await renderDeveloperBuilderView(container, session);
      } catch (err) { toast(err.message, true); }
    });
  });
}

function kpi(label, val, color = "#0b6e4f") {
  return `<div style="background:#fff;border:1px solid #e1ebe5;border-top:3px solid ${color};border-radius:10px;padding:12px;">
    <div style="font-size:12px;color:#556f63;">${esc(label)}</div>
    <div style="font-size:20px;font-weight:700;color:#143829;margin-top:4px;">${esc(val)}</div>
  </div>`;
}

function renderOverview(body, ws) {
  body.innerHTML = `
    ${notice("নিরাপত্তা গ্যারান্টি: Arbitrary JS/HTML, Security Rules এডিট বা Cloud Functions সোর্স পরিবর্তন Builder থেকে সম্পূর্ণ নিষিদ্ধ।", "info")}
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:10px;">
      ${kpi("মডিউল (module_configs)", ws.modules.length)}
      ${kpi("ফর্ম (form_schemas)", ws.forms.length)}
      ${kpi("ফিল্ড (field_definitions)", ws.fields.length)}
      ${kpi("পেজ (page_layouts)", ws.pages.length)}
      ${kpi("মেনু (menu_configs)", ws.menus.length)}
      ${kpi("পারমিশন (permission_configs)", ws.permissions.length, "#c9972c")}
      ${kpi("ওয়ার্কফ্লো (workflow_configs)", ws.workflows.length, "#c9972c")}
      ${kpi("নোটিফিকেশন (notification_configs)", ws.notifications.length)}
      ${kpi("Published ভার্সন", ws.versions.length, "#476357")}
    </div>
  `;
}

function renderConnections(body, container, session, ws) {
  const panelNames = {developer:"ডেভেলপার",president:"সভাপতি",secretary:"সাধারণ সম্পাদক",treasurer:"কোষাধ্যক্ষ",admin:"অ্যাডমিন",teacher:"শিক্ষক",accountant:"হিসাবরক্ষক",guardian:"অভিভাবক",mushref:"মুশরেফ",gatekeeper:"গেটকিপার"};
  const configured = Object.fromEntries((ws.modules||[]).filter(m=>m.systemModuleKey).map(m=>[m.systemModuleKey,m.panels||[]]));
  body.innerHTML = `<div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;">
    <h3 style="margin-top:0;color:#0b6e4f;">সিস্টেম মডিউল কোন কোন প্যানেলে দেখাবে</h3>
    <p style="font-size:13px;color:#52665d;">প্রতিটি মডিউলের জন্য প্যানেল নির্বাচন করে সংরক্ষণ করুন। কোনো সেটিং না থাকলে মডিউলটির ডিফল্ট সংযোগ বহাল থাকবে।</p>
    <div style="overflow:auto;"><table style="width:100%;border-collapse:collapse;font-size:13px;"><thead><tr style="background:#e8f5ee;"><th style="padding:9px;text-align:left;">মডিউল</th><th style="padding:9px;text-align:left;">যে প্যানেলে দেখাবে</th><th style="padding:9px;">সংরক্ষণ</th></tr></thead><tbody>
    ${Object.values(ADMIN_MODULE_DEFS).map(m=>{const chosen=configured[m.key]||m.linkedPanels||[];return `<tr style="border-top:1px solid #edf2ef;"><td style="padding:9px;"><strong>${esc(m.title||m.key)}</strong><div style="color:#718078;font-size:11px;">${esc(m.collection||"")}</div></td><td style="padding:9px;"><div style="display:flex;flex-wrap:wrap;gap:7px;">${ALL_PANELS.map(p=>`<label style="white-space:nowrap;"><input type="checkbox" data-sys-panel="${esc(m.key)}" value="${p}" ${chosen.includes(p)?"checked":""}/> ${esc(panelNames[p]||p)}</label>`).join("")}</div></td><td style="padding:9px;text-align:center;"><button class="btn btn-primary btn-sm" data-save-system-module="${esc(m.key)}">Save</button></td></tr>`}).join("")}
    </tbody></table></div></div>`;
  body.querySelectorAll("[data-save-system-module]").forEach(btn=>btn.addEventListener("click",async()=>{
    const key=btn.dataset.saveSystemModule; const panels=[...body.querySelectorAll(`[data-sys-panel="${key}"]:checked`)].map(x=>x.value);
    if(!panels.length){toast("অন্তত একটি প্যানেল নির্বাচন করুন।",true);return;}
    try{await setDoc(doc(db,"module_configs",`system_${key}`),{institutionId:session.institutionId,systemModuleKey:key,moduleId:`system_${key}`,nameBn:ADMIN_MODULE_DEFS[key].title,panels,enabled:true,status:"published",updatedBy:session.uid,updatedAt:serverTimestamp(),createdBy:session.uid,createdAt:serverTimestamp()},{merge:true});toast("মডিউল-প্যানেল সংযোগ সংরক্ষিত হয়েছে। লগইন সেশন রিফ্রেশ হলে প্যানেল মেনু আপডেট হবে।");}
    catch(err){toast(err.message||"সংরক্ষণ ব্যর্থ",true);}
  }));
}

function renderModules(body, container, session, ws) {
  body.innerHTML = `
    <form id="dmForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:8px;margin-bottom:14px;">
      <input name="moduleId" required placeholder="unique_module_id" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="nameBn" required placeholder="বাংলা নাম" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="nameEn" placeholder="English Name" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="icon" value="🧩" placeholder="আইকন" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="category" placeholder="ক্যাটাগরি" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <div style="grid-column:1/-1;display:flex;flex-wrap:wrap;gap:10px;font-size:12px;">
        <strong>Panel Assignment:</strong>
        ${ALL_PANELS.map((p) => `<label><input type="checkbox" name="panel_${p}" ${p === "admin" ? "checked" : ""} /> ${p}</label>`).join("")}
      </div>
      <button type="submit" style="padding:9px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">Module Draft তৈরি</button>
    </form>
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:8px;">ID / নাম</th><th style="padding:8px;">Panels</th><th style="padding:8px;">Enable</th><th style="padding:8px;">অ্যাকশন</th></tr></thead>
        <tbody>
          ${ws.modules.map((m) => `<tr style="border-top:1px solid #edf2ef;">
            <td style="padding:8px;">${esc(m.icon)} <strong>${esc(m.nameBn)}</strong> (<code>${esc(m.moduleId)}</code>)</td>
            <td style="padding:8px;">${esc((m.panels || []).join(", "))}</td>
            <td style="padding:8px;"><button data-tog-id="${esc(m.id)}" data-tog-val="${m.enabled ? "false" : "true"}" style="padding:4px 8px;background:${m.enabled ? "#0b6e4f" : "#6b7280"};color:#fff;border:none;border-radius:5px;cursor:pointer;font-size:11px;">${m.enabled ? "সক্রিয় (Disable)" : "নিষ্ক্রিয় (Enable)"}</button></td>
            <td style="padding:8px;">${pubAction("module_configs", m)} <button data-dup-id="${esc(m.id)}" style="padding:4px 8px;background:#c9972c;color:#fff;border:none;border-radius:5px;cursor:pointer;font-size:11px;">কপি</button></td>
          </tr>`).join("") || `<tr><td colspan="4" style="padding:12px;text-align:center;">কোনো মডিউল নেই।</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  body.querySelector("#dmForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const panels = ALL_PANELS.filter((p) => fd.get(`panel_${p}`) === "on");
    try {
      await createModuleConfig(session, {
        moduleId: fd.get("moduleId"),
        nameBn: fd.get("nameBn"),
        nameEn: fd.get("nameEn"),
        icon: fd.get("icon"),
        category: fd.get("category"),
        panels,
      });
      toast("মডিউল Draft তৈরি হয়েছে।");
      await renderDeveloperBuilderView(container, session);
    } catch (err) { toast(err.message, true); }
  });
  body.querySelectorAll("[data-tog-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await toggleModuleEnabled(session, btn.dataset.togId, btn.dataset.togVal === "true");
      toast("মডিউল স্ট্যাটাস আপডেট হয়েছে (কোনো ডেটা ডিলিট হয়নি)।");
      await renderDeveloperBuilderView(container, session);
    });
  });
  body.querySelectorAll("[data-dup-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await duplicateModuleConfig(session, btn.dataset.dupId);
      toast("মডিউল কপি করা হয়েছে।");
      await renderDeveloperBuilderView(container, session);
    });
  });
  bindPublish(body, container, session);
}

function renderForms(body, container, session, ws) {
  body.innerHTML = `
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;margin-bottom:14px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <h3 style="margin:0;color:#0b6e4f;">Visual Form Builder (18 Field Types)</h3>
        <div>
          <button data-pv="desktop" style="padding:4px 8px;border:1px solid #cbd5cf;border-radius:5px;cursor:pointer;">Desktop</button>
          <button data-pv="tablet" style="padding:4px 8px;border:1px solid #cbd5cf;border-radius:5px;cursor:pointer;">Tablet</button>
          <button data-pv="mobile" style="padding:4px 8px;border:1px solid #cbd5cf;border-radius:5px;cursor:pointer;">Mobile</button>
        </div>
      </div>
      <form id="dfForm" style="display:grid;gap:10px;">
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:8px;">
          <input name="formKey" required placeholder="form_key" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
          <input name="titleBn" required placeholder="ফর্মের নাম" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
          <select name="targetCollection" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">
            <option value="custom_form_submissions">custom_form_submissions (Safe Default)</option>
            ${SAFE_DATA_SOURCES.map((c) => `<option value="${c}">${c}</option>`).join("")}
          </select>
        </div>
        <div style="background:#f5faf7;border:1px dashed #9cc7b1;border-radius:8px;padding:10px;${previewWidthStyle()}">
          ${draftFields.map((f, i) => `
            <div style="display:flex;justify-content:space-between;align-items:center;background:#fff;border:1px solid #d9e7df;padding:6px 10px;border-radius:6px;margin-bottom:6px;font-size:13px;">
              <span>${i + 1}. <strong>${esc(f.labelBn)}</strong> (<code>${esc(f.key)}</code> • ${esc(f.type)}${f.required ? " *" : ""})</span>
              <span>
                <button type="button" data-fu="${i}" style="cursor:pointer;">↑</button>
                <button type="button" data-fd="${i}" style="cursor:pointer;">↓</button>
                <button type="button" data-fx="${i}" style="cursor:pointer;color:#b42318;">✕</button>
              </span>
            </div>
          `).join("")}
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:8px;">
          <input id="fKey" placeholder="field_key" style="padding:7px;border:1px solid #cbd5cf;border-radius:6px;" />
          <input id="fLabel" placeholder="লেবেল" style="padding:7px;border:1px solid #cbd5cf;border-radius:6px;" />
          <select id="fType" style="padding:7px;border:1px solid #cbd5cf;border-radius:6px;">
            ${FORM_FIELD_TYPES.map((t) => `<option value="${t}">${t}</option>`).join("")}
          </select>
          <button type="button" id="fAddBtn" style="padding:7px;background:#c9972c;color:#fff;border:none;border-radius:6px;cursor:pointer;">+ Field যোগ</button>
        </div>
        <button type="submit" style="padding:9px 16px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;justify-self:start;">Form Draft সংরক্ষণ</button>
      </form>
    </div>
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;">
      ${ws.forms.map((f) => `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-top:1px dashed #e1ebe5;font-size:13px;"><span><strong>${esc(f.titleBn)}</strong> (<code>${esc(f.formKey)}</code> • ${(f.fields || []).length} fields)</span><span>${pubAction("form_schemas", f)}</span></div>`).join("") || `<div style="font-size:13px;color:#667;">কোনো ফর্ম নেই।</div>`}
    </div>
  `;
  body.querySelectorAll("[data-pv]").forEach((b) => b.addEventListener("click", () => { previewDevice = b.dataset.pv; renderForms(body, container, session, ws); }));
  body.querySelectorAll("[data-fu]").forEach((b) => b.addEventListener("click", () => { moveItem(draftFields, Number(b.dataset.fu), -1); renderForms(body, container, session, ws); }));
  body.querySelectorAll("[data-fd]").forEach((b) => b.addEventListener("click", () => { moveItem(draftFields, Number(b.dataset.fd), 1); renderForms(body, container, session, ws); }));
  body.querySelectorAll("[data-fx]").forEach((b) => b.addEventListener("click", () => { draftFields.splice(Number(b.dataset.fx), 1); renderForms(body, container, session, ws); }));
  body.querySelector("#fAddBtn").addEventListener("click", () => {
    const key = body.querySelector("#fKey").value.trim();
    const labelBn = body.querySelector("#fLabel").value.trim();
    const type = body.querySelector("#fType").value;
    if (!key || !labelBn) return toast("Field Key এবং লেবেল দিন।", true);
    draftFields.push({ fieldId: `fld_${key}`, key, labelBn, type, required: false });
    renderForms(body, container, session, ws);
  });
  body.querySelector("#dfForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await saveFormSchema(session, { formKey: fd.get("formKey"), titleBn: fd.get("titleBn"), targetCollection: fd.get("targetCollection"), fields: draftFields });
      draftFields = [{ fieldId: "fld_title", key: "title", labelBn: "শিরোনাম", type: "text", required: true }];
      toast("Form Draft ও field_definitions সংরক্ষিত হয়েছে।");
      await renderDeveloperBuilderView(container, session);
    } catch (err) { toast(err.message, true); }
  });
  bindPublish(body, container, session);
}

function renderPages(body, container, session, ws) {
  body.innerHTML = `
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;margin-bottom:14px;">
      <form id="dpForm" style="display:grid;gap:10px;">
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:8px;">
          <input name="pageKey" required placeholder="page_key" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
          <input name="titleBn" required placeholder="পেজের শিরোনাম" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
          <select name="panel" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">${ALL_PANELS.map((p) => `<option value="${p}">${p}</option>`).join("")}</select>
        </div>
        <div style="background:#f5faf7;border:1px dashed #9cc7b1;border-radius:8px;padding:10px;">
          ${draftComponents.map((c, i) => `<div style="display:flex;justify-content:space-between;padding:4px 0;font-size:13px;"><span>${i + 1}. <strong>${esc(c.type)}</strong>: ${esc(c.title)} ${c.dataSource ? `(${esc(c.dataSource)})` : ""}</span><span><button type="button" data-cu="${i}">↑</button><button type="button" data-cd="${i}">↓</button><button type="button" data-cx="${i}" style="color:#b42318;">✕</button></span></div>`).join("")}
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:8px;">
          <select id="cType" style="padding:7px;border:1px solid #cbd5cf;border-radius:6px;">${PAGE_COMPONENTS.map((c) => `<option value="${c}">${c}</option>`).join("")}</select>
          <input id="cTitle" placeholder="Title" style="padding:7px;border:1px solid #cbd5cf;border-radius:6px;" />
          <select id="cSource" style="padding:7px;border:1px solid #cbd5cf;border-radius:6px;"><option value="">Data Source (ঐচ্ছিক)</option>${SAFE_DATA_SOURCES.map((d) => `<option value="${d}">${d}</option>`).join("")}</select>
          <button type="button" id="cAddBtn" style="padding:7px;background:#c9972c;color:#fff;border:none;border-radius:6px;cursor:pointer;">+ Component যোগ</button>
        </div>
        <button type="submit" style="padding:9px 16px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;justify-self:start;">Page Draft সংরক্ষণ</button>
      </form>
    </div>
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;">
      ${ws.pages.map((p) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-top:1px dashed #e1ebe5;font-size:13px;"><span><strong>${esc(p.titleBn)}</strong> (<code>${esc(p.pageKey)}</code> • ${esc(p.panel)})</span><span>${pubAction("page_layouts", p)}</span></div>`).join("") || `<div style="font-size:13px;color:#667;">কোনো কাস্টম পেজ নেই।</div>`}
    </div>
  `;
  body.querySelectorAll("[data-cu]").forEach((b) => b.addEventListener("click", () => { moveItem(draftComponents, Number(b.dataset.cu), -1); renderPages(body, container, session, ws); }));
  body.querySelectorAll("[data-cd]").forEach((b) => b.addEventListener("click", () => { moveItem(draftComponents, Number(b.dataset.cd), 1); renderPages(body, container, session, ws); }));
  body.querySelectorAll("[data-cx]").forEach((b) => b.addEventListener("click", () => { draftComponents.splice(Number(b.dataset.cx), 1); renderPages(body, container, session, ws); }));
  body.querySelector("#cAddBtn").addEventListener("click", () => {
    draftComponents.push({ type: body.querySelector("#cType").value, title: body.querySelector("#cTitle").value.trim(), dataSource: body.querySelector("#cSource").value });
    renderPages(body, container, session, ws);
  });
  body.querySelector("#dpForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await savePageLayout(session, { pageKey: fd.get("pageKey"), titleBn: fd.get("titleBn"), panel: fd.get("panel"), components: draftComponents });
      toast("Page Draft সংরক্ষিত হয়েছে।");
      await renderDeveloperBuilderView(container, session);
    } catch (err) { toast(err.message, true); }
  });
  bindPublish(body, container, session);
}

function renderMenus(body, container, session, ws) {
  body.innerHTML = `
    <form id="dmnuForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;margin-bottom:14px;">
      <input name="menuKey" required placeholder="menu_key" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="labelBn" required placeholder="মেনু নাম" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="icon" value="📌" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <select name="panel" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">${ALL_PANELS.map((p) => `<option value="${p}">${p}</option>`).join("")}</select>
      <input name="targetLinkKey" placeholder="page/module key" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <button type="submit" style="padding:9px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">Menu Draft সংরক্ষণ</button>
    </form>
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;">
      ${ws.menus.map((m) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-top:1px dashed #e1ebe5;font-size:13px;"><span>${esc(m.icon)} <strong>${esc(m.labelBn)}</strong> (${esc(m.panel)})</span><span>${pubAction("menu_configs", m)}</span></div>`).join("") || `<div style="font-size:13px;color:#667;">কোনো কাস্টম মেনু নেই।</div>`}
    </div>
  `;
  body.querySelector("#dmnuForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await saveMenuConfig(session, Object.fromEntries(new FormData(e.target).entries()));
      toast("Menu Draft সংরক্ষিত হয়েছে।");
      await renderDeveloperBuilderView(container, session);
    } catch (err) { toast(err.message, true); }
  });
  bindPublish(body, container, session);
}

function renderPermissions(body, container, session, ws) {
  body.innerHTML = `
    <form id="dprmForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;margin-bottom:14px;">
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
        <input name="resourceKey" required placeholder="resource_key" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;min-width:220px;" />
        <button type="submit" style="padding:9px 14px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">Permission Draft সংরক্ষণ</button>
      </div>
      <div style="overflow-x:auto;">
        <table style="width:100%;border-collapse:collapse;font-size:12px;">
          <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:6px;">Role</th>${PERMISSION_ACTIONS.map((a) => `<th style="padding:4px;">${a}</th>`).join("")}</tr></thead>
          <tbody>
            ${ALL_PANELS.map((r) => `<tr style="border-top:1px solid #edf2ef;"><td style="padding:6px;"><strong>${r}</strong></td>${PERMISSION_ACTIONS.map((a) => `<td style="text-align:center;"><input type="checkbox" name="${r}_${a}" ${r === "admin" && a !== "delete" ? "checked" : ""} /></td>`).join("")}</tr>`).join("")}
          </tbody>
        </table>
      </div>
    </form>
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;">
      ${ws.permissions.map((p) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-top:1px dashed #e1ebe5;font-size:13px;"><code>${esc(p.resourceKey)}</code><span>${pubAction("permission_configs", p)}</span></div>`).join("") || `<div style="font-size:13px;color:#667;">কোনো পারমিশন কনফিগ নেই।</div>`}
    </div>
  `;
  body.querySelector("#dprmForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const roleMatrix = {};
    for (const r of ALL_PANELS) {
      roleMatrix[r] = {};
      for (const a of PERMISSION_ACTIONS) roleMatrix[r][a] = fd.get(`${r}_${a}`) === "on";
    }
    try {
      await savePermissionConfig(session, { resourceKey: fd.get("resourceKey"), roleMatrix });
      toast("Permission Draft সংরক্ষিত হয়েছে।");
      await renderDeveloperBuilderView(container, session);
    } catch (err) { toast(err.message, true); }
  });
  bindPublish(body, container, session);
}

function renderWorkflows(body, container, session, ws) {
  body.innerHTML = `
    <form id="dwflForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;display:grid;gap:10px;margin-bottom:14px;">
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:8px;">
        <input name="workflowKey" required placeholder="workflow_key" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
        <input name="titleBn" required placeholder="ওয়ার্কফ্লো নাম" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
        <select name="triggerEvent" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">${NOTIFICATION_TRIGGERS.map((t) => `<option value="${t}">${t}</option>`).join("")}</select>
      </div>
      <div style="background:#f5faf7;border:1px dashed #9cc7b1;border-radius:8px;padding:10px;">
        ${draftSteps.map((s, i) => `<div style="display:flex;justify-content:space-between;padding:4px 0;font-size:13px;"><span>${i + 1}. <strong>${esc(s.stepName)}</strong> → ${esc(s.assignedRole)} (${esc(s.actionTemplate)})</span><span><button type="button" data-su="${i}">↑</button><button type="button" data-sd="${i}">↓</button><button type="button" data-sx="${i}" style="color:#b42318;">✕</button></span></div>`).join("")}
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:8px;">
        <input id="sName" placeholder="ধাপের নাম" style="padding:7px;border:1px solid #cbd5cf;border-radius:6px;" />
        <select id="sRole" style="padding:7px;border:1px solid #cbd5cf;border-radius:6px;">${ALL_PANELS.map((p) => `<option value="${p}">${p}</option>`).join("")}</select>
        <select id="sAct" style="padding:7px;border:1px solid #cbd5cf;border-radius:6px;">${ALLOWED_WORKFLOW_ACTIONS.map((a) => `<option value="${a}">${a}</option>`).join("")}</select>
        <button type="button" id="sAddBtn" style="padding:7px;background:#c9972c;color:#fff;border:none;border-radius:6px;cursor:pointer;">+ ধাপ যোগ</button>
      </div>
      <button type="submit" style="padding:9px 16px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;justify-self:start;">Workflow Draft সংরক্ষণ</button>
    </form>
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;">
      ${ws.workflows.map((w) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-top:1px dashed #e1ebe5;font-size:13px;"><span><strong>${esc(w.titleBn)}</strong> (${(w.steps || []).length} ধাপ)</span><span>${pubAction("workflow_configs", w)}</span></div>`).join("") || `<div style="font-size:13px;color:#667;">কোনো ওয়ার্কফ্লো নেই।</div>`}
    </div>
  `;
  body.querySelectorAll("[data-su]").forEach((b) => b.addEventListener("click", () => { moveItem(draftSteps, Number(b.dataset.su), -1); renderWorkflows(body, container, session, ws); }));
  body.querySelectorAll("[data-sd]").forEach((b) => b.addEventListener("click", () => { moveItem(draftSteps, Number(b.dataset.sd), 1); renderWorkflows(body, container, session, ws); }));
  body.querySelectorAll("[data-sx]").forEach((b) => b.addEventListener("click", () => { draftSteps.splice(Number(b.dataset.sx), 1); renderWorkflows(body, container, session, ws); }));
  body.querySelector("#sAddBtn").addEventListener("click", () => {
    const n = body.querySelector("#sName").value.trim();
    if (!n) return toast("ধাপের নাম দিন।", true);
    draftSteps.push({ stepName: n, assignedRole: body.querySelector("#sRole").value, actionTemplate: body.querySelector("#sAct").value, deadlineHours: 24 });
    renderWorkflows(body, container, session, ws);
  });
  body.querySelector("#dwflForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await saveWorkflowConfig(session, { workflowKey: fd.get("workflowKey"), titleBn: fd.get("titleBn"), triggerEvent: fd.get("triggerEvent"), steps: draftSteps });
      toast("Workflow Draft সংরক্ষিত হয়েছে।");
      await renderDeveloperBuilderView(container, session);
    } catch (err) { toast(err.message, true); }
  });
  bindPublish(body, container, session);
}

function renderNotifications(body, container, session, ws) {
  body.innerHTML = `
    <form id="dntfForm" style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:8px;margin-bottom:14px;">
      <input name="configKey" required placeholder="notification_key" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <input name="nameBn" required placeholder="নোটিফিকেশন নাম" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;" />
      <select name="triggerEvent" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">${NOTIFICATION_TRIGGERS.map((t) => `<option value="${t}">${t}</option>`).join("")}</select>
      <select name="recipientRole" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;">${ALL_PANELS.map((p) => `<option value="${p}">${p}</option>`).join("")}</select>
      <input name="templateBn" required placeholder="বার্তা টেমপ্লেট" style="padding:8px;border:1px solid #cbd5cf;border-radius:6px;grid-column:1/-1;" />
      <button type="submit" style="padding:9px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;">Notification Draft তৈরি</button>
    </form>
    <div style="background:#fff;border:1px solid #e1ebe5;border-radius:10px;padding:12px;">
      ${ws.notifications.map((n) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-top:1px dashed #e1ebe5;font-size:13px;"><span><strong>${esc(n.nameBn)}</strong> → ${esc(n.recipientRole)} (${esc(n.triggerEvent)})</span><span>${pubAction("notification_configs", n)}</span></div>`).join("") || `<div style="font-size:13px;color:#667;">কোনো নোটিফিকেশন রুল নেই।</div>`}
    </div>
  `;
  body.querySelector("#dntfForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await saveNotificationConfig(session, Object.fromEntries(new FormData(e.target).entries()));
      toast("Notification Draft সংরক্ষিত হয়েছে।");
      await renderDeveloperBuilderView(container, session);
    } catch (err) { toast(err.message, true); }
  });
  bindPublish(body, container, session);
}

function renderVersions(body, container, session, ws) {
  body.innerHTML = `
    ${notice("Rollback করলে পূর্বের Configuration পুনরায় সক্রিয় হবে; কোনো Student, Payment, Attendance বা Result ডেটা ডিলিট হবে না।", "warn")}
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:8px;">কালেকশন</th><th style="padding:8px;">Config ID</th><th style="padding:8px;">ভার্সন</th><th style="padding:8px;">অ্যাকশন</th></tr></thead>
        <tbody>
          ${ws.versions.map((v) => `<tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">${esc(v.targetCollection)}</td><td style="padding:8px;"><code>${esc(v.configurationId)}</code></td><td style="padding:8px;">v${esc(v.versionNumber)}</td><td style="padding:8px;"><button data-rb-id="${esc(v.id)}" style="padding:4px 10px;background:#c9972c;color:#fff;border:none;border-radius:6px;cursor:pointer;">Rollback</button></td></tr>`).join("") || `<tr><td colspan="4" style="padding:12px;text-align:center;">কোনো প্রকাশিত ভার্সন নেই।</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  body.querySelectorAll("[data-rb-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("পূর্বের এই ভার্সনে Rollback করতে চান?")) return;
      try {
        const res = await rollbackToVersion(session, btn.dataset.rbId);
        toast(`সফলভাবে v${res.restoredVersion}-এ Rollback হয়েছে।`);
        await renderDeveloperBuilderView(container, session);
      } catch (err) { toast(err.message, true); }
    });
  });
}

function renderHistory(body, ws) {
  body.innerHTML = `
    <div style="overflow-x:auto;background:#fff;border:1px solid #e1ebe5;border-radius:10px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#e8f5ee;color:#0b6e4f;"><th style="padding:8px;">Action</th><th style="padding:8px;">Collection</th><th style="padding:8px;">Actor Role</th><th style="padding:8px;">Target</th></tr></thead>
        <tbody>
          ${ws.audits.map((a) => `<tr style="border-top:1px solid #edf2ef;"><td style="padding:8px;">${esc(a.action)}</td><td style="padding:8px;">${esc(a.targetCollection || "-")}</td><td style="padding:8px;">${esc(a.actorRole || "-")}</td><td style="padding:8px;"><code>${esc(a.targetId || "-")}</code></td></tr>`).join("") || `<tr><td colspan="4" style="padding:12px;text-align:center;">কোনো Audit Log নেই।</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
}
