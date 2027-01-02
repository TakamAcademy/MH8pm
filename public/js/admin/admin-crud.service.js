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
import { isDemoRecord, resolveClassDisplayName } from "../class-label.js";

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

export function printStudentIdCard(student, instName = "মাদ্রাসা ম্যানেজমেন্ট ERP", classLabel = "") {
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
        <div class="row">শ্রেণি: ${classLabel || resolveClassDisplayName(student.classId, student.className)} | রোল: ${student.rollNo || ""}</div>
        <div class="row">পিতা: ${student.fatherName || ""}</div>
        <div class="row">অভিভাবক মোবাইল: ${student.guardianPhone || ""}</div>
      </div>
    </div></div></body></html>`);
  w.document.close();
}

export function printMarksheetHtml(result, instName = "মাদ্রাসা ম্যানেজমেন্ট ERP", classLabel = "") {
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
      <p><strong>নাম:</strong> ${result.studentName || ""} &nbsp;|&nbsp; <strong>শ্রেণি:</strong> ${classLabel || resolveClassDisplayName(result.classId, result.className)} &nbsp;|&nbsp; <strong>পরীক্ষা:</strong> ${result.examId || ""}</p>
      <table>
        <thead><tr><th>মোট নম্বর</th><th>গড়</th><th>GPA</th><th>গ্রেড</th><th>মেধাক্রম</th><th>অবস্থা</th></tr></thead>
        <tbody><tr><td>${result.totalMarks ?? ""}</td><td>${result.average ?? ""}</td><td>${result.gpa ?? ""}</td><td>${result.grade ?? ""}</td><td>${result.meritRank ?? ""}</td><td>${result.passStatus ?? ""}</td></tr></tbody>
      </table>
    </div></body></html>`);
  w.document.close();
}


