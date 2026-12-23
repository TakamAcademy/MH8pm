# Firebase Setup, Staging & Production Deployment Guide

## 1. প্রয়োজনীয় Firebase সার্ভিস চালু করুন
Firebase Console (https://console.firebase.google.com) এ গিয়ে আলাদা দুটি প্রজেক্ট তৈরি করুন:
- **Staging:** `madrasa-erp-staging`
- **Production:** `madrasa-erp-prod`

উভয় প্রজেক্টে চালু করুন:
1. **Authentication** (Email/Password Provider)
2. **Cloud Firestore** (Production mode)
3. **Firebase Storage**
4. **Cloud Functions** (Blaze plan প্রয়োজন)
5. **Firebase Hosting**
6. **Firebase Cloud Messaging (FCM)**

## 2. Config বসান
`public/js/firebase-config.js`-এ Web App-এর public config বসান।
**কখনোই** Service Account Private Key বা `firebase-admin` credential frontend-এ রাখবেন না।

## 3. Cloud Functions ইনস্টল ও ডেপ্লয়
```bash
npm install -g firebase-tools
firebase login
cd functions && npm install && cd ..
firebase use --add madrasa-erp-staging
firebase deploy --only firestore:rules,firestore:indexes,storage:rules
firebase deploy --only functions
firebase deploy --only hosting
```

## 4. Secure Super Admin Initialization
1. প্রথম `super_admin` কেবল `bootstrapSuperAdmin` Cloud Function (trusted Admin SDK) দিয়ে তৈরি করুন।
2. প্রথম Super Admin তৈরি হওয়ার পর Bootstrap setup key/endpoint নিষ্ক্রিয় করুন।
3. কোনো default password বা hardcoded credential ব্যবহার করবেন না।

## 5. Production Deployment Checklist
- [ ] Staging-এ ৬টি প্যানেলের লগইন ও CRUD টেস্ট সম্পন্ন
- [ ] Firestore Rules ও Storage Rules Simulator টেস্ট পাস
- [ ] প্রথম Backup ও Test Restore সম্পন্ন
- [ ] `firebase use madrasa-erp-prod && firebase deploy`
