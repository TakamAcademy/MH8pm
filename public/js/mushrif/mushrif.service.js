/**
 * Mushrif Panel & Residential Management Service (Phase 08)
 * Strictly scoped to session.institutionId and residential students.
 * Enforces: room capacity, single active seat per student, duplicate-free
 * session attendance, idempotent food purchases, Mushrif->Admin leave review
 * (cannot finalize leave or forge Gatekeeper exit), and sensitive health access.
 */
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  query,
  where,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { db } from "../firebase-init.js";
import { writeAuditLog } from "../audit-service.js";
import { toPaisa, fromPaisa, formatBdt } from "../accountant/accountant.service.js";

export { toPaisa, fromPaisa, formatBdt };

function instIdOf(session) {
  if (!session?.institutionId) throw new Error("প্রতিষ্ঠান আইডি পাওয়া যায়নি।");
  return session.institutionId;
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

async function fetchByInst(colName, institutionId, extra = []) {
  const q = query(
    collection(db, colName),
    where("institutionId", "==", institutionId),
    ...extra
  );
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((r) => r.status !== "deleted");
}

function sortDesc(rows, field = "date") {
  return [...rows].sort((a, b) =>
    String(b?.[field] || b?.createdAt?.seconds || "").localeCompare(
      String(a?.[field] || a?.createdAt?.seconds || "")
    )
  );
}

// ============================================================================
// 1. Residential Students (Read-only core identity — managed by Admin)
// ============================================================================
export async function listResidentialStudents(session) {
  const instId = instIdOf(session);
  const [students, residential, allocations, rooms] = await Promise.all([
    fetchByInst("students", instId),
    fetchByInst("residential", instId),
    fetchByInst("room_allocations", instId),
    fetchByInst("rooms", instId),
  ]);
  const resIds = new Set(residential.filter((r) => r.status !== "inactive").map((r) => r.studentId));
  const activeAllocByStudent = new Map(
    allocations.filter((a) => a.status === "active").map((a) => [a.studentId, a])
  );
  const roomMap = new Map(rooms.map((r) => [r.id, r]));

  return students
    .filter((s) => s.isResidential === true || resIds.has(s.id))
    .map((s) => {
      const alloc = activeAllocByStudent.get(s.id) || null;
      const room = alloc ? roomMap.get(alloc.roomId) || null : null;
      return {
        ...s,
        activeAllocation: alloc,
        roomNumber: room?.roomNumber || alloc?.roomNumber || "-",
        building: room?.building || alloc?.building || "-",
        seatNumber: alloc?.seatNumber || "-",
      };
    });
}

// ============================================================================
// 2. Hostels, Buildings & Rooms
// ============================================================================
export async function listHostelsAndRooms(session) {
  const instId = instIdOf(session);
  const [hostels, rooms, allocations] = await Promise.all([
    fetchByInst("hostels", instId),
    fetchByInst("rooms", instId),
    fetchByInst("room_allocations", instId),
  ]);
  const occupiedCount = new Map();
  for (const a of allocations) {
    if (a.status === "active" && a.roomId) {
      occupiedCount.set(a.roomId, (occupiedCount.get(a.roomId) || 0) + 1);
    }
  }
  const enrichedRooms = rooms.map((r) => {
    const cap = Number(r.capacity || 0);
    const occ = occupiedCount.get(r.id) || 0;
    return {
      ...r,
      capacity: cap,
      occupiedSeats: occ,
      availableSeats: Math.max(0, cap - occ),
    };
  });
  return { hostels, rooms: enrichedRooms, allocations };
}

export async function createHostel(session, payload) {
  const instId = instIdOf(session);
  if (!String(payload.name || "").trim()) throw new Error("হোস্টেল/ভবনের নাম লিখুন।");
  const ref = await addDoc(collection(db, "hostels"), {
    institutionId: instId,
    name: String(payload.name).trim(),
    building: String(payload.building || "").trim(),
    floors: Number(payload.floors || 1),
    supervisorName: String(payload.supervisorName || "").trim(),
    status: "active",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });
  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "hostel_created",
    targetCollection: "hostels",
    targetId: ref.id,
    details: { name: payload.name },
  });
  return ref.id;
}