// পরীক্ষামূলক ডেটা: প্রতিটি সক্রিয় শ্রেণিতে সর্বোচ্চ ৫ জন Demo শিক্ষার্থী।
export async function createDemoStudentsForAllClasses(session) {
  if (!['developer','super_admin','admin'].includes(session.role)) throw new Error('এই কাজের অনুমতি নেই।');
  const { db } = initFirebase();
  const classes = await listModuleRecords('classes', session.institutionId);
  const names = ['ডেমো শিক্ষার্থী ০১','ডেমো শিক্ষার্থী ০২','ডেমো শিক্ষার্থী ০৩','ডেমো শিক্ষার্থী ০৪','ডেমো শিক্ষার্থী ০৫'];
  let created = 0;
  for (const cl of classes) {
    for (let i=0; i<5; i++) {
      const id = `demo_${String(session.institutionId).replace(/[^a-zA-Z0-9_-]/g,'_')}_${String(cl.id).replace(/[^a-zA-Z0-9_-]/g,'_')}_${i+1}`;
      const ref = doc(db, 'students', id);
      const old = await getDoc(ref);
      if (old.exists() && old.data().institutionId === session.institutionId) continue;
      await setDoc(ref, { institutionId: session.institutionId, studentCode: `DEMO-${String(cl.id).slice(0,10)}-${String(i+1).padStart(2,'0')}`, name: names[i], fatherName: 'ডেমো অভিভাবক', motherName: 'ডেমো অভিভাবক', guardianPhone: '00000000000', department: cl.department || 'কিতাব', classId: cl.id, section: cl.section || '', rollNo: 900+i+1, isDemo: true, isResidential: false, admissionDate: new Date().toISOString().slice(0,10), status: 'active', isDeleted: false, createdBy: session.uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      created++;
    }
  }
  await logAuditEvent({ institutionId: session.institutionId, actorUid: session.uid, actorRole: session.role, action: 'CREATE_DEMO_STUDENTS', entityCollection: 'students', entityId: 'demo_seed', summary: `Created ${created} demo students across ${classes.length} classes` });
  clearDashboardCache();
  return { created, classes: classes.length };
}

// কিতাব/মক্তব বিভাগের জন্য পৃথক পরীক্ষামূলক রুটিন: ৮ ঘণ্টার উইন্ডো, ৪০ মিনিটের ৬টি পিরিয়ড।
// সকল ডেমো শিক্ষার্থী এক ক্লিকে আর্কাইভ (Soft Delete — Firestore rules অনুযায়ী নিরাপদ)
export async function archiveAllDemoStudents(session) {
  if (!['developer','super_admin','admin'].includes(session.role)) throw new Error('এই কাজের অনুমতি নেই।');
  const { db } = initFirebase();
  const students = await listModuleRecords('students', session.institutionId, { includeArchived: false, maxRows: 2000 });
  const demos = students.filter((s) => s.isDemo === true || String(s.id || '').startsWith('demo_') || String(s.studentCode || '').startsWith('DEMO-'));
  let archived = 0;
  for (const s of demos) {
    await updateDoc(doc(db, 'students', s.id), {
      isDeleted: true,
      status: 'archived',
      updatedBy: session.uid,
      updatedAt: serverTimestamp(),
    });
    archived++;
  }
  await logAuditEvent({
    institutionId: session.institutionId,
    actorUid: session.uid,
    actorRole: session.role,
    action: 'ARCHIVE_DEMO_STUDENTS',
    entityCollection: 'students',
    entityId: 'demo_cleanup',
    summary: `Archived ${archived} demo students`,
  });
  clearDashboardCache();
  return { archived, total: demos.length };
}

// সকল মডিউল (ছাত্র, শ্রেণি, শিক্ষক, রুটিন) থেকে ডেমো ডেটা এক ক্লিকে আর্কাইভ (Soft Delete)
export async function archiveAllDemoData(session, targetCollections = ['students', 'classes', 'teachers', 'routines']) {
  if (!['developer', 'super_admin', 'admin'].includes(session.role)) {
    throw new Error('এই কাজের অনুমতি নেই।');
  }
  const { db } = initFirebase();
  const counts = {};
  let totalArchived = 0;
  for (const colName of targetCollections) {
    const rows = await listModuleRecords(colName, session.institutionId, { includeArchived: false, maxRows: 2000 }).catch(() => []);
    const demos = rows.filter((r) => isDemoRecord(r));
    let archived = 0;
    for (const r of demos) {
      await updateDoc(doc(db, colName, r.id), {
        isDeleted: true,
        status: 'archived',
        updatedBy: session.uid,
        updatedAt: serverTimestamp(),
      });
      archived++;
    }
    counts[colName] = archived;
    totalArchived += archived;
  }
  await logAuditEvent({
    institutionId: session.institutionId,
    actorUid: session.uid,
    actorRole: session.role,
    action: 'ARCHIVE_ALL_DEMO_DATA',
    entityCollection: 'system',
    entityId: 'demo_cleanup_all',
    summary: `Archived ${totalArchived} demo records: ${JSON.stringify(counts)}`,
  });
  clearDashboardCache();
  return { totalArchived, counts };
}

export async function createDemoDepartmentRoutines(session, department) {
  if (!['developer','super_admin','admin'].includes(session.role)) throw new Error('এই কাজের অনুমতি নেই।');
  const { db } = initFirebase();
  const [teachers, classes, subjects, existing] = await Promise.all([
    listModuleRecords('teachers', session.institutionId), listModuleRecords('classes', session.institutionId),
    listModuleRecords('subjects', session.institutionId), listModuleRecords('routines', session.institutionId)
  ]);
  const daySlots = [
    ['08:00','08:40'],['09:00','09:40'],['10:00','10:40'],['11:00','11:40'],['13:00','13:40'],['14:00','14:40']
  ];
  const days = ['শনিবার','রবিবার','সোমবার','মঙ্গলবার','বুধবার','বৃহস্পতিবার'];
  let created = 0;
  const normalizeDepartment = value => String(value || '').replace(/\s*বিভাগ\s*/g, '').trim();
  for (const teacher of teachers.filter(t => normalizeDepartment(t.department) === normalizeDepartment(department) && t.status !== 'archived')) {
    const assigned = Array.isArray(teacher.assignedClassIds) ? teacher.assignedClassIds : [];
    const ownClasses = classes.filter(c => normalizeDepartment(c.department) === normalizeDepartment(department) && (assigned.length === 0 || assigned.includes(c.id) || assigned.includes(c.name)));
    if (!ownClasses.length) continue;
    const ownSubjects = subjects.filter(x => !x.teacherId || x.teacherId === teacher.userUid || x.teacherId === teacher.id);
    for (const day of days) {
      for (let i=0; i<6; i++) {
        const cl = ownClasses[i % ownClasses.length];
        const subject = ownSubjects.find(x => x.classId === cl.id) || ownSubjects[i % Math.max(1,ownSubjects.length)] || null;
        const startTime = daySlots[i][0], endTime = daySlots[i][1];
        const exists = existing.some(r => r.isDemoRoutine && r.institutionId === session.institutionId && r.teacherId === (teacher.userUid || teacher.id) && r.dayOfWeek === day && Number(r.periodNo) === i+1 && r.department === department);
        if (exists) continue;
        const ref = doc(collection(db, 'routines'));
        await setDoc(ref, { institutionId: session.institutionId, department, classId: cl.id, dayOfWeek: day, periodNo: i+1, startTime, endTime, subjectId: subject?.id || subject?.name || 'ডেমো বিষয়', teacherId: teacher.userUid || teacher.id, teacherName: teacher.name || '', roomNo: `ডেমো-${i+1}`, isDemoRoutine: true, status: 'active', isDeleted: false, createdBy: session.uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        created++;
      }
    }
  }
  await logAuditEvent({ institutionId: session.institutionId, actorUid: session.uid, actorRole: session.role, action: 'CREATE_DEMO_ROUTINES', entityCollection: 'routines', entityId: department, summary: `Created ${created} demo routine periods for ${department}` });
  clearDashboardCache();
  return { created, teachers: teachers.filter(t => normalizeDepartment(t.department) === normalizeDepartment(department)).length };
}


// ==================== ৩০ শিক্ষক • ২৬ ক্লাস • প্রতিটি ক্লাসে ১ জন শ্রেণি শিক্ষক • প্রতি ক্লাসে ৫ জন ডেমো ছাত্র ====================
const REAL_TEACHERS_CATALOG = [
  { name: "অধ্যাপক ডক্টর আব্দুল্লাহ ফারুক সালাফী", designation: "অধ্যক্ষ", phone: "01715-060540", department: "কিতাব" },
  { name: "শাইখ আল-আমিন মাদানী", designation: "উপাধ্যক্ষ", phone: "01741-576665", department: "কিতাব" },
  { name: "শাইখ মোস্তাফিজুর রহমান মাদানী", designation: "(খন্ডকালীন)", phone: "01707-599111", department: "কিতাব" },
  { name: "শাইখ আব্দুল্লাহ শাহেদ মাদানী", designation: "সি: শিক্ষক", phone: "01643-842825", department: "কিতাব" },
  { name: "শাইখ হাফিয নাসির উদ্দীন মাদানী", designation: "সি: শিক্ষক", phone: "01759-562746", department: "কিতাব" },
  { name: "শাইখ মিজানুর রহমান মাদানী", designation: "সি: শিক্ষক", phone: "01303-841282", department: "কিতাব" },
  { name: "শাইখ মাহবুবুর রহমান মাদানী", designation: "সি: শিক্ষক", phone: "01930-317267", department: "কিতাব" },
  { name: "শাইখ আব্দুল্লাহ আল মামুন মাদানী", designation: "সি: শিক্ষক", phone: "01706-355576", department: "কিতাব" },
  { name: "শাইখ নাজমুল ইসলাম মাদানী", designation: "সি: শিক্ষক", phone: "01758-122749", department: "কিতাব" },
  { name: "শাইখ আব্দুল্লাহ রুফাইউল ইসলাম মাদানী", designation: "সি: শিক্ষক", phone: "01787-262155", department: "কিতাব" },
  { name: "শাইখ হাফিয শামসুল হক শিবলী", designation: "সহ: শিক্ষক", phone: "01714-645094", department: "কিতাব" },
  { name: "শাইখ আহসানুল্লাহ", designation: "সহ: শিক্ষক", phone: "01745-446827", department: "কিতাব" },
  { name: "শাইখ শরিফুল ইসলাম", designation: "সহ: শিক্ষক", phone: "01917-192629", department: "কিতাব" },
  { name: "শাইখ উসামা", designation: "সহ: শিক্ষক", phone: "01602-150740", department: "কিতাব" },
  { name: "শাইখ রুহুল আমীন", designation: "সহ: শিক্ষক", phone: "01949-563735", department: "কিতাব" },
  { name: "শাইখ আতাউল্লাহ", designation: "সহ: শিক্ষক", phone: "01854-079557", department: "কিতাব" },
  { name: "জনাব খলিলুর রহমান", designation: "সহ: শিক্ষক", phone: "01705-597319", department: "কিতাব" },
  { name: "জনাব মাহবুবুর রহমান", designation: "সহ: শিক্ষক (বিএসসি)", phone: "01642-587803", department: "কিতাব" },
  { name: "জনাব সুবহান উদ্দিন", designation: "সহ: শিক্ষক", phone: "01685-951754", department: "কিতাব" },
  { name: "জনাব রাকীব আলী", designation: "সহ: শিক্ষক", phone: "01793-977521", department: "কিতাব" },
  { name: "জনাব হুমায়ুন কবির", designation: "সহ: শিক্ষক", phone: "01758-361696", department: "কিতাব" },
  { name: "হাফিয আবু নাঈম", designation: "হিফয শিক্ষক", phone: "01956-473515", department: "হিফজ" },
  { name: "হাফিয হযরত আলী", designation: "হিফয শিক্ষক", phone: "01796-989819", department: "হিফজ" },
  { name: "হাফিয মোঃ সুলাইমান", designation: "হিফয শিক্ষক", phone: "01776-302061", department: "হিফজ" },
  { name: "হাফিয দেলোয়ার হুসাইন", designation: "মক্তব প্রধান শিক্ষক", phone: "01621-471232", department: "মক্তব" },
  { name: "হাফিয সাইফুল ইসলাম", designation: "মক্তব শিক্ষক", phone: "01638-816760", department: "মক্তব" },
  { name: "হাফিয মোঃ আল-আমিন", designation: "মক্তব শিক্ষক", phone: "01893-755571", department: "মক্তব" },
  { name: "শাইখ ক্বারী শহীদুল্লাহ", designation: "মক্তব শিক্ষক", phone: "01788-4425000", department: "মক্তব" },
  { name: "হাফিয ক্বারী সিয়াম আহমেদ", designation: "মক্তব শিক্ষক", phone: "01789-008186", department: "মক্তব" },
  { name: "হাফিয ক্বারী সুলাইমান", designation: "মক্তব শিক্ষক", phone: "01301-194068", department: "মক্তব" },
];

const DEMO_CLASS_CATALOG = [
  ["কিতাব", "ইবতেদায়ী ১ম"], ["কিতাব", "ইবতেদায়ী ২য়"], ["কিতাব", "ইবতেদায়ী ৩য়"], ["কিতাব", "ইবতেদায়ী ৪র্থ"], ["কিতাব", "ইবতেদায়ী ৫ম"],
  ["কিতাব", "মিযান"], ["কিতাব", "নাহবেমীর"], ["কিতাব", "হেদায়াতুন্নাহু"], ["কিতাব", "কাফিয়া"], ["কিতাব", "শরহে বেকায়া"],
  ["কিতাব", "মেশকাত"], ["কিতাব", "দাওরায়ে হাদিস"],
  ["মক্তব", "মক্তব কায়দা"], ["মক্তব", "মক্তব আমপারা"], ["মক্তব", "মক্তব নাজেরা"], ["মক্তব", "মক্তব মাসনুনাহ"],
  ["নাজেরা", "নাজেরা ১ম"], ["নাজেরা", "নাজেরা ২য়"], ["নাজেরা", "নাজেরা ৩য়"],
  ["হিফজ", "হিফজ ১ম গ্রুপ"], ["হিফজ", "হিফজ ২য় গ্রুপ"], ["হিফজ", "হিফজ ৩য় গ্রুপ"],
  ["দাখিল", "দাখিল ৬ষ্ঠ"], ["দাখিল", "দাখিল ৭ম"], ["দাখিল", "দাখিল ৮ম"], ["দাখিল", "দাখিল ৯ম"],
];

export async function setup30Teachers26ClassesDemo(session) {
  if (!['developer', 'super_admin', 'admin'].includes(session.role)) {
    throw new Error('এই কাজের অনুমতি নেই।');
  }
  const { db } = initFirebase();
  const instId = session.institutionId;
  const safeInst = String(instId).replace(/[^a-zA-Z0-9_-]/g, '_');
  const today = new Date().toISOString().slice(0, 10);
  const year = String(new Date().getFullYear());

  let teachersCreated = 0;
  let classesCreated = 0;
  let studentsCreated = 0;

  // ১. ৩০ জন শিক্ষক তৈরি (১-২৬: শ্রেণি শিক্ষক, ২৭-৩০: অতিরিক্ত/বিষয়ভিত্তিক শিক্ষক)
  const teacherIds = [];
  for (let i = 1; i <= 30; i++) {
    const pad = String(i).padStart(2, '0');
    const info = REAL_TEACHERS_CATALOG[i - 1];
    const teacherId = `demo_teacher_${safeInst}_${pad}`;
    const assignedClassId = i <= 26 ? `demo_class_${safeInst}_${pad}` : null;
    const dept = info?.department || (i <= 26 ? DEMO_CLASS_CATALOG[i - 1][0] : 'কিতাব');
    const ref = doc(db, 'teachers', teacherId);
    const old = await getDoc(ref);
    await setDoc(ref, {
      institutionId: instId,
      teacherCode: `TCH-${pad}`,
      name: info?.name || `শিক্ষক ${pad}`,
      designation: info?.designation || (i <= 26 ? 'শ্রেণি শিক্ষক' : 'বিষয়ভিত্তিক শিক্ষক'),
      qualification: 'দাওরায়ে হাদিস / ফাজিল',
      experience: `${(i % 8) + 2} বছর`,
      phone: info?.phone || `017000000${pad}`,
      department: dept,
      assignedClassIds: assignedClassId ? [assignedClassId] : [],
      assignedSubjectIds: [],
      baseSalary: i <= 26 ? 12000 : 10000,
      joinDate: today,
      isDemo: true,
      status: 'active',
      isDeleted: false,
      updatedBy: session.uid,
      updatedAt: serverTimestamp(),
      ...(old.exists() ? {} : { createdBy: session.uid, createdAt: serverTimestamp() }),
    }, { merge: true });
    if (!old.exists()) teachersCreated++;
    teacherIds.push(teacherId);
  }

  // ২. ২৬টি ক্লাস তৈরি (প্রতিটিতে ঠিক ১ জন করে শ্রেণি শিক্ষক)
  for (let i = 1; i <= 26; i++) {
    const pad = String(i).padStart(2, '0');
    const [department, className] = DEMO_CLASS_CATALOG[i - 1];
    const classId = `demo_class_${safeInst}_${pad}`;
    const classTeacherId = teacherIds[i - 1];
    const cRef = doc(db, 'classes', classId);
    const cOld = await getDoc(cRef);
    await setDoc(cRef, {
      institutionId: instId,
      academicYear: year,
      department,
      name: className,
      section: 'ক',
      classTeacherId,
      sortOrder: i,
      isDemo: true,
      status: 'active',
      isDeleted: false,
      updatedBy: session.uid,
      updatedAt: serverTimestamp(),
      ...(cOld.exists() ? {} : { createdBy: session.uid, createdAt: serverTimestamp() }),
    }, { merge: true });
    if (!cOld.exists()) classesCreated++;

    // ডেমো শিক্ষার্থী স্বয়ংক্রিয়ভাবে তৈরি করা বন্ধ রাখা হয়েছে (শুধু শিক্ষক ও ক্লাস সিঙ্ক হবে)।
  }

  await logAuditEvent({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: 'SETUP_30T_26C_DEMO',
    entityCollection: 'classes',
    entityId: 'demo_30t_26c',
    summary: `Synced 30 teachers (${teachersCreated} new), 26 classes (${classesCreated} new), 1:1 class teacher mapping, and ${studentsCreated} new demo students`,
  });
  clearDashboardCache();
  return { teachersTotal: 30, classesTotal: 26, teachersCreated, classesCreated, studentsCreated };
}

// লগইন অ্যাকাউন্ট (users.uid)-কে আসল শিক্ষক প্রোফাইল (teachers.id)-এর সাথে ১-টু-১ লিংক
export async function linkUserToTeacherProfile(session, uid, teacherDocId) {
  if (!['developer', 'super_admin', 'admin'].includes(session.role)) {
    throw new Error('এই কাজের অনুমতি নেই।');
  }
  const { db } = initFirebase();
  const instId = session.institutionId;
  const [teachers, classes] = await Promise.all([
    listModuleRecords('teachers', instId),
    listModuleRecords('classes', instId),
  ]);

  // আগের কোনো শিক্ষক প্রোফাইল এই uid-তে লিংক করা থাকলে তা সরানো (১ লগইন ↔ ১ শিক্ষক)
  for (const t of teachers) {
    if (t.userUid === uid && t.id !== teacherDocId) {
      await setDoc(doc(db, 'teachers', t.id), {
        userUid: '',
        updatedBy: session.uid,
        updatedAt: serverTimestamp(),
      }, { merge: true });
    }
  }

  if (!teacherDocId) {
    await logAuditEvent({
      institutionId: instId,
      actorUid: session.uid,
      actorRole: session.role,
      action: 'UNLINK_USER_TEACHER_PROFILE',
      entityCollection: 'teachers',
      entityId: uid,
      summary: `Unlinked login user ${uid} from teacher profile`,
    });
    clearDashboardCache();
    return { unlinked: true, assignedClassIds: [] };
  }

  const targetTeacher = teachers.find((t) => t.id === teacherDocId);
  if (!targetTeacher) throw new Error('শিক্ষক প্রোফাইল পাওয়া যায়নি।');

  // অন্য কোনো লগইন অ্যাকাউন্ট ইতিমধ্যে এই শিক্ষককে লিংক করে রেখে থাকলে তা আপডেট/ওভাররাইট হবে
  await setDoc(doc(db, 'teachers', targetTeacher.id), {
    userUid: uid,
    updatedBy: session.uid,
    updatedAt: serverTimestamp(),
  }, { merge: true });

  // শিক্ষকের সাথে আগে থেকেই কোনো ক্লাস যুক্ত থাকলে তা ধরে রেখে ক্লাস ডকুমেন্টেও uid সিঙ্ক করা
  const teacherClasses = Array.isArray(targetTeacher.assignedClassIds)
    ? targetTeacher.assignedClassIds.filter(Boolean)
    : [];
  const matchedByField = classes
    .filter((c) => c.classTeacherId === targetTeacher.id || c.classTeacherId === uid)
    .map((c) => c.id);
  const assignedClassIds = [...new Set([...teacherClasses, ...matchedByField])];

  for (const cid of assignedClassIds) {
    await setDoc(doc(db, 'classes', cid), {
      classTeacherId: uid,
      updatedBy: session.uid,
      updatedAt: serverTimestamp(),
    }, { merge: true });
  }

  await logAuditEvent({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: 'LINK_USER_TEACHER_PROFILE',
    entityCollection: 'teachers',
    entityId: targetTeacher.id,
    summary: `Linked user ${uid} to teacher ${targetTeacher.name || targetTeacher.id}`,
  });
  clearDashboardCache();
  return {
    teacherId: targetTeacher.id,
    teacherName: targetTeacher.name || targetTeacher.id,
    assignedClassIds,
  };
}

export async function assignSingleClassTeacher(session, classId, teacherId) {
  if (!['developer', 'super_admin', 'admin'].includes(session.role)) {
    throw new Error('এই কাজের অনুমতি নেই।');
  }
  const { db } = initFirebase();
  const instId = session.institutionId;
  const [classes, teachers] = await Promise.all([
    listModuleRecords('classes', instId),
    listModuleRecords('teachers', instId),
  ]);
  const targetClass = classes.find((c) => c.id === classId);
  if (!targetClass) throw new Error('শ্রেণি পাওয়া যায়নি।');
  const targetTeacher = teachers.find((t) => t.id === teacherId || t.userUid === teacherId);
  if (!targetTeacher) throw new Error('শিক্ষক পাওয়া যায়নি।');

  // অন্য কোনো ক্লাসে এই শিক্ষক ইতিমধ্যে শ্রেণি শিক্ষক থাকলে সেখান থেকে সরানো (১ শিক্ষক ↔ ১ ক্লাস)
  for (const c of classes) {
    if (c.id !== classId && (c.classTeacherId === targetTeacher.id || (targetTeacher.userUid && c.classTeacherId === targetTeacher.userUid))) {
      await setDoc(doc(db, 'classes', c.id), { classTeacherId: '', updatedBy: session.uid, updatedAt: serverTimestamp() }, { merge: true });
    }
  }
  // অন্য কোনো শিক্ষকের কাছে এই classId থাকলে সেটি সরিয়ে দেওয়া
  for (const t of teachers) {
    const arr = Array.isArray(t.assignedClassIds) ? t.assignedClassIds : [];
    if (t.id !== targetTeacher.id && arr.includes(classId)) {
      await setDoc(doc(db, 'teachers', t.id), { assignedClassIds: arr.filter((x) => x !== classId), updatedBy: session.uid, updatedAt: serverTimestamp() }, { merge: true });
    }
  }

  // নির্বাচিত ক্লাস ও শিক্ষকের মধ্যে ১-টু-১ সংযোগ সেট
  await setDoc(doc(db, 'classes', classId), {
    classTeacherId: targetTeacher.userUid || targetTeacher.id,
    updatedBy: session.uid,
    updatedAt: serverTimestamp(),
  }, { merge: true });
  await setDoc(doc(db, 'teachers', targetTeacher.id), {
    assignedClassIds: [classId],
    updatedBy: session.uid,
    updatedAt: serverTimestamp(),
  }, { merge: true });

  // যদি শিক্ষক Firebase User অ্যাকাউন্টের সাথে লিংকড থাকে, users ডকুমেন্টেও সিঙ্ক
  if (targetTeacher.userUid) {
    await setDoc(doc(db, 'users', targetTeacher.userUid), {
      assignedClassIds: [classId],
      updatedAt: serverTimestamp(),
    }, { merge: true });
  }

  await logAuditEvent({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: 'ASSIGN_CLASS_TEACHER',
    entityCollection: 'classes',
    entityId: classId,
    summary: `Assigned single class teacher ${targetTeacher.id} to class ${classId}`,
  });
  clearDashboardCache();
  return { classId, teacherId: targetTeacher.id, teacherUserUid: targetTeacher.userUid || null };
}


// ==================== EXCEL (.xlsx/.xls) & CSV IMPORT + TEMPLATE ====================
export function downloadModuleImportTemplate(modDef) {
  const fields = (modDef.fields || []).filter((f) => f.type !== "file_image" && f.type !== "file_doc");
  const headers = fields.map((f) => f.name);
  const sampleRow = fields.map((f) => {
    if (f.type === "select" && Array.isArray(f.options) && f.options.length > 0) {
      return String(f.options[0]).split(":")[0];
    }
    if (f.type === "date") return new Date().toISOString().slice(0, 10);
    if (f.type === "number") return "0";
    if (f.name === "classId") return "ইবতেদায়ী ১ম";
    if (f.name === "teacherId" || f.name === "classTeacherId") return "";
    if (f.name === "academicYear") return String(new Date().getFullYear());
    return `নমুনা_${f.name}`;
  });
  const escapeCsvCell = (v) => `"${String(v ?? "").replaceAll('"', '""')}"`;
  const csv = [headers.map(escapeCsvCell).join(","), sampleRow.map(escapeCsvCell).join(",")].join("\r\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${modDef.collection}_import_template.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parseCsvText(text) {
  const clean = String(text || "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(cell.trim());
        cell = "";
      } else if (ch === "\r" && next === "\n") {
        row.push(cell.trim());
        if (row.some((c) => c !== "")) rows.push(row);
        row = [];
        cell = "";
        i++;
      } else if (ch === "\n" || ch === "\r") {
        row.push(cell.trim());
        if (row.some((c) => c !== "")) rows.push(row);
        row = [];
        cell = "";
      } else {
        cell += ch;
      }
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c !== "")) rows.push(row);
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => String(h || "").trim());
  return rows.slice(1).map((vals) => {
    const obj = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = vals[idx] ?? "";
    });
    return obj;
  });
}

