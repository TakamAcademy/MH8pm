/**
 * Admin CRUD, Conflict Check, Storage Upload, Export & Print Service (Phase 04)
 * - Strict multi-tenant `institutionId` isolation.
 * - Soft Delete (Archive) instead of hard delete.
 * - Duplicate prevention for Attendance & Conflict detection for Routines.
 * - Immutable Audit Logging on every critical action.
 */
import {
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  setDoc,
  updateDoc,
  query,
  where,
  serverTimestamp,
  limit,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import {
  ref,
  uploadBytes,
  getDownloadURL,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";
import { initFirebase } from "../firebase-init.js";
import { logAuditEvent } from "../audit-service.js";
import { clearDashboardCache } from "../dashboard-service.js";

export async function listModuleRecords(collectionName, institutionId, { includeArchived = false, maxRows = 500 } = {}) {
  const { db } = initFirebase();
  const q = query(collection(db, collectionName), where("institutionId", "==", institutionId), limit(maxRows));
  const snap = await getDocs(q);
  const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return includeArchived ? rows : rows.filter((r) => !r.isDeleted);
}

/**
 * Routine Conflict Detection: prevents same teacher OR same room overlap on same day/time.
 */
export async function checkRoutineConflict(data, institutionId, editingId = null) {
  const rows = await listModuleRecords("routines", institutionId);
  for (const r of rows) {
    if (editingId && r.id === editingId) continue;
    if (r.dayOfWeek !== data.dayOfWeek) continue;
    const overlaps =
      data.startTime < r.endTime &&
      data.endTime > r.startTime;
    if (!overlaps) continue;
    if (r.teacherId && r.teacherId === data.teacherId) {
      return `সংঘর্ষ সতর্কতা: শিক্ষক (${data.teacherId}) একই সময়ে (${r.startTime}-${r.endTime}) অন্য শ্রেণিতে (${r.classId}) নির্ধারিত আছেন।`;
    }
    if (r.roomNo && r.roomNo === data.roomNo) {
      return `সংঘর্ষ সতর্কতা: কক্ষ (${data.roomNo}) একই সময়ে (${r.startTime}-${r.endTime}) অন্য শ্রেণির (${r.classId}) জন্য বরাদ্দ আছে।`;
    }
  }
  return null;
}

export async function saveModuleRecord(modDef, data, session, editingId = null) {
  const { db } = initFirebase();
  const instId = session.institutionId;

  // Routine conflict check
  if (modDef.conflictCheck === "routine") {
    const conflictMsg = await checkRoutineConflict(data, instId, editingId);
    if (conflictMsg) {
      throw new Error(conflictMsg);
    }
  }

  // Deterministic ID duplicate prevention (Attendance, Enrollments)
  if (!editingId && typeof modDef.deterministicId === "function") {
    const detId = modDef.deterministicId(data).replace(/[^a-zA-Z0-9_-]/g, "_");
    const targetRef = doc(db, modDef.collection, detId);
    const existing = await getDoc(targetRef);
    if (existing.exists() && !existing.data().isDeleted) {
      throw new Error(`ডুপ্লিকেট এন্ট্রি প্রতিরোধ করা হয়েছে: এই তারিখ/ব্যক্তি/সেশনের রেকর্ড ইতিমধ্যে বিদ্যমান (${detId})।`);
    }
    await setDoc(targetRef, {
      ...data,
      institutionId: instId,
      isDeleted: false,
      status: data.status || "active",
      createdAt: serverTimestamp(),
      createdBy: session.uid,
      updatedAt: serverTimestamp(),
      updatedBy: session.uid,
    });
    await logAuditEvent({
      institutionId: instId,
      actorUid: session.uid,
      actorRole: session.role,
      action: "CREATE",
      entityCollection: modDef.collection,
      entityId: detId,
      summary: `Created ${modDef.collection} record (${detId})`,
      after: data,
    });
    clearDashboardCache();
    return detId;
  }

  if (editingId) {
    const targetRef = doc(db, modDef.collection, editingId);
    await updateDoc(targetRef, {
      ...data,
      updatedAt: serverTimestamp(),
      updatedBy: session.uid,
    });
    await logAuditEvent({
      institutionId: instId,
      actorUid: session.uid,
      actorRole: session.role,
      action: "UPDATE",
      entityCollection: modDef.collection,
      entityId: editingId,
      summary: `Updated ${modDef.collection} record (${editingId})`,
      after: data,
    });
    clearDashboardCache();
    return editingId;
  }

  const created = await addDoc(collection(db, modDef.collection), {
    ...data,
    institutionId: instId,
    isDeleted: false,
    status: data.status || "active",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });

  await logAuditEvent({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "CREATE",
    entityCollection: modDef.collection,
    entityId: created.id,
    summary: `Created ${modDef.collection} record (${created.id})`,
    after: data,
  });
  clearDashboardCache();
  return created.id;
}

export async function archiveModuleRecord(collectionName, id, session) {
  const { db } = initFirebase();
  await updateDoc(doc(db, collectionName, id), {
    isDeleted: true,
    status: "archived",
    deletedAt: serverTimestamp(),
    deletedBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });
  await logAuditEvent({
    institutionId: session.institutionId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "ARCHIVE",
    entityCollection: collectionName,
    entityId: id,
    summary: `Soft-deleted/archived ${collectionName} record (${id})`,
  });
  clearDashboardCache();
}

export async function restoreModuleRecord(collectionName, id, session) {
  const { db } = initFirebase();
  await updateDoc(doc(db, collectionName, id), {
    isDeleted: false,
    status: "active",
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });
  await logAuditEvent({
    institutionId: session.institutionId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "RESTORE",
    entityCollection: collectionName,
    entityId: id,
    summary: `Restored ${collectionName} record (${id})`,
  });
  clearDashboardCache();
}

export async function uploadAdminAsset(file, institutionId, category = "documents") {
  const { storage } = initFirebase();
  const safeName = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
  const path = `institutions/${institutionId}/documents/${category}/${safeName}`;
  const storageRef = ref(storage, path);
  await uploadBytes(storageRef, file);
  return getDownloadURL(storageRef);
}

export async function saveInstitutionSettings(institutionId, settingsPayload, session) {
  const { db } = initFirebase();
  await setDoc(
    doc(db, "institutions", institutionId),
    {
      ...settingsPayload,
      institutionId,
      updatedAt: serverTimestamp(),
      updatedBy: session.uid,
    },
    { merge: true }
  );
  await logAuditEvent({
    institutionId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "UPDATE_SETTINGS",
    entityCollection: "institutions",
    entityId: institutionId,
    summary: "Updated institution system settings",
    after: settingsPayload,
  });
}

export async function loadInstitutionSettings(institutionId) {
  const { db } = initFirebase();
  const snap = await getDoc(doc(db, "institutions", institutionId));
  return snap.exists() ? snap.data() : {};
}

// ==================== CSV / EXCEL EXPORT (UTF-8 BOM) ====================
export function exportRowsToCsv(filename, rows, columns) {
  const cols = columns && columns.length ? columns : Object.keys(rows[0] || {});
  const escape = (v) => `"${String(v ?? "").replaceAll('"', '""')}"`;
  const lines = [cols.map(escape).join(",")];
  for (const r of rows) {
    lines.push(cols.map((c) => escape(Array.isArray(r[c]) ? r[c].join("; ") : r[c])).join(","));
  }
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ==================== PRINT / PDF HELPERS ====================
export function printReportHtml(title, headers, rows) {
  const w = window.open("", "_blank", "width=960,height=720");
  if (!w) return;
  const thead = headers.map((h) => `<th>${h}</th>`).join("");
  const tbody = rows
    .map((r) => `<tr>${headers.map((h) => `<td>${r[h] ?? ""}</td>`).join("")}</tr>`)
    .join("");
  w.document.write(`<!DOCTYPE html><html lang="bn"><head><meta charset="utf-8"><title>${title}</title>
    <style>
      body{font-family:"Noto Sans Bengali",system-ui,sans-serif;padding:24px;color:#111}
      h2{margin:0 0 6px;color:#064e3b;border-bottom:2px solid #c99a2e;padding-bottom:6px}
      table{width:100%;border-collapse:collapse;margin-top:14px;font-size:12px}
      th,td{border:1px solid #ccc;padding:7px 8px;text-align:left}
      th{background:#f2faf6;color:#064e3b}
      @media print{button{display:none}}
    </style></head><body>
    <button onclick="window.print()" style="margin-bottom:12px;padding:6px 12px;">প্রিন্ট / PDF সংরক্ষণ</button>
    <h2>${title}</h2><div>তারিখ: ${new Date().toLocaleDateString("bn-BD")}</div>
    <table><thead><tr>${thead}</tr></thead><tbody>${tbody}</tbody></table></body></html>`);
  w.document.close();
}

export function printStudentIdCard(student, instName = "মাদ্রাসা ম্যানেজমেন্ট ERP") {
  const w = window.open("", "_blank", "width=460,height=600");
  if (!w) return;
  w.document.write(`<!DOCTYPE html><html lang="bn"><head><meta charset="utf-8"><title>ID Card - ${student.name || ""}</title>
    <style>
      body{font-family:"Noto Sans Bengali",system-ui,sans-serif;display:flex;justify-content:center;padding:24px;background:#f4f7f5}
      .card{width:320px;background:#fff;border:2px solid #064e3b;border-radius:14px;overflow:hidden;box-shadow:0 4px 16px rgba(0,0,0,.1)}
      .hd{background:#064e3b;color:#fff;padding:12px;text-align:center;border-bottom:3px solid #c99a2e}
      .bd{padding:16px;text-align:center}
      .avatar{width:84px;height:84px;border-radius:50%;object-fit:cover;border:3px solid #c99a2e;background:#e6f5ee;margin:0 auto 10px;display:block}
      .row{font-size:13px;margin:4px 0}
      @media print{button{display:none}body{background:#fff}}
    </style></head><body><div>
    <button onclick="window.print()" style="margin-bottom:10px;padding:6px 12px;">ID কার্ড প্রিন্ট</button>
    <div class="card">
      <div class="hd"><strong>${instName}</strong><br><small>শিক্ষার্থী পরিচয়পত্র</small></div>
      <div class="bd">
        ${student.photoUrl ? `<img class="avatar" src="${student.photoUrl}" alt="Photo">` : `<div class="avatar" style="line-height:84px;font-size:32px;">👤</div>`}
        <div style="font-size:17px;font-weight:700;color:#064e3b;">${student.name || ""}</div>
        <div class="row">ID: <strong>${student.studentCode || student.id}</strong></div>
        <div class="row">শ্রেণি: ${student.classId || ""} | রোল: ${student.rollNo || ""}</div>
        <div class="row">পিতা: ${student.fatherName || ""}</div>
        <div class="row">অভিভাবক মোবাইল: ${student.guardianPhone || ""}</div>
      </div>
    </div></div></body></html>`);
  w.document.close();
}

export function printMarksheetHtml(result, instName = "মাদ্রাসা ম্যানেজমেন্ট ERP") {
  const w = window.open("", "_blank", "width=760,height=680");
  if (!w) return;
  w.document.write(`<!DOCTYPE html><html lang="bn"><head><meta charset="utf-8"><title>Marksheet</title>
    <style>
      body{font-family:"Noto Sans Bengali",system-ui,sans-serif;padding:24px}
      .box{border:2px solid #064e3b;padding:20px;border-radius:10px}
      h2{margin:0;color:#064e3b;text-align:center}
      .sub{text-align:center;border-bottom:2px solid #c99a2e;padding-bottom:10px;margin-bottom:16px}
      table{width:100%;border-collapse:collapse;margin-top:12px}
      th,td{border:1px solid #999;padding:8px;text-align:left}
      th{background:#f2faf6}
      @media print{button{display:none}}
    </style></head><body>
    <button onclick="window.print()" style="margin-bottom:10px;padding:6px 12px;">মার্কশিট প্রিন্ট / PDF</button>
    <div class="box">
      <h2>${instName}</h2><div class="sub">শিক্ষার্থীর একাডেমিক মার্কশিট</div>
      <p><strong>নাম:</strong> ${result.studentName || ""} &nbsp;|&nbsp; <strong>শ্রেণি:</strong> ${result.classId || ""} &nbsp;|&nbsp; <strong>পরীক্ষা:</strong> ${result.examId || ""}</p>
      <table>
        <thead><tr><th>মোট নম্বর</th><th>গড়</th><th>GPA</th><th>গ্রেড</th><th>মেধাক্রম</th><th>অবস্থা</th></tr></thead>
        <tbody><tr><td>${result.totalMarks ?? ""}</td><td>${result.average ?? ""}</td><td>${result.gpa ?? ""}</td><td>${result.grade ?? ""}</td><td>${result.meritRank ?? ""}</td><td>${result.passStatus ?? ""}</td></tr></tbody>
      </table>
    </div></body></html>`);
  w.document.close();
}
