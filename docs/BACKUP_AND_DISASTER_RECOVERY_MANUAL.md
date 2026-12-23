# Backup & Disaster Recovery Manual

## 1. Backup Scope
- Cloud Firestore-এর সকল কালেকশন (Academic, Financial, Residential, Gate, Config, `audit_logs`, `published_versions`)
- Firebase Storage (শিক্ষার্থীর ছবি, রসিদ, সাপোর্টিং ডকুমেন্ট)
- Developer Mode JSON Blueprint Export

## 2. Scheduled & Manual Firestore Export (GCS Bucket)
```bash
# Manual Export (Blaze plan + IAM permissions required)
gcloud firestore export gs://YOUR_BACKUP_BUCKET/manual/$(date +%Y%m%d_%H%M%S)

# Storage Sync Backup
gsutil -m rsync -r gs://YOUR_PROJECT_ID.appspot.com gs://YOUR_BACKUP_BUCKET/storage/$(date +%Y%m%d)
```

## 3. Retention Policy
- **Daily Backup:** ৩০ দিন
- **Monthly Archive:** ১২ মাস
- **Financial & Audit Logs:** স্থায়ীভাবে অপরিবর্তনীয় (`allow delete: if false`)

## 4. Restore Procedure & Verification Test
```bash
# প্রথমে Staging প্রজেক্টে Restore টেস্ট করুন (Production-এ সরাসরি নয়)
gcloud config set project madrasa-erp-staging
gcloud firestore import gs://YOUR_BACKUP_BUCKET/manual/YYYYMMDD_HHMMSS
```
Restore শেষে যাচাই করুন:
1. `students`, `invoices`, `payments`, `audit_logs` ডকুমেন্ট সংখ্যা মিল আছে কি না।
2. লগইন ও রোল ক্লেইম ঠিকভাবে কাজ করছে কি না।
3. আর্থিক ব্যালেন্স ও ইনভয়েস বকেয়া মিল আছে কি না।
