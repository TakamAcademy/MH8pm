/**
 * Firebase SDK Initialization (ES Modules — CDN v10.14.1)
 * Connects Auth, Firestore (offline persistence), Storage, and Cloud Functions.
 */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  connectAuthEmulator,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  connectFirestoreEmulator,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import {
  getStorage,
  connectStorageEmulator,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";
import {
  getFunctions,
  connectFunctionsEmulator,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js";

import {
  FIREBASE_CONFIG,
  USE_FIREBASE_EMULATOR,
  isFirebaseConfigured,
} from "./firebase-config.js";

export let app = null;
export let auth = null;
export let db = null;
export let storage = null;
export let functions = null;

export function initFirebase() {
  if (!isFirebaseConfigured()) {
    throw new Error(
      "Firebase config placeholder detected. Fill public/js/firebase-config.js with your real Firebase project credentials before running live operations."
    );
  }

  if (app) {
    return { app, auth, db, storage, functions };
  }

  app = initializeApp(FIREBASE_CONFIG);
  auth = getAuth(app);

  try {
    db = initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    db = getFirestore(app);
  }

  storage = getStorage(app);
  functions = getFunctions(app);

  if (USE_FIREBASE_EMULATOR) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
    connectStorageEmulator(storage, "127.0.0.1", 9199);
    connectFunctionsEmulator(functions, "127.0.0.1", 5001);
  }

  return { app, auth, db, storage, functions };
}