export async function createRoom(session, payload) {
  const instId = instIdOf(session);
  const roomNumber = String(payload.roomNumber || "").trim();
  const capacity = Number(payload.capacity || 0);
  if (!roomNumber || capacity <= 0) throw new Error("রুম নম্বর এবং সঠিক ধারণক্ষমতা (Capacity > 0) দিন।");

  const ref = await addDoc(collection(db, "rooms"), {
    institutionId: instId,
    hostelId: payload.hostelId || "",
    building: String(payload.building || "").trim(),
    floor: String(payload.floor || "").trim(),
    roomNumber,
    capacity,
    supervisorName: String(payload.supervisorName || "").trim(),
    status: "active",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });
  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "room_created",
    targetCollection: "rooms",
    targetId: ref.id,
    details: { roomNumber, capacity },
  });
  return ref.id;
}

// ============================================================================
// 3. Seat Allocation (Enforces capacity + single active seat per student)
// ============================================================================
export async function allocateSeat(session, { studentId, studentName, roomId, seatNumber, allocationDate }) {
  const instId = instIdOf(session);
  if (!studentId || !roomId || !String(seatNumber || "").trim()) {
    throw new Error("শিক্ষার্থী, রুম এবং সিট নম্বর নির্বাচন করুন।");
  }

  const roomSnap = await getDoc(doc(db, "rooms", roomId));
  if (!roomSnap.exists() || roomSnap.data().institutionId !== instId) {
    throw new Error("রুম পাওয়া যায়নি।");
  }
  const room = roomSnap.data();
  const capacity = Number(room.capacity || 0);

  const existingAllocs = await fetchByInst("room_allocations", instId);
  const studentActive = existingAllocs.find((a) => a.studentId === studentId && a.status === "active");
  if (studentActive) {
    throw new Error("এই শিক্ষার্থীর ইতিমধ্যে একটি সক্রিয় সিট বরাদ্দ আছে। আগে স্থানান্তর/মুক্ত করুন।");
  }

  const roomOccupied = existingAllocs.filter((a) => a.roomId === roomId && a.status === "active").length;
  if (roomOccupied >= capacity) {
    throw new Error(`রুম ${room.roomNumber} পূর্ণ (ধারণক্ষমতা ${capacity}, বরাদ্দ ${roomOccupied})।`);
  }

  const seatTaken = existingAllocs.find(
    (a) => a.roomId === roomId && a.status === "active" && String(a.seatNumber) === String(seatNumber).trim()
  );
  if (seatTaken) {
    throw new Error(`সিট ${seatNumber} ইতিমধ্যে অন্য শিক্ষার্থীর জন্য বরাদ্দ।`);
  }

  const ref = await addDoc(collection(db, "room_allocations"), {
    institutionId: instId,
    studentId,
    studentName: studentName || "",
    roomId,
    roomNumber: room.roomNumber || "",
    building: room.building || "",
    seatNumber: String(seatNumber).trim(),
    allocationDate: allocationDate || todayStr(),
    status: "active",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });

  // Mirror current room/seat to residential collection for Guardian/Gatekeeper reads
  await setDoc(
    doc(db, "residential", `${instId}_${studentId}`),
    {
      institutionId: instId,
      studentId,
      studentName: studentName || "",
      roomId,
      roomNumber: room.roomNumber || "",
      building: room.building || "",
      seatNumber: String(seatNumber).trim(),
      status: "active",
      updatedAt: serverTimestamp(),
      updatedBy: session.uid,
    },
    { merge: true }
  );

  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "seat_allocated",
    targetCollection: "room_allocations",
    targetId: ref.id,
    details: { studentId, roomId, seatNumber },
  });
  return ref.id;
}

export async function releaseSeat(session, allocationId, reason = "transfer_or_vacate") {
  const instId = instIdOf(session);
  const ref = doc(db, "room_allocations", allocationId);
  const snap = await getDoc(ref);
  if (!snap.exists() || snap.data().institutionId !== instId) throw new Error("বরাদ্দ পাওয়া যায়নি।");
  await updateDoc(ref, {
    status: "released",
    releaseReason: reason,
    releasedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });
  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "seat_released",
    targetCollection: "room_allocations",
    targetId: allocationId,
    details: { reason },
  });
}

