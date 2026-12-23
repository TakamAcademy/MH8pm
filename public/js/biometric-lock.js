/**
 * Device Biometric (Fingerprint / Face Lock) Quick-Unlock via WebAuthn
 * Works over HTTPS (GitHub Pages / Firebase Hosting) at zero cost.
 * Note: Acts as a local device quick-lock/unlock overlay for the active signed-in session.
 */
const BIO_CRED_KEY = "madrasa_erp_bio_cred_id";
const BIO_LOCKED_KEY = "madrasa_erp_bio_locked";

function b64ToBuf(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function bufToB64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export function isBiometricSupported() {
  return Boolean(window.PublicKeyCredential && navigator.credentials);
}

export function isBiometricEnabled() {
  return Boolean(localStorage.getItem(BIO_CRED_KEY));
}

export function isBiometricLocked() {
  return isBiometricEnabled() && sessionStorage.getItem(BIO_LOCKED_KEY) === "1";
}

export function markBiometricLocked(locked) {
  if (locked) sessionStorage.setItem(BIO_LOCKED_KEY, "1");
  else sessionStorage.removeItem(BIO_LOCKED_KEY);
}

export async function enableBiometricLock(userEmail = "admin@madrasa.org") {
  if (!isBiometricSupported()) {
    throw new Error("এই ডিভাইস বা ব্রাউজারে ফিঙ্গারপ্রিন্ট (WebAuthn) সাপোর্ট নেই।");
  }
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const userId = crypto.getRandomValues(new Uint8Array(16));
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: "মাদ্রাসা ম্যানেজমেন্ট ERP" },
      user: {
        id: userId,
        name: userEmail,
        displayName: userEmail,
      },
      pubKeyCredParams: [{ alg: -7, type: "public-key" }, { alg: -257, type: "public-key" }],
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        userVerification: "required",
      },
      timeout: 60000,
    },
  });
  localStorage.setItem(BIO_CRED_KEY, bufToB64(cred.rawId));
  markBiometricLocked(false);
  return true;
}

export async function disableBiometricLock() {
  localStorage.removeItem(BIO_CRED_KEY);
  markBiometricLocked(false);
}

export async function unlockWithBiometric() {
  const saved = localStorage.getItem(BIO_CRED_KEY);
  if (!saved) throw new Error("ফিঙ্গারপ্রিন্ট এখনো চালু করা হয়নি।");
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  await navigator.credentials.get({
    publicKey: {
      challenge,
      allowCredentials: [{ id: b64ToBuf(saved), type: "public-key" }],
      userVerification: "required",
      timeout: 60000,
    },
  });
  markBiometricLocked(false);
  return true;
}
