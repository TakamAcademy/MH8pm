# মাদ্রাসা ম্যানেজমেন্ট ERP সিস্টেম (Phase 01–11)

সম্পূর্ণ Firebase-ভিত্তিক ৬-প্যানেল (Admin, Teacher, Accountant, Guardian, Mushrif, Gatekeeper) ও Super Admin-only Developer Mode (Visual System Builder) সহ Madrasah Management ERP System।

## দ্রুত শুরু (Quick Start)
1. `public/js/firebase-config.js`-এ আপনার Firebase Web App-এর আসল Configuration বসান (কোনো Service Account বা Admin SDK credential frontend-এ রাখবেন না)।
2. `.firebaserc`-এ `YOUR_FIREBASE_PROJECT_ID` পরিবর্তন করুন।
3. `cd functions && npm install && cd ..`
4. প্রথমে Emulator-এ পরীক্ষা করুন: `firebase emulators:start`
5. ডেপ্লয় করুন: `firebase deploy --only firestore:rules,firestore:indexes,storage:rules,functions,hosting`

## ডকুমেন্টেশন (`docs/`)
- `docs/FIREBASE_SETUP_AND_DEPLOYMENT_GUIDE.md`
- `docs/BACKUP_AND_DISASTER_RECOVERY_MANUAL.md`
- `docs/SECURITY_AUDIT_AND_QA_REPORT.md`
- `docs/USER_AND_DEVELOPER_MANUAL.md`
