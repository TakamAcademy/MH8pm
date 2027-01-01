/**
 * Role-Based Authentication Service (10 Panels)
 * Supports:
 *  A. Admin-created accounts (Cloud Functions)
 *  B. Self-registration (always starts as status: 'pending', role: 'guardian')
 */
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  doc,
  setDoc,
  getDoc,
  updateDoc,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js";

import { initFirebase } from "./firebase-init.js";
import { DEFAULT_INSTITUTION_ID } from "./firebase-config.js";

export const ALLOWED_PANELS = Object.freeze([
  { key: "developer", labelBn: "ডেভেলপার প্যানেল", roles: ["developer", "super_admin"] },
  { key: "president", labelBn: "সভাপতি প্যানেল", roles: ["developer", "super_admin", "president"] },
  { key: "secretary", labelBn: "সাধারণ সম্পাদক প্যানেল", roles: ["developer", "super_admin", "secretary"] },
  { key: "treasurer", labelBn: "কোষাধ্যক্ষ প্যানেল", roles: ["developer", "super_admin", "treasurer"] },
  { key: "admin", labelBn: "অ্যাডমিন প্যানেল", roles: ["developer", "super_admin", "admin"] },
  { key: "teacher", labelBn: "শিক্ষক প্যানেল", roles: ["developer", "super_admin", "admin", "teacher"] },
  { key: "accountant", labelBn: "হিসাবরক্ষক প্যানেল", roles: ["developer", "super_admin", "admin", "accountant"] },
  { key: "guardian", labelBn: "অভিভাবক প্যানেল", roles: ["developer", "super_admin", "admin", "guardian"] },
  { key: "mushref", labelBn: "মুশরেফ প্যানেল", roles: ["developer", "super_admin", "admin", "mushref"] },
  { key: "gatekeeper", labelBn: "গেট পাস প্যানেল", roles: ["developer", "super_admin", "admin", "gatekeeper"] },
]);

/**
 * Self Registration — ALWAYS creates account in `pending` state.
 * Users cannot assign themselves admin role or active status.
 */
export async function selfRegister({ email, password, displayName, phone = "", institutionId = DEFAULT_INSTITUTION_ID }) {
  const { auth, db } = initFirebase();
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  const uid = cred.user.uid;

  await setDoc(doc(db, "users", uid), {
    uid,
    email,
    displayName,
    phone,
    role: "guardian", // Fixed low-privilege default until Admin approves
    institutionId,
    assignedClassIds: [],
    linkedStudentIds: [],
    status: "pending",
    isDeleted: false,
    createdAt: serverTimestamp(),
    createdBy: uid,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  });

  // Immediately sign out pending user until Admin approves
  await signOut(auth);
  return { uid, status: "pending", message: "Registration submitted. Waiting for Admin approval." };
}

/**
 * Standard Email/Password Login with claim + Firestore profile verification.
 */
export async function loginWithEmail(email, password) {
  const { auth, db } = initFirebase();
  const cred = await signInWithEmailAndPassword(auth, email, password);
  const tokenResult = await cred.user.getIdTokenResult(true);
  const profileSnap = await getDoc(doc(db, "users", cred.user.uid));
  const profile = profileSnap.exists() ? profileSnap.data() : null;

  const status = tokenResult.claims.accountStatus || profile?.status || "pending";
  if (status !== "active") {
    await signOut(auth);
    throw new Error(`Account is currently '${status}'. Contact Admin for activation.`);
  }

  return {
    uid: cred.user.uid,
    email: cred.user.email,
    role: tokenResult.claims.role || profile?.role,
    institutionId: tokenResult.claims.institutionId || profile?.institutionId,
    assignedClassIds: tokenResult.claims.assignedClassIds || profile?.assignedClassIds || [],
    linkedStudentIds: tokenResult.claims.linkedStudentIds || profile?.linkedStudentIds || [],
    profile,
  };
}

export async function logoutUser() {
  const { auth } = initFirebase();
  await signOut(auth);
}

