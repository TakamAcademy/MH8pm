/**
 * Firestore Schema Registry — All 39 Required Collections
 * Enforces mandatory base fields, institutionId scoping, and soft delete helper.
 */
import { serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

export const PANEL_ROLES = Object.freeze({
  ADMIN: "admin",
  TEACHER: "teacher",
  ACCOUNTANT: "accountant",
  GUARDIAN: "guardian",
  MUSHRIF: "mushref",
  GATEKEEPER: "gatekeeper",
});

export const BASE_FIELDS = Object.freeze({
  institutionId: "string (required)",
  status: "string (required)",
  isDeleted: "boolean (default: false)",
  deletedAt: "timestamp | null",
  deletedBy: "string | null",
  createdAt: "serverTimestamp",
  createdBy: "uid string",
  updatedAt: "serverTimestamp",
  updatedBy: "uid string",
});

export const COLLECTIONS = Object.freeze({
  institutions: { docId: "institutionId", relationships: [], fields: { name: "string", code: "string", address: "string", phone: "string", email: "string", logoUrl: "string" } },
  users: { docId: "uid", relationships: ["institutions", "roles"], fields: { uid: "string", email: "string", displayName: "string", phone: "string", role: "string", assignedClassIds: "string[]", linkedStudentIds: "string[]" } },
  roles: { docId: "roleId", relationships: ["institutions", "permissions"], fields: { name: "string", labelBn: "string", panelKey: "string", permissionIds: "string[]" } },
  permissions: { docId: "permId", relationships: ["institutions"], fields: { moduleKey: "string", action: "string", description: "string" } },
  students: { docId: "autoId", relationships: ["institutions", "guardians", "classes", "residential"], fields: { studentCode: "string", rollNo: "number", name: "string", classId: "string", section: "string", guardianId: "string", photoUrl: "string", isResidential: "boolean" } },
  guardians: { docId: "autoId", relationships: ["institutions", "users", "students"], fields: { userUid: "string|null", name: "string", phone: "string", relation: "string", studentIds: "string[]" } },
  teachers: { docId: "autoId", relationships: ["institutions", "users", "classes", "subjects"], fields: { userUid: "string|null", name: "string", designation: "string", phone: "string", assignedClassIds: "string[]", assignedSubjectIds: "string[]" } },
  employees: { docId: "autoId", relationships: ["institutions", "users"], fields: { userUid: "string|null", name: "string", designation: "string", phone: "string", joinDate: "string" } },
  classes: { docId: "autoId", relationships: ["institutions", "teachers"], fields: { name: "string", section: "string", sortOrder: "number", classTeacherId: "string|null" } },
  subjects: { docId: "autoId", relationships: ["institutions", "classes", "teachers"], fields: { name: "string", code: "string", classId: "string", teacherId: "string|null", fullMarks: "number", passMarks: "number" } },
  enrollments: { docId: "studentId_academicYear", relationships: ["students", "classes"], fields: { studentId: "string", classId: "string", section: "string", academicYear: "string", rollNo: "number" } },
  attendance: { docId: "classId_date_studentId", relationships: ["students", "classes", "teachers"], fields: { studentId: "string", classId: "string", date: "string", state: "present|absent|late|leave", recordedBy: "uid" } },
  routines: { docId: "classId_dayOfWeek", relationships: ["classes", "subjects", "teachers"], fields: { classId: "string", dayOfWeek: "string", periods: "array" } },
  lessons: { docId: "autoId", relationships: ["classes", "subjects", "teachers"], fields: { classId: "string", subjectId: "string", teacherId: "string", title: "string", content: "string", dueDate: "string" } },
  academic_records: { docId: "autoId", relationships: ["students", "classes"], fields: { studentId: "string", classId: "string", academicYear: "string", note: "string", level: "string" } },
  exams: { docId: "autoId", relationships: ["institutions", "classes"], fields: { title: "string", termType: "string", academicYear: "string", startDate: "string", endDate: "string" } },
  marks: { docId: "examId_studentId_subjectId", relationships: ["exams", "students", "subjects", "classes"], fields: { examId: "string", studentId: "string", classId: "string", subjectId: "string", tutorial: "number", written: "number", total: "number" } },
  results: { docId: "examId_studentId", relationships: ["exams", "students", "classes"], fields: { examId: "string", studentId: "string", classId: "string", totalMarks: "number", average: "number", grade: "string", meritRank: "number" } },
  fee_types: { docId: "autoId", relationships: ["institutions", "classes"], fields: { name: "string", amount: "number", frequency: "monthly|yearly|one_time", classId: "string|null" } },
  invoices: { docId: "autoId", relationships: ["students", "fee_types"], fields: { studentId: "string", feeTypeId: "string", yearMonth: "string", totalAmount: "number", paidAmount: "number", dueAmount: "number" } },
  payments: { docId: "idempotencyKey", relationships: ["invoices", "students"], fields: { invoiceId: "string", studentId: "string", receiptNo: "string", amount: "number", paymentMethod: "string", paidAt: "timestamp" } },
  expenses: { docId: "autoId", relationships: ["institutions"], fields: { category: "string", title: "string", amount: "number", date: "string", referenceId: "string|null" } },
  salaries: { docId: "staffId_yearMonth", relationships: ["teachers", "employees"], fields: { staffId: "string", staffType: "teacher|employee", yearMonth: "string", baseSalary: "number", allowance: "number", deduction: "number", netPayable: "number" } },
  donations: { docId: "autoId", relationships: ["institutions"], fields: { donorName: "string", fundType: "zakat|sadaqah|general", amount: "number", date: "string" } },
  residential: { docId: "studentId", relationships: ["students", "rooms"], fields: { studentId: "string", roomId: "string", seatNo: "string", mushrefId: "string|null" } },
  rooms: { docId: "autoId", relationships: ["institutions"], fields: { roomNo: "string", building: "string", capacity: "number", occupied: "number" } },
  meals: { docId: "date_mealType", relationships: ["institutions", "residential"], fields: { date: "string", mealType: "breakfast|lunch|dinner", menu: "string", headCount: "number" } },
  leave_requests: { docId: "autoId", relationships: ["students", "guardians", "teachers", "users"], fields: { studentId: "string", classId: "string", guardianUid: "string", outDate: "string", returnDate: "string", reason: "string", statusRank: "number", gatePassId: "string|null" } },
  gate_logs: { docId: "autoId", relationships: ["leave_requests", "students"], fields: { leaveRequestId: "string", studentId: "string", direction: "out|in", loggedAt: "timestamp", gatekeeperUid: "uid" } },
  visitors: { docId: "autoId", relationships: ["institutions", "students"], fields: { visitorName: "string", phone: "string", purpose: "string", studentId: "string|null", checkInAt: "timestamp", checkOutAt: "timestamp|null" } },
  notices: { docId: "autoId", relationships: ["institutions"], fields: { title: "string", body: "string", audience: "string[]", publishDate: "string" } },
  complaints: { docId: "autoId", relationships: ["institutions", "students", "classes"], fields: { subject: "string", details: "string", targetRoles: "string[]", classId: "string|null", studentId: "string|null", priority: "string" } },
  notifications: { docId: "autoId", relationships: ["institutions", "users"], fields: { title: "string", body: "string", targetUids: "string[]", targetRoles: "string[]", readByUids: "string[]" } },
  modules: { docId: "moduleKey", relationships: ["institutions"], fields: { labelBn: "string", enabled: "boolean", visibleInPanels: "string[]" } },
  forms: { docId: "formKey", relationships: ["institutions", "modules"], fields: { title: "string", moduleKey: "string", fields: "array" } },
  pages: { docId: "pageKey", relationships: ["institutions", "modules"], fields: { title: "string", route: "string", layout: "object" } },
  workflows: { docId: "workflowKey", relationships: ["institutions", "modules"], fields: { name: "string", steps: "array", active: "boolean" } },
  audit_logs: { docId: "autoId", relationships: ["institutions", "users"], fields: { actorUid: "uid", actorRole: "string", action: "string", entityCollection: "string", entityId: "string|null", summary: "string" } },
  system_versions: { docId: "versionId", relationships: ["institutions"], fields: { version: "string", notes: "string", releasedAt: "timestamp" } },
});

/**
 * Standard document builder attaching multi-tenant & audit fields.
 */
export function withBaseFields(data, { institutionId, actorUid, status = "active" }) {
  return {
    ...data,
    institutionId,
    status,
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
    createdAt: serverTimestamp(),
    createdBy: actorUid,
    updatedAt: serverTimestamp(),
    updatedBy: actorUid,
  };
}

/**
 * Soft-delete payload (never hard-delete critical records).
 */
export function softDeletePayload(actorUid) {
  return {
    status: "deleted",
    isDeleted: true,
    deletedAt: serverTimestamp(),
    deletedBy: actorUid,
    updatedAt: serverTimestamp(),
    updatedBy: actorUid,
  };
}
