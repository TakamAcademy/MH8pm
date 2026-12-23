/**
 * Append-Only Audit Log Service
 * Writes immutable records to `audit_logs`.
 * Security rules block any update or delete on `audit_logs`.
 */
import { collection, addDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { initFirebase } from "./firebase-init.js";

function safeSummary(details, fallback) {
  if (details == null) return fallback;
  try {
    return typeof details === "string" ? details : JSON.stringify(details);
  } catch {
    return fallback;
  }
}

export async function logAuditEvent(input, actionArg, collectionArg, entityIdArg, detailsArg) {
  const { db } = initFirebase();

  const isPositional = typeof actionArg === "string";
  const payload = isPositional
    ? {
        institutionId: input?.institutionId ?? null,
        actorUid: input?.uid ?? null,
        actorRole: input?.role ?? null,
        action: actionArg,
        entityCollection: collectionArg ?? null,
        entityId: entityIdArg ?? null,
        summary: safeSummary(detailsArg, actionArg),
        after: detailsArg ?? null,
      }
    : (input || {});

  const institutionId = payload.institutionId ?? null;
  const actorUid = payload.actorUid ?? null;
  const actorRole = payload.actorRole ?? null;
  const action = payload.action ?? "unknown_action";
  const entityCollection = payload.entityCollection ?? payload.targetCollection ?? null;
  const entityId = payload.entityId ?? payload.targetId ?? null;
  const summary = payload.summary ?? safeSummary(payload.details, action);
  const before = payload.before ?? null;
  const after = payload.after ?? payload.details ?? null;

  const ref = await addDoc(collection(db, "audit_logs"), {
    institutionId,
    actorUid,
    actorRole,
    action,
    entityCollection,
    entityId,
    targetCollection: entityCollection,
    targetId: entityId,
    summary,
    before,
    after,
    status: "logged",
    isDeleted: false,
    createdAt: serverTimestamp(),
    createdBy: actorUid,
    updatedAt: serverTimestamp(),
    updatedBy: actorUid,
  });
  return ref.id;
}

export const writeAuditLog = logAuditEvent;
