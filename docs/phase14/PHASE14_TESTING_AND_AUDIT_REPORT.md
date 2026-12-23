# PHASE 14 — Static Verification & Pending Live Testing Report

## স্ট্যাটিক ও সিনট্যাক্স যাচাই (সম্পন্ন)
- `public/js/intelligence/automation.service.js`: অনুমোদিত 40টি Automation Template (Student 10, Attendance 7, Accounting 8, Residential 7, Examination 8), RBAC-guarded Smart Report Builder, বাস্তব Firestore Analytics, ও Rule-based ERP Assistant।
- `public/js/intelligence/intelligence-ui.js`: 5-ট্যাব রেসপন্সিভ UI (Automation Engine, Monitoring, Smart Report Builder, Smart Analytics, ERP Assistant)।
- `functions/index.js`: মাত্র 2টি নতুন cost-controlled Cloud Function (`runAutomationJob` ও `scheduledDailyAutomationSweep`), `ALLOWED_SAFE_ACTIONS` allowlist ও transaction-based idempotency সহ।
- `firestore.rules`: নতুন 5টি কালেকশনে (`automations`, `automation_executions`, `automation_errors`, `saved_reports`, `assistant_query_logs`) কঠোর RBAC এবং `delete: if false`।
- `public/service-worker.js`: `CACHE_VERSION` আপগ্রেড করে `madrasa-erp-shell-v1.1.0` করা হয়েছে।

## লাইভ Firebase ও বাস্তব ব্রাউজার পরীক্ষা (Pending)
স্যান্ডবক্স পরিবেশে লাইভ Firebase প্রজেক্ট বা ইন্টারনেট সংযোগ না থাকায় নিচের পরীক্ষাগুলো লাইভ ডিপ্লয়মেন্টের পর করতে হবে:
- Firebase Emulator / Production-এ Event ও Scheduled Automation ট্রিগার এবং Duplicate Prevention টেস্ট
- `runAutomationJob` Cloud Function ও Retry Mechanism-এর লাইভ পরীক্ষা
- বাস্তব ডেটাসেটে Smart Report Builder, PDF Print ও Excel/CSV বাংলা ফন্ট এক্সপোর্ট টেস্ট
- প্রতিটি Role দিয়ে (Guardian, Accountant, Teacher, Mushrif, Gatekeeper, Admin) ERP Assistant permission isolation পরীক্ষা
- মোবাইল ও ট্যাবলেট ব্রাউজারে চূড়ান্ত UI/UX পরীক্ষা
