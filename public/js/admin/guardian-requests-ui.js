/**
 * Admin Panel — Guardian Student Link Request Approval View
 * Reads `workflows` where type == "guardian_student_link_request"
 * Allows Admin to Approve (links student ID into guardian's `users.linkedStudentIds`) or Reject.
 */
import {
  collection,
  doc,
  getDoc,
  getDocs,
  updateDoc,
  query,
  where,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { initFirebase } from "../firebase-init.js";
import { logAuditEvent } from "../audit-service.js";
import { showToast } from "./admin-ui.js";
import { adminUpdateUserRoleAndStatus } from "../auth-service.js";

function esc(v) {
  return String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function statusBadge(status) {
  if (status === "approved") return `<span style="padding:3px 8px;border-radius:12px;background:#e6f4ea;color:#137333;font-size:12px;font-weight:600;">অনুমোদিত</span>`;
  if (status === "rejected") return `<span style="padding:3px 8px;border-radius:12px;background:#fce8e6;color:#c5221f;font-size:12px;font-weight:600;">বাতিল</span>`;
  return `<span style="padding:3px 8px;border-radius:12px;background:#fef7e0;color:#b06000;font-size:12px;font-weight:600;">অপেক্ষমান</span>`;
}

async function resolveStudentMatches(db, institutionId, code) {
  const cleanCode = String(code || "").trim();
  if (!cleanCode) return [];

  // 1. Try direct Firestore Document ID (exact & unique)
  const directSnap = await getDoc(doc(db, "students", cleanCode));
  if (directSnap.exists() && directSnap.data()?.institutionId === institutionId) {
    return [{ id: directSnap.id, ...directSnap.data() }];
  }

  // 2. Search within institution's students: prioritize unique ID/code fields before roll
  const snap = await getDocs(
    query(collection(db, "students"), where("institutionId", "==", institutionId))
  );
  const allStudents = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((s) => s.status !== "deleted" && s.isDeleted !== true);

  const codeMatches = allStudents.filter((s) =>
    [s.studentCode, s.studentId, s.admissionNo].some((v) => String(v ?? "").trim() === cleanCode)
  );
  if (codeMatches.length) return codeMatches;

  return allStudents.filter((s) =>
    [s.rollNo, s.roll].some((v) => String(v ?? "").trim() === cleanCode)
  );
}

export async function renderGuardianRequestsView(container, session) {
  const { db } = initFirebase();
  const institutionId = session?.institutionId;
  if (!institutionId) {
    container.innerHTML = `<div class="state-box">প্রতিষ্ঠান আইডি পাওয়া যায়নি।</div>`;
    return;
  }

  container.innerHTML = `<div class="state-box">অভিভাবকদের আবেদন লোড হচ্ছে...</div>`;

  const q = query(
    collection(db, "workflows"),
    where("institutionId", "==", institutionId)
  );
  const snap = await getDocs(q);
  const rows = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((r) => r.type === "guardian_student_link_request")
    .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));

  const pendingCount = rows.filter((r) => r.status === "pending_admin").length;

  container.innerHTML = `
    <div class="page-head">
      <div>
        <h1>অভিভাবকের সন্তান লিঙ্ক আবেদন</h1>
        <p>মোট আবেদন: <strong>${rows.length}</strong>টি • অপেক্ষমান: <strong>${pendingCount}</strong>টি</p>
      </div>
    </div>

    <div class="section-card">
      ${
        rows.length
          ? `<div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>অভিভাবক UID</th>
                    <th>শিক্ষার্থীর ID / রোল</th>
                    <th>সম্পর্ক</th>
                    <th>অতিরিক্ত তথ্য</th>
                    <th>স্ট্যাটাস</th>
                    <th>অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody>
                  ${rows
                    .map(
                      (r) => `
                    <tr>
                      <td><code>${esc(r.requesterUid || "-")}</code></td>
                      <td><strong>${esc(r.requestedStudentCode || "-")}</strong></td>
                      <td>${esc(r.relationship || "অভিভাবক")}</td>
                      <td>${esc(r.note || "-")}</td>
                      <td>${statusBadge(r.status)}</td>
                      <td>
                        ${
                          r.status === "pending_admin"
                            ? `<button type="button" data-action="approve" data-id="${esc(r.id)}" data-uid="${esc(r.requesterUid)}" data-code="${esc(r.requestedStudentCode)}" style="padding:5px 10px;background:#0b6e4f;color:#fff;border:none;border-radius:6px;cursor:pointer;margin-right:6px;">Approve</button>
                               <button type="button" data-action="reject" data-id="${esc(r.id)}" data-uid="${esc(r.requesterUid)}" data-code="${esc(r.requestedStudentCode)}" style="padding:5px 10px;background:#c5221f;color:#fff;border:none;border-radius:6px;cursor:pointer;">Reject</button>`
                            : `<span style="color:#667;font-size:12px;">সম্পন্ন</span>`
                        }
                      </td>
                    </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>`
          : `<div class="state-box">এখনো কোনো অভিভাবকের আবেদন আসেনি।</div>`
      }
    </div>
  `;

  container.querySelectorAll("button[data-action]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const action = btn.dataset.action;
      const reqId = btn.dataset.id;
      const requesterUid = btn.dataset.uid;
      const studentCode = btn.dataset.code;

      btn.disabled = true;
      try {
        if (action === "approve") {
          const matches = await resolveStudentMatches(db, institutionId, studentCode);
          if (!matches.length) {
            showToast(`"${studentCode}" আইডির কোনো শিক্ষার্থী students কালেকশনে পাওয়া যায়নি।`, "error");
            btn.disabled = false;
            return;
          }
          if (matches.length > 1) {
            const names = matches
              .slice(0, 4)
              .map((m) => `${m.name || m.nameBn || m.nameEn || m.id} (শ্রেণি: ${m.className || m.classId || "-"})`)
              .join(", ");
            showToast(`"${studentCode}" দিয়ে একাধিক শিক্ষার্থী (${matches.length} জন) পাওয়া গেছে: ${names}। ভুল লিংক এড়াতে "ব্যবহারকারী ও রোল → সন্তান লিংক" থেকে সঠিক শিক্ষার্থী সিলেক্ট করুন।`, "error");
            btn.disabled = false;
            return;
          }
          const matchedStudentId = matches[0].id;

          const userSnap = await getDoc(doc(db, "users", requesterUid));
          const existingLinked = userSnap.exists() && Array.isArray(userSnap.data().linkedStudentIds)
            ? userSnap.data().linkedStudentIds
            : [];
          const nextLinkedIds = [...new Set([...existingLinked, matchedStudentId])];

          await adminUpdateUserRoleAndStatus({
            targetUid: requesterUid,
            institutionId,
            linkedStudentIds: nextLinkedIds,
          });

          await updateDoc(doc(db, "workflows", reqId), {
            status: "approved",
            linkedStudentId: matchedStudentId,
            approvedAt: serverTimestamp(),
            approvedBy: session.uid,
            updatedAt: serverTimestamp(),
            updatedBy: session.uid,
          });

          await logAuditEvent({
            institutionId,
            actorUid: session.uid,
            actorRole: session.role || "admin",
            action: "guardian_student_link_approved",
            entityCollection: "workflows",
            entityId: reqId,
            summary: `Approved link: guardian ${requesterUid} -> student ${matchedStudentId}`,
          }).catch(() => {});

          showToast("আবেদন অনুমোদিত হয়েছে এবং সন্তান যুক্ত করা হয়েছে!");
        } else {
          await updateDoc(doc(db, "workflows", reqId), {
            status: "rejected",
            rejectedAt: serverTimestamp(),
            rejectedBy: session.uid,
            updatedAt: serverTimestamp(),
            updatedBy: session.uid,
          });

          await logAuditEvent({
            institutionId,
            actorUid: session.uid,
            actorRole: session.role || "admin",
            action: "guardian_student_link_rejected",
            entityCollection: "workflows",
            entityId: reqId,
            summary: `Rejected link request for ${studentCode} by ${requesterUid}`,
          }).catch(() => {});

          showToast("আবেদন বাতিল করা হয়েছে।");
        }

        await renderGuardianRequestsView(container, session);
      } catch (err) {
        showToast(err.message || "অ্যাকশন সম্পন্ন করা যায়নি।", "error");
        btn.disabled = false;
      }
    });
  });
}