export async function requestPasswordReset(email) {
  const { auth } = initFirebase();
  await sendPasswordResetEmail(auth, email);
}

export function canAccessPanel(userRole, panelKey) {
  const panel = ALLOWED_PANELS.find((p) => p.key === panelKey);
  return Boolean(panel && panel.roles.includes(userRole));
}

export function watchAuthSession(callback) {
  const { auth, db } = initFirebase();
  return onAuthStateChanged(auth, async (user) => {
    if (!user) {
      callback(null);
      return;
    }
    const tokenResult = await user.getIdTokenResult();
    let profile = null;
    try {
      const profileSnap = await getDoc(doc(db, "users", user.uid));
      profile = profileSnap.exists() ? profileSnap.data() : null;
    } catch { /* ignore */ }

    callback({
      uid: user.uid,
      email: user.email,
      role: tokenResult.claims.role || profile?.role || null,
      institutionId: tokenResult.claims.institutionId || profile?.institutionId || null,
      accountStatus: tokenResult.claims.accountStatus || profile?.status || "pending",
      assignedClassIds: tokenResult.claims.assignedClassIds || profile?.assignedClassIds || [],
      linkedStudentIds: tokenResult.claims.linkedStudentIds || profile?.linkedStudentIds || [],
      profile,
    });
  });
}

// =========================================================================
// Admin Callable Cloud Functions (Server-Side Verified)
// =========================================================================
export async function adminCreateUser(payload) {
  const { functions } = initFirebase();
  const fn = httpsCallable(functions, "createManagedUser");
  const res = await fn(payload);
  return res.data;
}

export async function adminApprovePendingUser(payload) {
  const { functions, db, auth } = initFirebase();
  try {
    const fn = httpsCallable(functions, "approvePendingUser");
    const res = await fn(payload);
    return res.data;
  } catch {
    // Spark-plan fallback: direct Firestore update (secured by firestore.rules.spark)
    const ref = doc(db, "users", payload.targetUid);
    const updates = {
      status: "active",
      role: payload.role || "guardian",
      institutionId: payload.institutionId || DEFAULT_INSTITUTION_ID,
      updatedAt: serverTimestamp(),
      updatedBy: auth.currentUser?.uid || "admin",
    };
    if (Array.isArray(payload.linkedStudentIds)) {
      updates.linkedStudentIds = payload.linkedStudentIds;
    }
    await updateDoc(ref, updates);
    return { ok: true, mode: "firestore_fallback" };
  }
}

export async function adminUpdateUserRoleAndStatus(payload) {
  const { functions, db, auth } = initFirebase();
  try {
    const fn = httpsCallable(functions, "updateUserRoleAndStatus");
    const res = await fn(payload);
    return res.data;
  } catch {
    // Spark-plan fallback: direct Firestore update (secured by firestore.rules.spark)
    const ref = doc(db, "users", payload.targetUid);
    const updates = {
      updatedAt: serverTimestamp(),
      updatedBy: auth.currentUser?.uid || "admin",
    };
    if (payload.status) updates.status = payload.status;
    if (payload.role) updates.role = payload.role;
    if (Array.isArray(payload.linkedStudentIds)) updates.linkedStudentIds = payload.linkedStudentIds;
    if (Array.isArray(payload.assignedClassIds)) updates.assignedClassIds = payload.assignedClassIds;
    await updateDoc(ref, updates);
    return { ok: true, mode: "firestore_fallback" };
  }
}

export async function callBootstrapSuperAdmin(payload) {
  const { functions } = initFirebase();
  const fn = httpsCallable(functions, "bootstrapSuperAdmin");
  const res = await fn(payload);
  return res.data;
}

export const sendPasswordReset = requestPasswordReset;


/**
 * Convert the currently signed-in legacy Super Admin account into Developer.
 * Cloud Function validates the caller's existing token and profile.
 */
export async function migrateLegacySuperAdminToDeveloper() {
  const { functions } = initFirebase();
  const fn = httpsCallable(functions, "migrateSuperAdminToDeveloper");
  const res = await fn({});
  return res.data;
}