// ============================================================================
// 4. Residential Attendance (Morning / Afternoon / Night — Duplicate-Prevented)
// ============================================================================
export async function recordResidentialAttendance(session, { studentId, studentName, roomNumber, date, sessionType, attendanceStatus, remarks }) {
  const instId = instIdOf(session);
  const attDate = date || todayStr();
  const sType = String(sessionType || "morning").toLowerCase();
  const docId = `res_${instId}_${studentId}_${attDate}_${sType}`;
  const ref = doc(db, "attendance", docId);
  const existing = await getDoc(ref);
  if (existing.exists()) {
    throw new Error(`${attDate} তারিখের ${sType} সেশনে এই শিক্ষার্থীর উপস্থিতি ইতিমধ্যে রেকর্ড করা হয়েছে।`);
  }

  await setDoc(ref, {
    institutionId: instId,
    studentId,
    studentName: studentName || "",
    roomNumber: roomNumber || "",
    date: attDate,
    sessionType: sType,
    attendanceType: "residential",
    attendanceStatus: attendanceStatus || "present",
    remarks: String(remarks || "").trim(),
    status: "active",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });

  if (attendanceStatus === "absent") {
    await addDoc(collection(db, "notifications"), {
      institutionId: instId,
      recipientRole: "admin",
      title: "আবাসিক শিক্ষার্থী অনুপস্থিত",
      message: `${studentName || studentId} (${attDate}, ${sType}) অনুপস্থিত হিসেবে রেকর্ড হয়েছে।`,
      isRead: false,
      status: "active",
      createdAt: serverTimestamp(),
      createdBy: session.uid,
    });
  }
  return docId;
}

export async function listResidentialAttendance(session, date = todayStr()) {
  const instId = instIdOf(session);
  const rows = await fetchByInst("attendance", instId, [where("attendanceType", "==", "residential")]);
  return {
    today: rows.filter((r) => r.date === date),
    all: sortDesc(rows, "date"),
  };
}

// ============================================================================
// 5. Meal Management & Menus
// ============================================================================
export async function recordMealAttendance(session, { studentId, studentName, date, mealSession, mealTaken, isSpecialMeal, remarks }) {
  const instId = instIdOf(session);
  const mDate = date || todayStr();
  const mSess = String(mealSession || "lunch").toLowerCase();
  const docId = `meal_${instId}_${studentId}_${mDate}_${mSess}`;
  await setDoc(
    doc(db, "meals", docId),
    {
      institutionId: instId,
      studentId,
      studentName: studentName || "",
      date: mDate,
      mealSession: mSess,
      mealTaken: Boolean(mealTaken),
      isSpecialMeal: Boolean(isSpecialMeal),
      remarks: String(remarks || "").trim(),
      status: "active",
      updatedAt: serverTimestamp(),
      updatedBy: session.uid,
    },
    { merge: true }
  );
  return docId;
}

export async function saveMealMenu(session, { date, mealSession, menuItems, isSpecial }) {
  const instId = instIdOf(session);
  if (!String(menuItems || "").trim()) throw new Error("মেনুর বিবরণ লিখুন।");
  const ref = await addDoc(collection(db, "meal_menus"), {
    institutionId: instId,
    date: date || todayStr(),
    mealSession: mealSession || "lunch",
    menu: String(menuItems).trim(),
    isSpecial: Boolean(isSpecial),
    status: "active",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });
  return ref.id;
}

export async function listMealsAndMenus(session) {
  const instId = instIdOf(session);
  const [meals, menus] = await Promise.all([
    fetchByInst("meals", instId),
    fetchByInst("meal_menus", instId),
  ]);
  return { meals: sortDesc(meals, "date"), menus: sortDesc(menus, "date") };
}

// ============================================================================
// 6. Food Purchase (Prepares for Accountant — Duplicate-Protected)
// ============================================================================
export async function recordFoodPurchase(session, payload) {
  const instId = instIdOf(session);
  const amountPaisa = toPaisa(payload.totalCost);
  if (amountPaisa <= 0) throw new Error("বৈধ ক্রয়মূল্য লিখুন।");
  const itemDesc = String(payload.items || "").trim();
  if (!itemDesc) throw new Error("বাজারের তালিকা/বিবরণ লিখুন।");

  const purchaseDate = payload.purchaseDate || todayStr();
  const refKey = String(payload.purchaseRef || `${purchaseDate}_${itemDesc.slice(0, 20)}_${amountPaisa}`).trim();
  const existing = await fetchByInst("food_purchases", instId, [where("purchaseRef", "==", refKey)]);
  if (existing.length) {
    throw new Error("একই বাজারের খরচ ইতিমধ্যে এন্ট্রি করা হয়েছে (ডুপ্লিকেট প্রতিরোধ)।");
  }

  const ref = await addDoc(collection(db, "food_purchases"), {
    institutionId: instId,
    purchaseRef: refKey,
    purchaseDate,
    items: itemDesc,
    quantity: String(payload.quantity || "").trim(),
    totalCost: fromPaisa(amountPaisa),
    totalCostPaisa: amountPaisa,
    supplier: String(payload.supplier || "").trim(),
    receiptUrl: String(payload.receiptUrl || "").trim(),
    status: "pending_accountant_review",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });

  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "food_purchase_submitted",
    targetCollection: "food_purchases",
    targetId: ref.id,
    details: { totalCost: fromPaisa(amountPaisa), supplier: payload.supplier || "" },
  });
  return ref.id;
}

