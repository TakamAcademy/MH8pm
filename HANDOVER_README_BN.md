# Madrasah Management System — Final Handover Guide (বাংলা)

## ১. লোকাল কম্পিউটারে এখনই চালু করার নিয়ম
এই ZIP ফাইলটি আনজিপ (Extract) করে আপনার কম্পিউটারের টার্মিনালে নিচের যেকোনো একটি চালান:

- **Linux / macOS:**
  ```bash
  chmod +x START_LOCAL_PREVIEW.sh
  ./START_LOCAL_PREVIEW.sh
  ```
- **Windows / Python 3:**
  ```bash
  cd public
  python -m http.server 8080
  ```
তারপর ব্রাউজারে খুলুন: `http://localhost:8080`

> **গুরুত্বপূর্ণ:** লাইভ ডেটাবেস সংযোগের আগে `public/js/firebase-config.js` ফাইলে আপনার Firebase প্রজেক্টের Web App কনফিগারেশন কী (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`) বসাতে হবে। কোনো Admin Service Account Private Key কখনোই ফ্রন্টএন্ডে রাখবেন না।

## ২. Firebase-এ সম্পূর্ণ ডিপ্লয় করার নিয়ম
```bash
chmod +x DEPLOY_TO_FIREBASE.sh
./DEPLOY_TO_FIREBASE.sh <YOUR_FIREBASE_PROJECT_ID>
```
এটি পর্যায়ক্রমে Deploy করবে:
1. `firestore.rules`
2. `firestore.indexes.json`
3. `storage.rules`
4. `functions/` (8টি Cloud Functions)
5. `public/` (Firebase Hosting ও PWA)

## ৩. ছয়টি প্যানেলের Test Account তৈরির নিয়ম
প্রথমবার **Super Admin Bootstrap** করার পর Admin Panel → **ব্যবহারকারী ও রোল** থেকে আলাদা আলাদা টেস্ট অ্যাকাউন্ট তৈরি করুন (Test ও Production ডেটা আলাদা Firebase Project-এ রাখুন):
1. `developer` → Developer Panel; `super_admin` (legacy) / `admin` → Admin Panel (সব মডিউল, Developer Mode, Operations, Automation & ERP Assistant)
2. `teacher` → Teacher Panel (13 মডিউল)
3. `accountant` → Accountant Panel (13 মডিউল — ফি, আয়-ব্যয়, বেতন, দান)
4. `guardian` → Guardian Panel (15 মডিউল — কেবল যাচাইকৃত `linkedStudentIds`)
5. `mushref` → Mushrif Panel (14 মডিউল — আবাসিক, রুম, খাবার, স্বাস্থ্য)
6. `gatekeeper` → Gatekeeper Panel (14 মডিউল — Entry/Exit, ভিজিটর, ছুটি যাচাই)

**Self Registration পরীক্ষা:** লগইন স্ক্রিন থেকে নতুন অ্যাকাউন্ট নিবন্ধন করলে সেটি `pending` অবস্থায় থাকবে; Admin অনুমোদন (`approvePendingUser`) করার পরই সক্রিয় হবে।

## ৪. Full Cloud Backup ও Restore (Test Environment)
```bash
# Backup (Live Firestore)
gcloud firestore export gs://<YOUR_BACKUP_BUCKET>/backup-$(date +%Y%m%d)

# Restore (আলাদা Test Project-এ)
gcloud config set project <YOUR_TEST_PROJECT_ID>
gcloud firestore import gs://<YOUR_BACKUP_BUCKET>/backup-<DATE>
```
Restore শেষ হলে Test Project-এ Login করে Student, Attendance, Financial Records (`transactions`/`fee_records`), Leave Requests এবং User/Role ডেটার অখণ্ডতা (Data Integrity) যাচাই করুন।