export async function parseSpreadsheetFile(file) {
  if (!file) throw new Error("কোনো ফাইল নির্বাচন করা হয়নি।");
  const name = String(file.name || "").toLowerCase();
  if (name.endsWith(".csv")) {
    const text = await file.text();
    return parseCsvText(text);
  }
  if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
    if (!window.XLSX) {
      throw new Error("Excel (.xlsx) রিডার লোড হয়নি। ইন্টারনেট সংযোগ পরীক্ষা করুন অথবা ফাইলটি CSV (UTF-8) হিসেবে সেভ করে আপলোড করুন।");
    }
    const buf = await file.arrayBuffer();
    const wb = window.XLSX.read(buf, { type: "array" });
    const firstSheet = wb.SheetNames[0];
    if (!firstSheet) return [];
    const ws = wb.Sheets[firstSheet];
    return window.XLSX.utils.sheet_to_json(ws, { defval: "" });
  }
  throw new Error("শুধু .csv, .xlsx বা .xls ফাইল সমর্থিত।");
}

export async function importModuleRecordsFromRows(modDef, rows, session, options = {}) {
  if (!["developer", "super_admin", "admin"].includes(session.role)) {
    throw new Error("ইমপোর্ট করার অনুমতি নেই।");
  }
  const fields = (modDef.fields || []).filter((f) => f.type !== "file_image" && f.type !== "file_doc");
  let imported = 0;
  let skipped = 0;
  const errors = [];

  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i] || {};
    const hasAnyValue = Object.values(raw).some((v) => String(v ?? "").trim() !== "");
    if (!hasAnyValue) {
      skipped++;
      continue;
    }

    const payload = {};
    for (const f of fields) {
      let val = raw[f.name];
      if (val === undefined) val = raw[f.label];
      if (val === undefined) continue;
      if (f.type === "number") {
        const s = String(val).trim();
        payload[f.name] = s === "" ? 0 : Number(s);
      } else if (f.type === "csv_array") {
        payload[f.name] = String(val).split(",").map((x) => x.trim()).filter(Boolean);
      } else if (val === "true") {
        payload[f.name] = true;
      } else if (val === "false") {
        payload[f.name] = false;
      } else {
        payload[f.name] = String(val).trim();
      }
    }

    if (!payload.status) payload.status = "active";

    // শিক্ষার্থী ইমপোর্টে নির্বাচিত ক্লাস অটো-বসানো এবং ক্লাসের নাম থেকে classId মেলানো
    if (modDef.collection === "students") {
      const classList = Array.isArray(options.classList) ? options.classList : [];
      if ((!payload.classId || String(payload.classId).trim() === "") && options.defaultClassId) {
        payload.classId = options.defaultClassId;
      }
      if (payload.classId && classList.length) {
        const key = String(payload.classId).trim().toLowerCase();
        const matched = classList.find(
          (c) =>
            String(c.id || "").trim().toLowerCase() === key ||
            String(c.name || "").trim().toLowerCase() === key ||
            `${c.name || ""}${c.section ? " (" + c.section + ")" : ""}`.trim().toLowerCase() === key
        );
        if (matched) {
          payload.classId = matched.id;
          if (!payload.department && matched.department) payload.department = matched.department;
        }
      }
      if (!payload.department && options.defaultDepartment) {
        payload.department = options.defaultDepartment;
      }
    }

    // আবশ্যক ফিল্ড চেক
    const missingReq = fields.find((f) => f.required && (payload[f.name] === undefined || payload[f.name] === "" || payload[f.name] === null));
    if (missingReq) {
      skipped++;
      errors.push(`সারি ${i + 2}: আবশ্যক "${missingReq.label}" খালি`);
      continue;
    }

    try {
      await saveModuleRecord(modDef, payload, session, null);
      imported++;
    } catch (err) {
      skipped++;
      errors.push(`সারি ${i + 2}: ${err?.message || "সেভ ব্যর্থ"}`);
    }
  }

  await logAuditEvent({
    institutionId: session.institutionId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "IMPORT_SPREADSHEET",
    entityCollection: modDef.collection,
    entityId: "bulk_import",
    summary: `Imported ${imported} records, skipped ${skipped} in ${modDef.collection}`,
  });
  clearDashboardCache();
  return { imported, skipped, errors };
}