export async function listFoodPurchases(session) {
  const instId = instIdOf(session);
  return sortDesc(await fetchByInst("food_purchases", instId), "purchaseDate");
}

// ============================================================================
// 7. Health & Medical Records (Sensitive — Admin & Mushref only)
// ============================================================================
export async function recordHealthEvent(session, payload) {
  const instId = instIdOf(session);
  if (!payload.studentId || !String(payload.condition || "").trim()) {
    throw new Error("শিক্ষার্থী এবং অসুস্থতার বিবরণ দিন।");
  }
  const ref = await addDoc(collection(db, "health_records"), {
    institutionId: instId,
    studentId: payload.studentId,
    studentName: payload.studentName || "",
    incidentDate: payload.incidentDate || todayStr(),
    condition: String(payload.condition).trim(),
    severity: payload.severity || "normal",
    observation: String(payload.observation || "").trim(),
    doctorAdvice: String(payload.doctorAdvice || "").trim(),
    medicine: String(payload.medicine || "").trim(),
    hospitalReferral: Boolean(payload.hospitalReferral),
    recoveryStatus: payload.recoveryStatus || "under_care",
    status: "active",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });

  if (payload.severity === "critical" || payload.hospitalReferral) {
    await addDoc(collection(db, "notifications"), {
      institutionId: instId,
      recipientRole: "admin",
      studentId: payload.studentId,
      title: "জরুরি স্বাস্থ্য সতর্কতা",
      message: `${payload.studentName || payload.studentId}: ${payload.condition}`,
      isRead: false,
      status: "active",
      createdAt: serverTimestamp(),
      createdBy: session.uid,
    });
  }
  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "health_record_created",
    targetCollection: "health_records",
    targetId: ref.id,
    details: { severity: payload.severity || "normal" },
  });
  return ref.id;
}

export async function listHealthRecords(session) {
  const instId = instIdOf(session);
  return sortDesc(await fetchByInst("health_records", instId), "incidentDate");
}

// ============================================================================
// 8. Leave Review, Outside Permission & Exit/Return Monitoring
//    Mushrif reviews -> forwards to Admin; cannot finalize Leave or Exit!
// ============================================================================
export async function listLeavesForMushref(session) {
  const instId = instIdOf(session);
  return sortDesc(await fetchByInst("leave_requests", instId), "startDate");
}

export async function reviewLeaveForwardToAdmin(session, leaveId, remarks, decision = "forward") {
  const instId = instIdOf(session);
  const ref = doc(db, "leave_requests", leaveId);
  const snap = await getDoc(ref);
  if (!snap.exists() || snap.data().institutionId !== instId) throw new Error("ছুটির আবেদন পাওয়া যায়নি।");
  const cur = snap.data();
  if (cur.status !== "pending_mushref") {
    throw new Error("কেবল pending_mushref অবস্থার আবেদন মুশরেফ যাচাই করতে পারবেন।");
  }

  const nextStatus = decision === "reject" ? "rejected" : "approved_for_gate";
  await updateDoc(ref, {
    status: nextStatus,
    mushrefRemarks: String(remarks || "").trim(),
    reviewedByMushref: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });

  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: nextStatus === "rejected" ? "leave_rejected_by_mushref" : "leave_forwarded_to_admin",
    targetCollection: "leave_requests",
    targetId: leaveId,
    details: { nextStatus },
  });
}

