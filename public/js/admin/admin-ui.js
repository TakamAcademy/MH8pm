/**
 * Complete Admin Management System UI (Phase 04)
 * - Searchable, Filterable, Paginated Data Tables
 * - Dynamic Modal Form with File Upload, Conflict Detection & Validation
 * - Complete Profile Modal + Student ID Card Print + Marksheet Print
 * - User & Role Management (Create, Approve Pending, Role Assign, Suspend/Disable, Reset)
 * - 12 Reports & Analytics Hub (PDF/Print & CSV/Excel Export)
 * - System Settings Editor (Institution branding, academic, attendance, result, theme)
 * - Toast Notifications & Confirmation Dialog
 */
import {
  ADMIN_MODULE_DEFS,
  ADMIN_REPORT_TYPES,
} from "./admin-modules.config.js";
import {
  listModuleRecords,
  saveModuleRecord,
  archiveModuleRecord,
  restoreModuleRecord,
  uploadAdminAsset,
  saveInstitutionSettings,
  loadInstitutionSettings,
  exportRowsToCsv,
  printReportHtml,
  printStudentIdCard,
  printMarksheetHtml,
  archiveAllDemoData,
  assignSingleClassTeacher,
  linkUserToTeacherProfile,
  downloadModuleImportTemplate,
  parseSpreadsheetFile,
  importModuleRecordsFromRows,
} from "./admin-crud.service.js";
import {
  adminCreateUser,
  adminApprovePendingUser,
  adminUpdateUserRoleAndStatus,
  requestPasswordReset,
} from "../auth-service.js";
import { toBnNumber } from "../dashboard-service.js";
import { resolveClassDisplayName } from "../class-label.js";

