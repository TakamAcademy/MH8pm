/** Shared, race-safe leave decision used by Admin and Mushrif. */
import { collection, doc, runTransaction, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { db } from "./firebase-init.js";
import { writeAuditLog } from "./audit-service.js";
import { clearDashboardCache } from "./dashboard-service.js";

export async function decideLeaveAsApprover(session, leaveId, decision = "approve", remarks = "") {
  if (!["admin", "super_admin", "mushref"].includes(session?.role)) throw new Error("এই সিদ্ধান্ত দেওয়ার অনুমতি আপনার নেই।");
  if (!session?.institutionId || !leaveId) throw new Error("আবেদনের তথ্য পাওয়া যায়নি।");
  const ref = doc(db, "leave_requests", leaveId);
  const notificationRef = doc(collection(db, "notifications"));
  const nextStatus = decision === "reject" ? "rejected" : "approved_for_gate";
  let studentName = "", studentId = "";
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("ছুটির আবেদন পাওয়া যায়নি।");
    const cur = snap.data();
    if (cur.institutionId !== session.institutionId) throw new Error("অন্য প্রতিষ্ঠানের আবেদন পরিবর্তন করা যাবে না।");
    if (cur.status !== "pending_mushref") throw new Error("আবেদনটি ইতিমধ্যে সিদ্ধান্তপ্রাপ্ত হয়েছে অথবা আর অপেক্ষমাণ নেই।");
    studentName = cur.studentName || cur.studentId || "শিক্ষার্থী";
    studentId = cur.studentId || "";
    tx.update(ref, {
      status: nextStatus,
      statusRank: decision === "reject" ? 99 : 3,
      finalDecision: decision,
      finalDecisionBy: session.uid,
      finalDecisionByRole: session.role,
      finalDecisionByName: session.displayName || session.email || session.role,
      finalDecisionAt: new Date().toISOString(),
      finalDecisionRemarks: String(remarks || "").trim(),
      workflowTrail: [...(Array.isArray(cur.workflowTrail) ? cur.workflowTrail : []), { step: decision === "reject" ? "rejected_by_approver" : "approved_for_gate", by: session.uid, role: session.role, at: new Date().toISOString(), remarks: String(remarks || "").trim() }],
      updatedAt: serverTimestamp(), updatedBy: session.uid,
    });
    tx.set(notificationRef, {
      institutionId: session.institutionId,
      targetRoles: decision === "reject" ? ["guardian", "teacher"] : ["gatekeeper"],
      targetUids: [],
      title: decision === "reject" ? "ছুটির আবেদন প্রত্যাখ্যাত" : "ছুটি অনুমোদিত — গেটকিপারের যাচাই প্রয়োজন",
      body: `${studentName}: ${decision === "reject" ? "আবেদন প্রত্যাখ্যান করা হয়েছে" : "আবেদন অনুমোদিত হয়েছে"}.`,
      studentId, leaveId,
      actionRequired: decision !== "reject",
      actionCompleted: decision === "reject",
      isRead: false, createdAt: serverTimestamp(), createdBy: session.uid,
    });
  });
  await writeAuditLog({ institutionId: session.institutionId, actorUid: session.uid, actorRole: session.role, action: decision === "reject" ? "leave_rejected_by_approver" : "leave_approved_for_gate", targetCollection: "leave_requests", targetId: leaveId, details: { nextStatus, decision } });
  clearDashboardCache();
  return { status: nextStatus };
}