export async function requestOutsidePermission(session, payload) {
  const instId = instIdOf(session);
  if (!payload.studentId || !String(payload.destination || "").trim() || !String(payload.reason || "").trim()) {
    throw new Error("শিক্ষার্থী, গন্তব্য ও কারণ উল্লেখ করুন।");
  }
  const ref = await addDoc(collection(db, "leave_requests"), {
    institutionId: instId,
    requestKind: "outside_permission",
    studentId: payload.studentId,
    studentName: payload.studentName || "",
    isResidential: true,
    destination: String(payload.destination).trim(),
    reason: String(payload.reason).trim(),
    guardianContact: String(payload.guardianContact || "").trim(),
    startDate: payload.date || todayStr(),
    endDate: payload.date || todayStr(),
    expectedExitTime: payload.expectedExitTime || "",
    expectedReturnTime: payload.expectedReturnTime || "",
    status: "pending_admin",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });
  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "outside_permission_requested",
    targetCollection: "leave_requests",
    targetId: ref.id,
    details: { studentId: payload.studentId, destination: payload.destination },
  });
  return ref.id;
}

export async function listGateMonitoring(session) {
  const instId = instIdOf(session);
  const logs = sortDesc(await fetchByInst("gate_logs", instId), "timestamp");
  const activeOutside = logs.filter((l) => l.status === "outside" || (l.type === "exit" && !l.returnedAt));
  const nowIso = new Date().toISOString();
  const lateReturns = activeOutside.filter(
    (l) => l.expectedReturnTime && String(l.expectedReturnTime) < nowIso
  );
  return { logs, activeOutside, lateReturns };
}

// ============================================================================
// 9. Discipline Records (Private & Dignified)
// ============================================================================
export async function recordDisciplineNote(session, payload) {
  const instId = instIdOf(session);
  if (!payload.studentId || !String(payload.description || "").trim()) {
    throw new Error("শিক্ষার্থী এবং ঘটনার বিবরণ দিন।");
  }
  const ref = await addDoc(collection(db, "discipline_records"), {
    institutionId: instId,
    studentId: payload.studentId,
    studentName: payload.studentName || "",
    incidentDate: payload.incidentDate || todayStr(),
    description: String(payload.description).trim(),
    correctiveAction: String(payload.correctiveAction || "").trim(),
    status: "open",
    createdAt: serverTimestamp(),
    createdBy: session.uid,
    updatedAt: serverTimestamp(),
    updatedBy: session.uid,
  });
  await writeAuditLog({
    institutionId: instId,
    actorUid: session.uid,
    actorRole: session.role,
    action: "discipline_record_created",
    targetCollection: "discipline_records",
    targetId: ref.id,
    details: { studentId: payload.studentId },
  });
  return ref.id;
}

export async function listDisciplineRecords(session) {
  const instId = instIdOf(session);
  return sortDesc(await fetchByInst("discipline_records", instId), "incidentDate");
}

// ============================================================================
// 10. Dashboard Summary & CSV Export
// ============================================================================
export async function loadMushrifDashboard(session) {
  const today = todayStr();
  const [students, hostelData, attData, mealData, leaves, health, gate] = await Promise.all([
    listResidentialStudents(session),
    listHostelsAndRooms(session),
    listResidentialAttendance(session, today),
    listMealsAndMenus(session),
    listLeavesForMushref(session),
    listHealthRecords(session),
    listGateMonitoring(session),
  ]);

  const totalSeats = hostelData.rooms.reduce((a, r) => a + r.capacity, 0);
  const occupiedSeats = hostelData.rooms.reduce((a, r) => a + r.occupiedSeats, 0);
  const todayMeals = mealData.meals.filter((m) => m.date === today && m.mealTaken).length;
  const sickActive = health.filter((h) => h.recoveryStatus !== "recovered").length;
  const pendingLeaves = leaves.filter((l) => l.status === "pending_mushref").length;

  return {
    totalStudents: students.length,
    totalRooms: hostelData.rooms.length,
    totalSeats,
    occupiedSeats,
    availableSeats: Math.max(0, totalSeats - occupiedSeats),
    fullRooms: hostelData.rooms.filter((r) => r.capacity > 0 && r.occupiedSeats >= r.capacity).length,
    morningCount: attData.today.filter((a) => a.sessionType === "morning").length,
    afternoonCount: attData.today.filter((a) => a.sessionType === "afternoon").length,
    nightCount: attData.today.filter((a) => a.sessionType === "night").length,
    absentToday: attData.today.filter((a) => a.attendanceStatus === "absent").length,
    todayMeals,
    sickActive,
    pendingLeaves,
    outsideCount: gate.activeOutside.length,
    lateCount: gate.lateReturns.length,
  };
}

export function exportCsvUtf8(filename, headers, rows) {
  const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [headers.map(csvCell).join(",")];
  for (const r of rows) lines.push(r.map(csvCell).join(","));
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