function esc(v) {
  return String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// ==================== TOAST & CONFIRM ====================
export function showToast(msg, type = "success") {
  let host = document.getElementById("toastHost");
  if (!host) {
    host = document.createElement("div");
    host.id = "toastHost";
    host.className = "toast-host";
    document.body.appendChild(host);
  }
  const t = document.createElement("div");
  t.className = `toast toast-${type}`;
  t.textContent = msg;
  host.appendChild(t);
  setTimeout(() => t.remove(), 3800);
}

function showModal(title, bodyHtml, onMount) {
  closeModal();
  const overlay = document.createElement("div");
  overlay.id = "adminModalOverlay";
  overlay.className = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal-box" role="dialog" aria-modal="true">
      <div class="modal-head">
        <h3>${esc(title)}</h3>
        <button type="button" class="modal-close" id="adminModalClose">×</button>
      </div>
      <div class="modal-body">${bodyHtml}</div>
    </div>
  `;
  document.body.appendChild(overlay);
  overlay.onclick = (e) => { if (e.target === overlay) closeModal(); };
  document.getElementById("adminModalClose").onclick = closeModal;
  if (typeof onMount === "function") onMount(overlay);
}

function closeModal() {
  const existing = document.getElementById("adminModalOverlay");
  if (existing) existing.remove();
}

function formatCell(val) {
  if (Array.isArray(val)) return val.join(", ");
  if (val === true || val === "true") return "হ্যাঁ";
  if (val === false || val === "false") return "না";
  if (typeof val === "object" && val !== null) return JSON.stringify(val);
  return String(val ?? "");
}

function parseOption(opt) {
  const parts = String(opt).split(":");
  return parts.length >= 2 ? { value: parts[0], label: parts.slice(1).join(":") } : { value: opt, label: opt };
}

// ==================== GENERIC MODULE CRUD VIEW ====================
export async function renderAdminModuleView(container, modKey, session) {
  const modDef = ADMIN_MODULE_DEFS[modKey];
  if (!modDef) {
    container.innerHTML = `<div class="section-card"><div class="state-box error">অজানা মডিউল: ${esc(modKey)}</div></div>`;
    return;
  }

  let state = {
    rows: [],
    search: "",
    statusFilter: "active",
    classFilter: "all",
    showArchived: false,
    page: 1,
    pageSize: 10,
    classesList: [],
    teachersList: [],
    classNameById: new Map(),
    teacherNameById: new Map(),
  };

  async function loadAndDraw() {
    container.innerHTML = `<div class="page-head"><div><h1>${esc(modDef.title)}</h1></div></div><div class="section-card"><div class="state-box">⏳ Firestore থেকে ডেটা লোড হচ্ছে...</div></div>`;
    try {
      const [rowsData, refClasses, refTeachers] = await Promise.all([
        listModuleRecords(modDef.collection, session.institutionId, { includeArchived: true }),
        modKey === "classes" ? Promise.resolve(null) : listModuleRecords("classes", session.institutionId, { includeArchived: true }).catch(() => []),
        modKey === "teachers" ? Promise.resolve(null) : listModuleRecords("teachers", session.institutionId).catch(() => []),
      ]);
      state.rows = rowsData;
      const clsList = [...(refClasses || rowsData)].sort((a, b) => {
        const ao = Number(a.sortOrder ?? 9999);
        const bo = Number(b.sortOrder ?? 9999);
        if (ao !== bo) return ao - bo;
        return String(a.name || a.id).localeCompare(String(b.name || b.id), "bn");
      });
      const tchList = refTeachers || rowsData;
      state.classesList = clsList;
      state.teachersList = tchList;
      state.classNameById = new Map(
        clsList.map((c) => {
          const base = resolveClassDisplayName(c.id, c.name);
          return [c.id, `${base}${c.section ? " (" + c.section + ")" : ""}`];
        })
      );
      const tMap = new Map();
      tchList.forEach((t) => {
        const label = `${t.name || t.id}`;
        if (t.id) tMap.set(t.id, label);
        if (t.userUid) tMap.set(t.userUid, label);
      });
      state.teacherNameById = tMap;
      drawTable();
    } catch (err) {
      container.innerHTML = `<div class="page-head"><div><h1>${esc(modDef.title)}</h1></div></div><div class="section-card"><div class="state-box error">ডেটা লোড ব্যর্থ: ${esc(err.message)}</div></div>`;
    }
  }

  function getFiltered() {
    const out = state.rows.filter((r) => {
      if (!state.showArchived && r.isDeleted) return false;
      if (state.statusFilter !== "all" && r.status !== state.statusFilter) return false;
      if (modKey === "students" && state.classFilter !== "all" && r.classId !== state.classFilter) return false;
      if (state.search.trim()) {
        const hay = JSON.stringify(r).toLowerCase();
        if (!hay.includes(state.search.trim().toLowerCase())) return false;
      }
      return true;
    });
    if (modKey === "students") {
      out.sort((a, b) => {
        const ca = String(a.classId || "").localeCompare(String(b.classId || ""));
        if (ca !== 0) return ca;
        return Number(a.rollNo ?? 99999) - Number(b.rollNo ?? 99999);
      });
    }
    return out;
  }

  function drawTable() {
    const filtered = getFiltered();
    const totalPages = Math.max(1, Math.ceil(filtered.length / state.pageSize));
    if (state.page > totalPages) state.page = totalPages;
    const slice = filtered.slice((state.page - 1) * state.pageSize, state.page * state.pageSize);

    const cols = modDef.columns;
    const linkedBadges = (modDef.linkedPanels || []).map((p) => `<span class="status-tag">${esc(p)}</span>`).join(" ");

    container.innerHTML = `
      <div class="page-head">
        <div>
          <h1>${esc(modDef.title)}</h1>
          <p>এই মডিউলের সাথে সংযুক্ত প্যানেল: ${linkedBadges} • মোট রেকর্ড: <strong>${toBnNumber(filtered.length)}</strong></p>
        </div>
        <div class="toolbar-actions">
          <button type="button" class="btn btn-primary btn-sm" id="admAddBtn">+ নতুন যোগ করুন</button>
          ${["students", "classes", "teachers", "routines"].includes(modKey) ? '<button type="button" class="btn btn-outline btn-sm" style="color:var(--danger)" id="admArchiveAllDemoData">সব ডেমো ডেটা মুছুন</button>' : ""}
          <button type="button" class="btn btn-outline btn-sm" id="admImportTemplateBtn" title="নমুনা CSV ফরম্যাট ডাউনলোড">নমুনা ফাইল</button>
          <button type="button" class="btn btn-outline btn-sm" id="admImportFileBtn" title="Excel (.xlsx/.xls) বা CSV ইমপোর্ট">⬆ Excel/CSV Import</button>
          <input type="file" id="admImportFileInput" accept=".csv,.xlsx,.xls" class="hidden" />
          <button type="button" class="btn btn-outline btn-sm" id="admExportCsv">Excel/CSV</button>
          <button type="button" class="btn btn-outline btn-sm" id="admPrintBtn">PDF/Print</button>
        </div>
      </div>

      <div class="section-card">
        <div class="table-toolbar">
          <input id="admSearchInput" type="search" placeholder="খুঁজুন (নাম, ID, মোবাইল...)" value="${esc(state.search)}" />
          ${modKey === "students" ? (() => {
            const baseRows = state.rows.filter((r) => (state.showArchived || !r.isDeleted) && (state.statusFilter === "all" || r.status === state.statusFilter));
            const countByClass = new Map();
            baseRows.forEach((r) => {
              const cid = r.classId || "";
              countByClass.set(cid, (countByClass.get(cid) || 0) + 1);
            });
            const opts = state.classesList.map((c) => {
              const cnt = countByClass.get(c.id) || 0;
              const label = `${resolveClassDisplayName(c.id, c.name)}${c.section ? " (" + c.section + ")" : ""} — ${toBnNumber(cnt)} জন`;
              return `<option value="${esc(c.id)}" ${state.classFilter === c.id ? "selected" : ""}>${esc(label)}</option>`;
            }).join("");
            return `<select id="admClassFilter"><option value="all" ${state.classFilter === "all" ? "selected" : ""}>সকল ক্লাসের ছাত্র (${toBnNumber(baseRows.length)} জন)</option>${opts}</select>`;
          })() : ""}
          <select id="admStatusFilter">
            <option value="all" ${state.statusFilter === "all" ? "selected" : ""}>সকল স্ট্যাটাস</option>
            <option value="active" ${state.statusFilter === "active" ? "selected" : ""}>সক্রিয়</option>
            <option value="pending_mushref" ${state.statusFilter === "pending_mushref" ? "selected" : ""}>অপেক্ষমাণ (ছুটি)</option>
            <option value="approved_for_gate" ${state.statusFilter === "approved_for_gate" ? "selected" : ""}>অনুমোদিত (গেট পাস)</option>
            <option value="draft" ${state.statusFilter === "draft" ? "selected" : ""}>খসড়া</option>
            <option value="published" ${state.statusFilter === "published" ? "selected" : ""}>প্রকাশিত</option>
            <option value="archived" ${state.statusFilter === "archived" ? "selected" : ""}>আর্কাইভড</option>
          </select>
          <label class="chk-inline"><input type="checkbox" id="admShowArchived" ${state.showArchived ? "checked" : ""} /> আর্কাইভ দেখান</label>
        </div>

        ${
          slice.length === 0
            ? `<div class="state-box">কোনো রেকর্ড পাওয়া যায়নি। নতুন রেকর্ড যোগ করতে "+ নতুন যোগ করুন" বাটনে ক্লিক করুন।</div>`
            : `
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  ${cols.map((c) => `<th>${esc(c)}</th>`).join("")}
                  <th>অ্যাকশন</th>
                </tr>
              </thead>
              <tbody>
                ${slice
                  .map(
                    (r) => `
                  <tr>
                    ${cols.map((c) => {
                      let displayVal = r[c];
                      if (c === "classId" && displayVal) {
                        displayVal = resolveClassDisplayName(displayVal, r.className, state.classNameById);
                      } else if ((c === "classTeacherId" || c === "teacherId") && displayVal) {
                        displayVal = state.teacherNameById.get(displayVal) || displayVal;
                      } else if (c === "personId" && modKey === "attendance") {
                        if (r.personType === "teacher") {
                          displayVal = r.teacherName || state.teacherNameById.get(displayVal) || displayVal;
                        } else if (r.personType === "student") {
                          displayVal = r.studentName || displayVal;
                        }
                      }
                      return `<td>${esc(formatCell(displayVal))}</td>`;
                    }).join("")}
                    <td class="action-cell">
                      <button type="button" class="btn btn-outline btn-sm" data-view="${esc(r.id)}">দেখুন</button>
                      <button type="button" class="btn btn-outline btn-sm" data-edit="${esc(r.id)}">এডিট</button>
                      ${modDef.idCard ? `<button type="button" class="btn btn-gold btn-sm" data-idcard="${esc(r.id)}">ID</button>` : ""}
                      ${modDef.marksheet ? `<button type="button" class="btn btn-gold btn-sm" data-marksheet="${esc(r.id)}">মার্কশিট</button>` : ""}
                      ${
                        !r.isDeleted
                          ? `<button type="button" class="btn btn-outline btn-sm" style="color:var(--danger)" data-archive="${esc(r.id)}">আর্কাইভ</button>`
                          : `<button type="button" class="btn btn-outline btn-sm" style="color:var(--success)" data-restore="${esc(r.id)}">পুনরুদ্ধার</button>`
                      }
                    </td>
                  </tr>
                `
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
          <div class="pagination">
            <span>পৃষ্ঠা ${toBnNumber(state.page)} / ${toBnNumber(totalPages)}</span>
            <div>
              <button type="button" class="btn btn-outline btn-sm" id="pgPrev" ${state.page <= 1 ? "disabled" : ""}>← আগের</button>
              <button type="button" class="btn btn-outline btn-sm" id="pgNext" ${state.page >= totalPages ? "disabled" : ""}>পরের →</button>
            </div>
          </div>
        `
        }
      </div>
    `;

    document.getElementById("admAddBtn").onclick = () => openRecordModal(null);
    const archiveAllDemoBtn = document.getElementById("admArchiveAllDemoData");
    if (archiveAllDemoBtn) archiveAllDemoBtn.onclick = async () => {
      if (!confirm("সকল ডেমো ছাত্র, ডেমো ক্লাস, ডেমো শিক্ষক ও ডেমো রুটিন আর্কাইভ করে তালিকা থেকে মুছে ফেলবেন? (আসল ডেটা নিরাপদ থাকবে)")) return;
      try {
        archiveAllDemoBtn.disabled = true;
        archiveAllDemoBtn.textContent = "মুছে ফেলা হচ্ছে...";
        const r = await archiveAllDemoData(session);
        showToast(`মোট ${toBnNumber(r.totalArchived)}টি ডেমো রেকর্ড মুছে ফেলা (আর্কাইভ) হয়েছে।`);
        await loadAndDraw();
      } catch(err) {
        showToast(err.message, "error");
        archiveAllDemoBtn.disabled = false;
        archiveAllDemoBtn.textContent = "সব ডেমো ডেটা মুছুন";
      }
    };
    const tplBtn = document.getElementById("admImportTemplateBtn");
    if (tplBtn) tplBtn.onclick = () => downloadModuleImportTemplate(modDef);
    const impBtn = document.getElementById("admImportFileBtn");
    const impInput = document.getElementById("admImportFileInput");
    if (impBtn && impInput) {
      impBtn.onclick = () => { impInput.value = ""; impInput.click(); };
      impInput.onchange = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const rows = await parseSpreadsheetFile(file);
          if (!rows.length) return showToast("ফাইলে কোনো ডেটা পাওয়া যায়নি।", "error");
          const selectedClass = modKey === "students" && state.classFilter !== "all"
            ? state.classesList.find((c) => c.id === state.classFilter)
            : null;
          const targetLabel = selectedClass
            ? `${selectedClass.name || selectedClass.id}${selectedClass.section ? " (" + selectedClass.section + ")" : ""}`
            : modDef.title;
          if (!confirm(`"${file.name}" থেকে ${toBnNumber(rows.length)}টি সারি "${targetLabel}"-এ ইমপোর্ট করবেন?`)) return;
          impBtn.disabled = true;
          impBtn.textContent = "ইমপোর্ট হচ্ছে...";
          const res = await importModuleRecordsFromRows(modDef, rows, session, {
            defaultClassId: selectedClass?.id || "",
            defaultDepartment: selectedClass?.department || "",
            classList: state.classesList,
          });
          showToast(`ইমপোর্ট সম্পন্ন: সফল ${toBnNumber(res.imported)}, বাদ ${toBnNumber(res.skipped)}${res.errors.length ? " (" + res.errors[0] + ")" : ""}`);
          await loadAndDraw();
        } catch (err) {
          showToast(err.message || "ইমপোর্ট ব্যর্থ হয়েছে।", "error");
        } finally {
          impBtn.disabled = false;
          impBtn.textContent = "⬆ Excel/CSV Import";
        }
      };
    }
    document.getElementById("admExportCsv").onclick = () => exportRowsToCsv(`${modDef.collection}_export`, filtered, cols);
    document.getElementById("admPrintBtn").onclick = () => printReportHtml(modDef.title, cols, filtered);
    document.getElementById("admSearchInput").oninput = (e) => { state.search = e.target.value; state.page = 1; drawTable(); };
    document.getElementById("admStatusFilter").onchange = (e) => { state.statusFilter = e.target.value; state.page = 1; drawTable(); };
    const classFilterEl = document.getElementById("admClassFilter");
    if (classFilterEl) classFilterEl.onchange = (e) => { state.classFilter = e.target.value; state.page = 1; drawTable(); };
    document.getElementById("admShowArchived").onchange = (e) => { state.showArchived = e.target.checked; drawTable(); };
    const prev = document.getElementById("pgPrev");
    const next = document.getElementById("pgNext");
    if (prev) prev.onclick = () => { state.page--; drawTable(); };
    if (next) next.onclick = () => { state.page++; drawTable(); };

    container.querySelectorAll("[data-view]").forEach((b) => {
      b.onclick = () => openProfileModal(state.rows.find((x) => x.id === b.dataset.view));
    });
    container.querySelectorAll("[data-edit]").forEach((b) => {
      b.onclick = () => openRecordModal(state.rows.find((x) => x.id === b.dataset.edit));
    });
    container.querySelectorAll("[data-idcard]").forEach((b) => {
      b.onclick = () => { const rec = state.rows.find((x) => x.id === b.dataset.idcard); printStudentIdCard(rec, undefined, resolveClassDisplayName(rec?.classId, rec?.className, state.classNameById)); };
    });
    container.querySelectorAll("[data-marksheet]").forEach((b) => {
      b.onclick = () => { const rec = state.rows.find((x) => x.id === b.dataset.marksheet); printMarksheetHtml(rec, undefined, resolveClassDisplayName(rec?.classId, rec?.className, state.classNameById)); };
    });
    container.querySelectorAll("[data-archive]").forEach((b) => {
      b.onclick = async () => {
        if (!confirm("আপনি কি এই রেকর্ডটি আর্কাইভ (Soft Delete) করতে চান?")) return;
        try {
          await archiveModuleRecord(modDef.collection, b.dataset.archive, session);
          showToast("রেকর্ডটি নিরাপদে আর্কাইভ করা হয়েছে।");
          loadAndDraw();
        } catch (err) {
          showToast(err.message, "error");
        }
      };
    });
    container.querySelectorAll("[data-restore]").forEach((b) => {
      b.onclick = async () => {
        try {
          await restoreModuleRecord(modDef.collection, b.dataset.restore, session);
          showToast("রেকর্ডটি পুনরুদ্ধার করা হয়েছে।");
          loadAndDraw();
        } catch (err) {
          showToast(err.message, "error");
        }
      };
    });
  }

  function openProfileModal(rec) {
    if (!rec) return;
    const rows = Object.entries(rec)
      .filter(([k]) => !["createdAt", "updatedAt", "deletedAt"].includes(k))
      .map(([k, v]) => {
        let dv = v;
        if (k === "classId" && dv) dv = resolveClassDisplayName(dv, rec.className, state.classNameById);
        else if ((k === "classTeacherId" || k === "teacherId") && dv) dv = state.teacherNameById.get(dv) ? `${state.teacherNameById.get(dv)} (${dv})` : dv;
        return `<tr><th style="width:36%">${esc(k)}</th><td>${esc(formatCell(dv))}</td></tr>`;
      })
      .join("");
    showModal(`প্রোফাইল বিবরণ — ${rec.name || rec.studentName || rec.title || rec.id}`, `
      <div class="table-wrap"><table><tbody>${rows}</tbody></table></div>
      <div style="margin-top:14px;display:flex;gap:8px;justify-content:flex-end;">
        ${modDef.idCard ? `<button type="button" class="btn btn-gold btn-sm" id="profIdBtn">ID কার্ড প্রিন্ট</button>` : ""}
        ${modDef.marksheet ? `<button type="button" class="btn btn-gold btn-sm" id="profMsBtn">মার্কশিট প্রিন্ট</button>` : ""}
      </div>
    `, () => {
      const idBtn = document.getElementById("profIdBtn");
      if (idBtn) idBtn.onclick = () => printStudentIdCard(rec, undefined, resolveClassDisplayName(rec?.classId, rec?.className, state.classNameById));
      const msBtn = document.getElementById("profMsBtn");
      if (msBtn) msBtn.onclick = () => printMarksheetHtml(rec, undefined, resolveClassDisplayName(rec?.classId, rec?.className, state.classNameById));
    });
  }

  function openRecordModal(editingRec) {
    const isEdit = Boolean(editingRec);
    const formFieldsHtml = modDef.fields
      .map((f) => {
        const val = editingRec ? editingRec[f.name] ?? "" : "";
        const req = f.required ? "required" : "";
        if (f.type === "textarea") {
          return `<div class="form-group"><label>${esc(f.label)}</label><textarea name="${f.name}" rows="2" ${req}>${esc(val)}</textarea></div>`;
        }
        if (f.type === "select") {
          const opts = (f.options || []).map((o) => {
            const p = parseOption(o);
            return `<option value="${esc(p.value)}" ${String(val) === p.value ? "selected" : ""}>${esc(p.label)}</option>`;
          }).join("");
          return `<div class="form-group"><label>${esc(f.label)}</label><select name="${f.name}" ${req}>${opts}</select></div>`;
        }
        if (f.type === "csv_array") {
          const strVal = Array.isArray(val) ? val.join(", ") : val;
          return `<div class="form-group"><label>${esc(f.label)}</label><input name="${f.name}" type="text" value="${esc(strVal)}" placeholder="উদা: classA, classB" ${req} /></div>`;
        }
        if (f.type === "file_image" || f.type === "file_doc") {
          return `<div class="form-group"><label>${esc(f.label)}</label><input name="${f.name}" type="text" value="${esc(val)}" placeholder="URL অথবা নিচে ফাইল নির্বাচন করুন" /><input data-upload-for="${f.name}" type="file" accept="${f.type === "file_image" ? "image/*" : "image/*,application/pdf"}" style="margin-top:4px;" /></div>`;
        }
        if (f.name === "classId" && modKey !== "classes" && Array.isArray(state.classesList) && state.classesList.length > 0) {
          const activeClasses = state.classesList.filter((c) => !c.isDeleted && c.status !== "archived");
          const pool = activeClasses.length ? activeClasses : state.classesList;
          const cOpts = [
            `<option value="">— শ্রেণি নির্বাচন করুন —</option>`,
            ...pool.map((c) => {
              const label = `${resolveClassDisplayName(c.id, c.name)}${c.section ? " (" + c.section + ")" : ""}`;
              return `<option value="${esc(c.id)}" ${String(val) === String(c.id) ? "selected" : ""}>${esc(label)}</option>`;
            }),
          ].join("");
          return `<div class="form-group"><label>শ্রেণি</label><select name="${f.name}" ${req}>${cOpts}</select></div>`;
        }
        if (modKey === "classes" && f.name === "classTeacherId" && Array.isArray(state.teachersList) && state.teachersList.length > 0) {
          const tOpts = [
            `<option value="">— শ্রেণি শিক্ষক নির্বাচন করুন —</option>`,
            ...state.teachersList.map((t) => {
              const tVal = t.userUid || t.id;
              const selected = (String(val) === String(t.id) || (t.userUid && String(val) === String(t.userUid))) ? "selected" : "";
              return `<option value="${esc(tVal)}" ${selected}>${esc(t.name || t.id)} (${esc(t.designation || "শিক্ষক")})</option>`;
            }),
          ].join("");
          return `<div class="form-group"><label>${esc(f.label)} (ড্রপডাউন)</label><select name="${f.name}" ${req}>${tOpts}</select></div>`;
        }
        return `<div class="form-group"><label>${esc(f.label)}</label><input name="${f.name}" type="${f.type}" value="${esc(val)}" ${req} /></div>`;
      })
      .join("");

    showModal(isEdit ? `এডিট: ${modDef.title}` : `নতুন যোগ করুন: ${modDef.title}`, `
      <form id="admDynamicForm" class="modal-form-grid">
        ${formFieldsHtml}
        <div class="modal-form-actions">
          <button type="button" class="btn btn-outline btn-sm" id="admCancelBtn">বাতিল</button>
          <button type="submit" class="btn btn-primary btn-sm" id="admSaveBtn" style="width:auto;">সংরক্ষণ করুন</button>
        </div>
      </form>
    `, () => {
      document.getElementById("admCancelBtn").onclick = closeModal;
      document.getElementById("admDynamicForm").onsubmit = async (e) => {
        e.preventDefault();
        const form = e.target;
        const saveBtn = document.getElementById("admSaveBtn");
        saveBtn.disabled = true;
        saveBtn.textContent = "সংরক্ষণ হচ্ছে...";
        try {
          const payload = {};
          for (const f of modDef.fields) {
            const raw = form.elements[f.name]?.value ?? "";
            if (f.type === "number") payload[f.name] = raw === "" ? 0 : Number(raw);
            else if (f.type === "csv_array") payload[f.name] = String(raw).split(",").map((x) => x.trim()).filter(Boolean);
            else payload[f.name] = raw;
          }

          // Upload attached files to Firebase Storage if selected
          for (const fileInput of form.querySelectorAll("input[type='file'][data-upload-for]")) {
            const file = fileInput.files?.[0];
            if (file) {
              const url = await uploadAdminAsset(file, session.institutionId, modDef.collection);
              payload[fileInput.dataset.uploadFor] = url;
            }
          }

          const savedId = await saveModuleRecord(modDef, payload, session, isEdit ? editingRec.id : null);
          if (modKey === "classes" && payload.classTeacherId && savedId) {
            await assignSingleClassTeacher(session, savedId, payload.classTeacherId).catch(() => {});
          }
          showToast(isEdit ? "তথ্য সফলভাবে আপডেট হয়েছে।" : "নতুন রেকর্ড সফলভাবে সংরক্ষিত হয়েছে।");
          closeModal();
          loadAndDraw();
        } catch (err) {
          showToast(err.message, "error");
        } finally {
          saveBtn.disabled = false;
          saveBtn.textContent = "সংরক্ষণ করুন";
        }
      };
    });
  }

  await loadAndDraw();
}

// ==================== USER & ROLE MANAGEMENT (CLOUD FUNCTIONS) ====================
export async function renderAdminUsersView(container, session) {
  container.innerHTML = `<div class="page-head"><div><h1>ব্যবহারকারী ও রোল ব্যবস্থাপনা</h1></div></div><div class="section-card"><div class="state-box">⏳ ব্যবহারকারী তালিকা লোড হচ্ছে...</div></div>`;
  try {
    const [users, classes, students, teachers] = await Promise.all([
      listModuleRecords("users", session.institutionId, { includeArchived: true }),
      listModuleRecords("classes", session.institutionId).catch(() => []),
      listModuleRecords("students", session.institutionId).catch(() => []),
      listModuleRecords("teachers", session.institutionId).catch(() => []),
    ]);
    const sortedTeachers = [...teachers].sort((a, b) => String(a.name || a.id).localeCompare(String(b.name || b.id), "bn"));
    const teacherByUid = new Map();
    sortedTeachers.forEach((t) => {
      if (t.userUid) teacherByUid.set(t.userUid, t);
    });
    const classNameById = new Map(classes.map((c) => [c.id, `${resolveClassDisplayName(c.id, c.name)}${c.section ? " (" + c.section + ")" : ""}`]));
    const studentById = new Map(students.map((s) => [s.id, s]));
    const formatStudentShort = (sid) => {
      const s = studentById.get(sid);
      if (!s) return sid;
      const sName = s.name || s.fullNameBn || s.nameEn || s.fullNameEn || sid;
      const sRoll = s.rollNo ?? s.roll ?? "";
      return sRoll !== "" ? `${sName} (রোল: ${sRoll})` : sName;
    };
    const sortedStudents = [...students].sort((a, b) => {
      const ca = String(classNameById.get(a.classId) || a.classId || "");
      const cb = String(classNameById.get(b.classId) || b.classId || "");
      if (ca !== cb) return ca.localeCompare(cb, "bn");
      const ra = Number(a.rollNo ?? a.roll ?? 999999);
      const rb = Number(b.rollNo ?? b.roll ?? 999999);
      if (ra !== rb) return ra - rb;
      return String(a.name || a.fullNameBn || "").localeCompare(String(b.name || b.fullNameBn || ""), "bn");
    });
    const canAssignPrivilegedRoles = ["developer", "super_admin"].includes(session.role);
    const roleOptions = [...new Set([
      ...(canAssignPrivilegedRoles ? ["developer", "president", "secretary", "treasurer"] : []),
      "guardian", "teacher", "accountant", "mushref", "gatekeeper", "admin",
      ...users.map((u) => u.role).filter(Boolean),
    ])];
    container.innerHTML = `
      <div class="page-head">
        <div><h1>ব্যবহারকারী ও রোল ব্যবস্থাপনা (১০টি প্যানেল)</h1><p>Admin ছাড়া কেউ নিজের Permission বা Role পরিবর্তন করতে পারবে না।</p></div>
        <button type="button" class="btn btn-primary btn-sm" id="usrCreateBtn">+ নতুন User তৈরি (Invite)</button>
      </div>
      <div class="section-card">
        <div class="table-wrap">
          <table>
            <thead><tr><th>নাম</th><th>Email</th><th>Role</th><th>শিক্ষক প্রোফাইল (লিংক)</th><th>Assigned Class</th><th>যুক্ত সন্তান (ID)</th><th>Status</th><th>অ্যাকশন</th></tr></thead>
            <tbody>
              ${users.map((u) => {
                const uid = esc(u.uid || u.id || "");
                const linkedIds = Array.isArray(u.linkedStudentIds) ? u.linkedStudentIds.filter(Boolean) : [];
                const linked = linkedIds.join(", ");
                const linkedDisplay = linkedIds.length
                  ? linkedIds.map((sid) => formatStudentShort(sid)).join(", ")
                  : "—";
                const assignedIds = Array.isArray(u.assignedClassIds) ? u.assignedClassIds.filter(Boolean) : [];
                const curRole = u.role || "guardian";
                const linkedTeacher = teacherByUid.get(u.uid || u.id || "");
                const teacherOpts = [
                  `<option value="">— শিক্ষক লিংক নেই —</option>`,
                  ...sortedTeachers.map((t) => {
                    const otherLinked = t.userUid && t.userUid !== (u.uid || u.id || "");
                    const label = `${t.name || t.id}${t.designation ? " (" + t.designation + ")" : ""}${otherLinked ? " [অন্য আইডিতে লিংক]" : ""}`;
                    return `<option value="${esc(t.id)}" ${linkedTeacher?.id === t.id ? "selected" : ""}>${esc(label)}</option>`;
                  }),
                ].join("");
                return `
                <tr>
                  <td>${esc(u.displayName || "")}</td>
                  <td>${esc(u.email || "")}</td>
                  <td>
                    <select class="inline-role-sel" data-role-select="${uid}" style="padding:4px 6px;border-radius:8px;border:1px solid var(--border);font-size:0.8rem;">
                      ${roleOptions.map((r) => `<option value="${r}" ${curRole === r ? "selected" : ""}>${r}</option>`).join("")}
                    </select>
                  </td>
                  <td>
                    <select class="inline-teacher-sel" data-inline-teacher-select="${uid}" data-user-name="${esc(u.displayName || u.email || uid)}" style="padding:4px 6px;border-radius:8px;border:1px solid var(--border);font-size:0.8rem;max-width:190px;">
                      ${teacherOpts}
                    </select>
                  </td>
                  <td>
                    <select class="inline-class-sel" data-inline-class-select="${uid}" data-user-name="${esc(u.displayName || u.email || uid)}" style="padding:4px 6px;border-radius:8px;border:1px solid var(--border);font-size:0.8rem;max-width:170px;">
                      <option value="">— অনির্ধারিত —</option>
                      ${classes.map((c) => {
                        const cLab = `${resolveClassDisplayName(c.id, c.name)}${c.section ? " (" + c.section + ")" : ""}`;
                        return `<option value="${esc(c.id)}" ${assignedIds[0] === c.id ? "selected" : ""}>${esc(cLab)}</option>`;
                      }).join("")}
                    </select>
                  </td>
                  <td>
                    <small style="color:${linkedIds.length ? "var(--text)" : "var(--text-muted)"};font-weight:${linkedIds.length ? "500" : "400"};">${esc(linkedDisplay)}</small>
                    ${linkedIds.length ? `<div style="font-size:11px;color:var(--text-muted);margin-top:2px;">মোট: ${toBnNumber(linkedIds.length)} জন</div>` : ""}
                  </td>
                  <td><span class="status-tag ${u.status === "pending" ? "warn" : u.status === "suspended" || u.status === "disabled" ? "danger" : ""}">${esc(u.status)}</span></td>
                  <td class="action-cell">
                    ${u.status === "pending" ? `<button type="button" class="btn btn-primary btn-sm" style="width:auto;" data-approve="${uid}" data-role="${esc(curRole)}">অনুমোদন দিন</button>` : ""}
                    <button type="button" class="btn btn-outline btn-sm" data-save-role="${uid}">Role সেভ</button>
                    <button type="button" class="btn btn-outline btn-sm" data-assign-class="${uid}" data-current-class="${esc(assignedIds[0] || "")}" data-user-name="${esc(u.displayName || u.email || uid)}">শ্রেণি ID</button>
                    <button type="button" class="btn btn-outline btn-sm" data-link-students="${uid}" data-current-linked="${esc(linked)}" data-user-name="${esc(u.displayName || u.email || uid)}">সন্তান লিংক</button>
                    <button type="button" class="btn btn-outline btn-sm" data-status="${uid}" data-next="active">Active</button>
                    <button type="button" class="btn btn-outline btn-sm" data-status="${uid}" data-next="suspended">Suspend</button>
                    <button type="button" class="btn btn-outline btn-sm" style="color:var(--danger)" data-status="${uid}" data-next="disabled">Disable</button>
                    <button type="button" class="btn btn-outline btn-sm" data-reset="${esc(u.email)}">Reset</button>
                  </td>
                </tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById("usrCreateBtn").onclick = () => {
      showModal("নতুন ব্যবহারকারী তৈরি (Cloud Function)", `
        <form id="usrNewForm">
          <div class="form-group"><label>পূর্ণ নাম</label><input name="displayName" required /></div>
          <div class="form-group"><label>Email</label><input name="email" type="email" required /></div>
          <div class="form-group"><label>মোবাইল</label><input name="phone" type="tel" /></div>
          <div class="form-group"><label>Role / Panel</label>
            <select name="role">
              <option value="teacher">Teacher</option>
              <option value="accountant">Accountant</option>
              <option value="guardian">Guardian</option>
              <option value="mushref">Mushrif</option>
              <option value="gatekeeper">Gatekeeper</option>
              <option value="admin">Admin</option>
              ${canAssignPrivilegedRoles ? '<option value="president">President (সভাপতি)</option><option value="secretary">Secretary (সাধারণ সম্পাদক)</option><option value="treasurer">Treasurer (কোষাধ্যক্ষ)</option><option value="developer">Developer (সর্বোচ্চ)</option>' : ""}
            </select>
          </div>
          <button type="submit" class="btn btn-primary btn-sm" style="width:auto;">তৈরি ও রিসেট লিংক পাঠান</button>
        </form>
      `, () => {
        document.getElementById("usrNewForm").onsubmit = async (e) => {
          e.preventDefault();
          const f = e.target;
          try {
            const res = await adminCreateUser({
              displayName: f.displayName.value.trim(),
              email: f.email.value.trim(),
              phone: f.phone.value.trim(),
              role: f.role.value,
              institutionId: session.institutionId,
            });
            showToast(`ব্যবহারকারী তৈরি সম্পন্ন! UID: ${res.uid}`);
            closeModal();
            renderAdminUsersView(container, session);
          } catch (err) {
            showToast(err.message, "error");
          }
        };
      });
    };

    container.querySelectorAll("[data-approve]").forEach((b) => {
      b.onclick = async () => {
        const uid = b.dataset.approve;
        const sel = container.querySelector(`[data-role-select="${uid}"]`);
        const chosenRole = sel ? sel.value : (b.dataset.role || "guardian");
        try {
          await adminApprovePendingUser({
            targetUid: uid,
            institutionId: session.institutionId,
            role: chosenRole,
          });
          showToast(`অ্যাকাউন্ট অনুমোদন সম্পন্ন (${chosenRole})।`);
          renderAdminUsersView(container, session);
        } catch (err) {
          showToast(err.message, "error");
        }
      };
    });

    container.querySelectorAll("[data-save-role]").forEach((b) => {
      b.onclick = async () => {
        const uid = b.dataset.saveRole;
        const sel = container.querySelector(`[data-role-select="${uid}"]`);
        const chosenRole = sel ? sel.value : "guardian";
        try {
          await adminUpdateUserRoleAndStatus({
            targetUid: uid,
            institutionId: session.institutionId,
            role: chosenRole,
          });
          showToast(`Role '${chosenRole}' সেভ হয়েছে।`);
          renderAdminUsersView(container, session);
        } catch (err) {
          showToast(err.message, "error");
        }
      };
    });

    async function applyClassAssignment(uid, userName, chosenClassId) {
      if (!chosenClassId) {
        await adminUpdateUserRoleAndStatus({
          targetUid: uid,
          institutionId: session.institutionId,
          assignedClassIds: [],
        });
        showToast(`"${userName}"-এর শ্রেণির দায়িত্ব সরানো হয়েছে।`);
      } else {
        const prevUsers = users.filter((u) => (u.uid || u.id) !== uid && Array.isArray(u.assignedClassIds) && u.assignedClassIds.includes(chosenClassId));
        for (const pu of prevUsers) {
          const pUid = pu.uid || pu.id;
          await adminUpdateUserRoleAndStatus({
            targetUid: pUid,
            institutionId: session.institutionId,
            assignedClassIds: pu.assignedClassIds.filter((x) => x !== chosenClassId),
          });
        }
        await adminUpdateUserRoleAndStatus({
          targetUid: uid,
          institutionId: session.institutionId,
          assignedClassIds: [chosenClassId],
        });
        await assignSingleClassTeacher(session, chosenClassId, uid).catch(() => {});
        const cLabel = classNameById.get(chosenClassId) || chosenClassId;
        showToast(`"${userName}"-কে "${cLabel}" শ্রেণির দায়িত্ব দেওয়া হয়েছে!`);
      }
      renderAdminUsersView(container, session);
    }

    container.querySelectorAll("[data-inline-teacher-select]").forEach((sel) => {
      sel.onchange = async () => {
        const uid = sel.dataset.inlineTeacherSelect;
        const userName = sel.dataset.userName || uid;
        const chosenTeacherId = sel.value;
        try {
          const res = await linkUserToTeacherProfile(session, uid, chosenTeacherId);
          if (!chosenTeacherId) {
            showToast(`"${userName}"-এর শিক্ষক প্রোফাইল লিংক সরানো হয়েছে।`);
          } else {
            const payload = {
              targetUid: uid,
              institutionId: session.institutionId,
              role: "teacher",
              status: "active",
            };
            if (Array.isArray(res.assignedClassIds) && res.assignedClassIds.length > 0) {
              payload.assignedClassIds = [res.assignedClassIds[0]];
            }
            await adminUpdateUserRoleAndStatus(payload);
            const clsInfo = res.assignedClassIds?.[0]
              ? ` এবং "${classNameById.get(res.assignedClassIds[0]) || res.assignedClassIds[0]}" শ্রেণি যুক্ত হয়েছে`
              : "";
            showToast(`"${userName}"-কে শিক্ষক "${res.teacherName}"-এর সাথে লিংক করা হয়েছে${clsInfo}!`);
          }
          renderAdminUsersView(container, session);
        } catch (err) {
          showToast(err.message || "শিক্ষক প্রোফাইল লিংক ব্যর্থ হয়েছে।", "error");
        }
      };
    });

    container.querySelectorAll("[data-inline-class-select]").forEach((sel) => {
      sel.onchange = async () => {
        try {
          await applyClassAssignment(sel.dataset.inlineClassSelect, sel.dataset.userName || sel.dataset.inlineClassSelect, sel.value);
        } catch (err) {
          showToast(err.message || "দায়িত্ব পরিবর্তন ব্যর্থ হয়েছে।", "error");
        }
      };
    });

    container.querySelectorAll("[data-assign-class]").forEach((b) => {
      b.onclick = () => {
        const uid = b.dataset.assignClass;
        const userName = b.dataset.userName || uid;
        const currentClass = b.dataset.currentClass || "";
        const optionsHtml = [
          `<option value="">— কোনো শ্রেণি নয় (দায়িত্ব সরান) —</option>`,
          ...classes.map((c) => {
            const label = `${c.name || c.id}${c.section ? " (" + c.section + ")" : ""} — ${c.department || ""}`;
            return `<option value="${esc(c.id)}" ${currentClass === c.id ? "selected" : ""}>${esc(label)}</option>`;
          }),
        ].join("");
        showModal(`শ্রেণি শিক্ষক দায়িত্ব পরিবর্তন: ${userName}`, `
          <form id="assignClassForm" class="modal-form-grid">
            <div class="form-group" style="grid-column:1/-1;">
              <label>নির্ধারিত শ্রেণি (একজন শিক্ষকের জন্য ১টি শ্রেণি)</label>
              <select name="classId">${optionsHtml}</select>
              <small style="color:var(--text-muted);display:block;margin-top:6px;">
                এই শ্রেণি অন্য কোনো শিক্ষকের কাছে থাকলে সেখান থেকে স্বয়ংক্রিয়ভাবে সরে গিয়ে নতুন শিক্ষকের নামে সেট হবে।
              </small>
            </div>
            <div class="modal-form-actions">
              <button type="button" class="btn btn-outline btn-sm" id="assignClassCancel">বাতিল</button>
              <button type="submit" class="btn btn-primary btn-sm" style="width:auto;">সংরক্ষণ করুন</button>
            </div>
          </form>
        `, () => {
          document.getElementById("assignClassCancel").onclick = closeModal;
          document.getElementById("assignClassForm").onsubmit = async (e) => {
            e.preventDefault();
            try {
              await applyClassAssignment(uid, userName, e.target.classId.value);
              closeModal();
            } catch (err) {
              showToast(err.message || "দায়িত্ব পরিবর্তন ব্যর্থ হয়েছে।", "error");
            }
          };
        });
      };
    });

    container.querySelectorAll("[data-link-students]").forEach((b) => {
      b.onclick = () => {
        const uid = b.dataset.linkStudents;
        const userName = b.dataset.userName || uid;
        const initialIds = (b.dataset.currentLinked || "")
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean);
        const selectedIds = new Set(initialIds);
        const knownIds = new Set(sortedStudents.map((s) => s.id));
        const unknownLegacyIds = initialIds.filter((id) => !knownIds.has(id));

        const classFilterOptions = [
          `<option value="">সব শ্রেণি (${toBnNumber(sortedStudents.length)})</option>`,
          ...classes.map((c) => {
            const label = `${c.name || c.id}${c.section ? " (" + c.section + ")" : ""}`;
            return `<option value="${esc(c.id)}">${esc(label)}</option>`;
          }),
        ].join("");

        showModal(`সন্তান / শিক্ষার্থী লিংক: ${userName}`, `
          <form id="linkStudentsForm" style="display:flex;flex-direction:column;gap:10px;">
            <div style="display:grid;grid-template-columns:1fr 180px;gap:8px;align-items:center;">
              <input type="search" id="linkStudentSearch" placeholder="নাম, রোল, শিক্ষার্থী ID, পিতার নাম বা মোবাইল খুঁজুন..." style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-size:0.86rem;width:100%;" />
              <select id="linkStudentClassFilter" style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-size:0.86rem;width:100%;">
                ${classFilterOptions}
              </select>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.82rem;color:var(--text-muted);flex-wrap:wrap;gap:6px;">
              <span id="linkStudentCount">নির্বাচিত: <strong>${toBnNumber(selectedIds.size)}</strong> জন</span>
              <span>চেকবক্সে টিক দিয়ে এক বা একাধিক সন্তান যুক্ত করুন (Spark-ready)</span>
            </div>
            <div id="linkStudentList" style="max-height:320px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:6px;display:flex;flex-direction:column;gap:4px;background:var(--bg-soft, #f8faf9);"></div>
            ${unknownLegacyIds.length ? `
              <div style="font-size:0.78rem;background:#fef7e0;color:#8a5300;padding:8px 10px;border-radius:8px;border:1px solid #f2dfb3;">
                পূর্বের অজানা/আর্কাইভড ID পাওয়া গেছে (${toBnNumber(unknownLegacyIds.length)}টি): <code>${esc(unknownLegacyIds.join(", "))}</code> — সংরক্ষণের সময় এগুলো অপরিবর্তিত থাকবে।
              </div>
            ` : ""}
            <div class="modal-form-actions" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px;">
              <button type="button" class="btn btn-outline btn-sm" id="linkStudentsClear" style="width:auto;">সব আনচেক</button>
              <div style="display:flex;gap:8px;">
                <button type="button" class="btn btn-outline btn-sm" id="linkStudentsCancel" style="width:auto;">বাতিল</button>
                <button type="submit" class="btn btn-primary btn-sm" id="linkStudentsSaveBtn" style="width:auto;">সংরক্ষণ করুন</button>
              </div>
            </div>
          </form>
        `, () => {
          const searchEl = document.getElementById("linkStudentSearch");
          const classEl = document.getElementById("linkStudentClassFilter");
          const listEl = document.getElementById("linkStudentList");
          const countEl = document.getElementById("linkStudentCount");
          const clearBtn = document.getElementById("linkStudentsClear");
          const cancelBtn = document.getElementById("linkStudentsCancel");
          const saveBtn = document.getElementById("linkStudentsSaveBtn");
          const formEl = document.getElementById("linkStudentsForm");

          const updateCount = () => {
            if (countEl) {
              countEl.innerHTML = `নির্বাচিত: <strong>${toBnNumber(selectedIds.size)}</strong> জন`;
            }
          };

          const renderList = () => {
            const term = String(searchEl?.value || "").trim().toLowerCase();
            const chosenClass = String(classEl?.value || "").trim();
            const filtered = sortedStudents.filter((s) => {
              if (chosenClass && String(s.classId || "") !== chosenClass) return false;
              if (!term) return true;
              const classLabel = classNameById.get(s.classId) || s.className || s.classId || "";
              const haystack = [
                s.id,
                s.studentCode,
                s.studentId,
                s.admissionNo,
                s.name,
                s.fullNameBn,
                s.nameEn,
                s.fullNameEn,
                s.fatherName,
                s.guardianPhone,
                s.rollNo,
                s.roll,
                s.department,
                classLabel,
              ].map((x) => String(x ?? "").toLowerCase()).join(" ");
              return haystack.includes(term);
            });

            if (!sortedStudents.length) {
              listEl.innerHTML = `<div class="state-box" style="padding:18px;text-align:center;">কোনো শিক্ষার্থী পাওয়া যায়নি। প্রথমে <strong>শিক্ষার্থী ব্যবস্থাপনা</strong> থেকে শিক্ষার্থী যোগ করুন।</div>`;
              return;
            }
            if (!filtered.length) {
              listEl.innerHTML = `<div class="state-box" style="padding:18px;text-align:center;">সার্চ/ফিল্টারের সাথে কোনো শিক্ষার্থী মেলেনি।</div>`;
              return;
            }

            listEl.innerHTML = filtered.map((s) => {
              const sName = s.name || s.fullNameBn || s.nameEn || s.fullNameEn || s.id;
              const sRoll = s.rollNo ?? s.roll ?? "";
              const sCode = s.studentCode || s.studentId || s.admissionNo || "";
              const cLabel = classNameById.get(s.classId) || s.className || s.classId || "শ্রেণি অনির্ধারিত";
              const checked = selectedIds.has(s.id);
              const metaParts = [
                cLabel,
                sRoll !== "" ? `রোল: ${sRoll}` : "",
                sCode ? `ID: ${sCode}` : "",
                s.fatherName ? `পিতা: ${s.fatherName}` : "",
                s.guardianPhone ? `মোবাইল: ${s.guardianPhone}` : "",
              ].filter(Boolean).join(" • ");
              return `
                <label style="display:flex;align-items:flex-start;gap:10px;padding:8px 10px;border-radius:8px;border:1px solid ${checked ? "var(--primary, #0b6e4f)" : "var(--border, #dce3df)"};background:${checked ? "#edf7f2" : "#fff"};cursor:pointer;transition:background .15s;">
                  <input type="checkbox" data-student-chk="${esc(s.id)}" ${checked ? "checked" : ""} style="margin-top:3px;width:16px;height:16px;accent-color:var(--primary, #0b6e4f);" />
                  <div style="min-width:0;flex:1;">
                    <div style="font-weight:600;font-size:0.9rem;color:var(--text, #163026);">${esc(sName)}</div>
                    <div style="font-size:0.78rem;color:var(--text-muted, #556f63);margin-top:2px;word-break:break-word;">${esc(metaParts)}</div>
                  </div>
                </label>
              `;
            }).join("");

            listEl.querySelectorAll("input[data-student-chk]").forEach((chk) => {
              chk.addEventListener("change", () => {
                const sid = chk.dataset.studentChk;
                if (chk.checked) selectedIds.add(sid);
                else selectedIds.delete(sid);
                const label = chk.closest("label");
                if (label) {
                  label.style.borderColor = chk.checked ? "var(--primary, #0b6e4f)" : "var(--border, #dce3df)";
                  label.style.background = chk.checked ? "#edf7f2" : "#fff";
                }
                updateCount();
              });
            });
          };

          renderList();
          updateCount();

          searchEl?.addEventListener("input", renderList);
          classEl?.addEventListener("change", renderList);
          cancelBtn.onclick = closeModal;
          clearBtn.onclick = () => {
            selectedIds.clear();
            renderList();
            updateCount();
          };
          formEl.onsubmit = async (e) => {
            e.preventDefault();
            saveBtn.disabled = true;
            saveBtn.textContent = "সংরক্ষণ হচ্ছে...";
            try {
              const ids = [...selectedIds];
              await adminUpdateUserRoleAndStatus({
                targetUid: uid,
                institutionId: session.institutionId,
                linkedStudentIds: ids,
              });
              showToast(`"${userName}"-এর সাথে ${toBnNumber(ids.length)} জন শিক্ষার্থী লিংক করা হয়েছে!`);
              closeModal();
              renderAdminUsersView(container, session);
            } catch (err) {
              showToast(err.message || "সন্তান লিংক আপডেট করা যায়নি।", "error");
              saveBtn.disabled = false;
              saveBtn.textContent = "সংরক্ষণ করুন";
            }
          };
        });
      };
    });

    container.querySelectorAll("[data-status]").forEach((b) => {
      b.onclick = async () => {
        try {
          await adminUpdateUserRoleAndStatus({
            targetUid: b.dataset.status,
            institutionId: session.institutionId,
            status: b.dataset.next,
          });
          showToast(`স্ট্যাটাস '${b.dataset.next}' আপডেট হয়েছে।`);
          renderAdminUsersView(container, session);
        } catch (err) {
          showToast(err.message, "error");
        }
      };
    });

    container.querySelectorAll("[data-reset]").forEach((b) => {
      b.onclick = async () => {
        try {
          await requestPasswordReset(b.dataset.reset);
          showToast(`পাসওয়ার্ড রিসেট ইমেইল পাঠানো হয়েছে: ${b.dataset.reset}`);
        } catch (err) {
          showToast(err.message, "error");
        }
      };
    });
  } catch (err) {
    container.innerHTML = `<div class="section-card"><div class="state-box error">লোড ব্যর্থ: ${esc(err.message)}</div></div>`;
  }
}

// ==================== REPORTS & ANALYTICS HUB (12 REPORTS) ====================
export async function renderAdminReportsView(container, session) {
  container.innerHTML = `
    <div class="page-head">
      <div><h1>Reports & Analytics Hub</h1><p>১২টি মূল রিপোর্ট — বাস্তব Firestore ডেটা থেকে Excel/CSV ও PDF/Print</p></div>
    </div>
    <div class="kpi-grid">
      ${ADMIN_REPORT_TYPES.map((rep) => `
        <div class="kpi-card">
          <div class="kpi-label">${esc(rep.label)}</div>
          <div class="kpi-sub" style="margin:6px 0 10px;">Collection: <code>${esc(rep.collection)}</code></div>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn btn-outline btn-sm" data-rep-csv="${esc(rep.collection)}" data-rep-name="${esc(rep.id)}">Excel/CSV</button>
            <button type="button" class="btn btn-gold btn-sm" data-rep-pdf="${esc(rep.collection)}" data-rep-name="${esc(rep.label)}">PDF/Print</button>
          </div>
        </div>
      `).join("")}
    </div>
  `;

  container.querySelectorAll("[data-rep-csv]").forEach((b) => {
    b.onclick = async () => {
      try {
        const rows = await listModuleRecords(b.dataset.repCsv, session.institutionId);
        if (!rows.length) return showToast("কোনো ডেটা পাওয়া যায়নি।", "error");
        exportRowsToCsv(b.dataset.repName, rows);
        showToast("CSV রিপোর্ট ডাউনলোড হয়েছে।");
      } catch (err) {
        showToast(err.message, "error");
      }
    };
  });

  container.querySelectorAll("[data-rep-pdf]").forEach((b) => {
    b.onclick = async () => {
      try {
        const rows = await listModuleRecords(b.dataset.repPdf, session.institutionId);
        if (!rows.length) return showToast("কোনো ডেটা পাওয়া যায়নি।", "error");
        const headers = Object.keys(rows[0]).filter((k) => !["createdAt", "updatedAt", "institutionId"].includes(k)).slice(0, 7);
        printReportHtml(b.dataset.repName, headers, rows);
      } catch (err) {
        showToast(err.message, "error");
      }
    };
  });
}

// ==================== SYSTEM SETTINGS ====================
export async function renderAdminSettingsView(container, session) {
  container.innerHTML = `<div class="page-head"><div><h1>System Settings</h1></div></div><div class="section-card"><div class="state-box">⏳ সেটিংস লোড হচ্ছে...</div></div>`;
  try {
    const s = await loadInstitutionSettings(session.institutionId);
    container.innerHTML = `
      <div class="page-head"><div><h1>System Settings</h1><p>প্রতিষ্ঠানের নাম, লোগো, শিক্ষাবর্ষ ও থিম নিয়ন্ত্রণ</p></div></div>
      <div class="section-card">
        <form id="sysSettingsForm" class="modal-form-grid">
          <div class="form-group"><label>প্রতিষ্ঠানের নাম</label><input name="name" value="${esc(s.name || "")}" required /></div>
          <div class="form-group"><label>ঠিকানা</label><input name="address" value="${esc(s.address || "")}" /></div>
          <div class="form-group"><label>যোগাযোগ ফোন</label><input name="phone" value="${esc(s.phone || "")}" /></div>
          <div class="form-group"><label>Email</label><input name="email" type="email" value="${esc(s.email || "")}" /></div>
          <div class="form-group"><label>লোগো URL / ফাইল</label><input name="logoUrl" value="${esc(s.logoUrl || "")}" /><input id="logoFileInput" type="file" accept="image/*" style="margin-top:4px;" /></div>
          <div class="form-group"><label>সক্রিয় শিক্ষাবর্ষ</label><input name="academicYear" value="${esc(s.academicYear || "2027")}" /></div>
          <div class="form-group"><label>Attendance নীতি</label><input name="attendanceNote" value="${esc(s.attendanceNote || "")}" placeholder="উদা: সকাল ৮:৩০ পর্যন্ত উপস্থিত" /></div>
          <div class="form-group"><label>Result নীতি (Pass Marks)</label><input name="defaultPassMarks" type="number" value="${esc(s.defaultPassMarks ?? 40)}" /></div>
          <div class="form-group"><label>Primary Theme Color</label><input name="primaryColor" type="color" value="${esc(s.primaryColor || "#064e3b")}" /></div>
          <div class="form-group"><label>Gold Accent Color</label><input name="accentColor" type="color" value="${esc(s.accentColor || "#c99a2e")}" /></div>
          <div class="form-group">
            <label>⏰ লাইভ ঘড়ি ও তারিখ প্রদর্শন</label>
            <select name="topbarClockMode" id="topbarClockModeSel">
              <option value="all" ${(s.topbarClockMode || "all") === "all" ? "selected" : ""}>সকল প্যানেলে দেখান</option>
              <option value="off" ${s.topbarClockMode === "off" ? "selected" : ""}>বন্ধ রাখুন (কোথাও না)</option>
              <option value="admin_only" ${s.topbarClockMode === "admin_only" ? "selected" : ""}>শুধু অ্যাডমিন প্যানেলে</option>
              <option value="staff_only" ${s.topbarClockMode === "staff_only" ? "selected" : ""}>শুধু স্টাফ প্যানেলে (অভিভাবক বাদে)</option>
              <option value="custom" ${s.topbarClockMode === "custom" ? "selected" : ""}>নির্দিষ্ট প্যানেল বাছাই করুন</option>
            </select>
            <div id="clockPanelsWrap" style="margin-top:8px;display:${s.topbarClockMode === "custom" ? "flex" : "none"};flex-wrap:wrap;gap:8px;font-size:0.82rem;">
              ${[["admin","অ্যাডমিন"],["teacher","শিক্ষক"],["accountant","হিসাবরক্ষক"],["guardian","অভিভাবক"],["mushref","মুশরেফ"],["gatekeeper","গেটকিপার"]].map(([k,lbl]) => {
                const arr = Array.isArray(s.topbarClockPanels) ? s.topbarClockPanels : ["admin","teacher","guardian"];
                return `<label style="display:inline-flex;align-items:center;gap:4px;"><input type="checkbox" name="clockPanel" value="${k}" ${arr.includes(k) ? "checked" : ""} />${lbl}</label>`;
              }).join("")}
            </div>
          </div>
          <div class="modal-form-actions">
            <button type="submit" class="btn btn-primary btn-sm" style="width:auto;">সেটিংস সংরক্ষণ করুন</button>
          </div>
        </form>
      </div>
    `;
    const cmSel = document.getElementById("topbarClockModeSel");
    const cpWrap = document.getElementById("clockPanelsWrap");
    if (cmSel && cpWrap) {
      cmSel.onchange = () => { cpWrap.style.display = cmSel.value === "custom" ? "flex" : "none"; };
    }
    document.getElementById("sysSettingsForm").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        const payload = {
          name: f.name.value.trim(),
          address: f.address.value.trim(),
          phone: f.phone.value.trim(),
          email: f.email.value.trim(),
          logoUrl: f.logoUrl.value.trim(),
          academicYear: f.academicYear.value.trim(),
          attendanceNote: f.attendanceNote.value.trim(),
          defaultPassMarks: Number(f.defaultPassMarks.value || 40),
          primaryColor: f.primaryColor.value,
          accentColor: f.accentColor.value,
          topbarClockMode: f.topbarClockMode ? f.topbarClockMode.value : "all",
          topbarClockPanels: Array.from(f.querySelectorAll('input[name="clockPanel"]:checked')).map((el) => el.value),
        };
        const logoFile = document.getElementById("logoFileInput").files?.[0];
        if (logoFile) {
          payload.logoUrl = await uploadAdminAsset(logoFile, session.institutionId, "branding");
        }
        await saveInstitutionSettings(session.institutionId, payload, session);
        if (typeof window.applyInstitutionBranding === "function") {
          window.applyInstitutionBranding(payload);
        }
        if (typeof window.applyTopbarClockSettings === "function") {
          window.applyTopbarClockSettings(payload);
        }
        showToast("সিস্টেম সেটিংস সফলভাবে সংরক্ষিত হয়েছে।");
      } catch (err) {
        showToast(err.message, "error");
      }
    };
  } catch (err) {
    container.innerHTML = `<div class="section-card"><div class="state-box error">সেটিংস লোড ব্যর্থ: ${esc(err.message)}</div></div>`;
  }
}
