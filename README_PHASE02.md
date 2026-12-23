# Madrasah Management ERP — PHASE 02 Setup Guide

## Included Files
- `.firebaserc` — Firebase CLI project alias (placeholder)
- `firebase.json` — Hosting, Firestore, Storage, Functions & Emulator config
- `firestore.rules` — Multi-tenant RBAC rules covering all 39 collections
- `firestore.indexes.json` — Composite indexes for scoped queries
- `storage.rules` — Multi-tenant Storage rules with size & MIME checks
- `functions/package.json` & `functions/index.js` — Super Admin bootstrap, managed user creation, pending user approval, role/status updates, atomic financial payments & audit logs
- `public/js/firebase-config.js` — Separated public Web SDK config (placeholders only, NO secrets)
- `public/js/firebase-init.js` — Firebase Auth, Firestore (offline persistence), Storage & Functions initializer
- `public/js/schema-registry.js` — All 39 collections, base audit fields, relationships & soft-delete helpers
- `public/js/auth-service.js` — 6-panel RBAC auth service (self-registration -> `pending`, login/logout, Cloud Functions wrappers)
- `public/js/audit-service.js` — Append-only `audit_logs` writer
- `public/index.html` — Live verification shell for Auth & 6-panel RBAC

## Steps to Connect Your Real Firebase Project
1. Create a Firebase project at [Firebase Console](https://console.firebase.google.com/).
2. Enable **Authentication** (Email/Password), **Cloud Firestore**, **Firebase Storage**, **Cloud Functions** (Blaze plan for secrets/deploy), and **Firebase Hosting**.
3. Update `.firebaserc` with your real `projectId`.
4. Update `public/js/firebase-config.js` with your real Web App `firebaseConfig` and `DEFAULT_INSTITUTION_ID`.
5. Set the one-time Super Admin bootstrap secret:
   ```bash
   firebase functions:secrets:set BOOTSTRAP_SECRET
   ```
6. Install Functions dependencies and deploy rules/indexes/functions/hosting:
   ```bash
   cd functions && npm install && cd ..
   firebase deploy --only firestore:rules,firestore:indexes,storage,functions,hosting
   ```
7. Call `bootstrapSuperAdmin` once with your `BOOTSTRAP_SECRET` to create your institution and first Super Admin. After that, `system_bootstrap/lock` permanently locks bootstrap.

## Security Test Checklist (Run Against Emulator or Live Project)
- [ ] Self-registration creates `users/{uid}` with `status: "pending"` and cannot set `role: "admin"`.
- [ ] Pending user is blocked from accessing Firestore data and signed out on login attempt.
- [ ] Admin approves pending user via `approvePendingUser` → Custom Claims sync → user logs in cleanly.
- [ ] Teacher can only read/write assigned classes and cannot read `payments`/`expenses`/`salaries`.
- [ ] Guardian can only read linked students and published results.
- [ ] Accountant can record payment via `recordFinancialPayment` atomically (duplicate `idempotencyKey` blocked).
- [ ] Mushrif can manage `residential`, `rooms`, `meals` and approve `pending_mushref` leave requests.
- [ ] Gatekeeper can update `approved_for_gate -> exited -> returned` and write `gate_logs`/`visitors`.
- [ ] User from Institution A is denied access to any document belonging to Institution B.
- [ ] Nobody can update or delete documents in `audit_logs`.
