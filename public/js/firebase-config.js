/**
 * Firebase Web SDK Configuration (Public Client Config ONLY)
 */
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyALnlesp-ecjyK7OC7zQof8W7DJchb21sc",
  authDomain: "madrasa-live-fed21.firebaseapp.com",
  projectId: "madrasa-live-fed21",
  storageBucket: "madrasa-live-fed21.firebasestorage.app",
  messagingSenderId: "714317774681",
  appId: "1:714317774681:web:b0955b40de4f8c32311648",
};

export const USE_FIREBASE_EMULATOR = false;

export const DEFAULT_INSTITUTION_ID = "default_madrasa";

export function isFirebaseConfigured() {
  return (
    FIREBASE_CONFIG.projectId &&
    !FIREBASE_CONFIG.projectId.startsWith("YOUR_") &&
    FIREBASE_CONFIG.apiKey &&
    !FIREBASE_CONFIG.apiKey.startsWith("YOUR_")
  );
}
