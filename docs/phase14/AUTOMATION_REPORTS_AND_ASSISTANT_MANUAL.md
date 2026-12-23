# PHASE 14 — Advanced Automation, Smart Reports & Rule-Based ERP Assistant Manual

## ১. Automation Engine ব্যবহারের নিয়ম
- **প্রবেশপথ:** Admin Panel → `Automation & ERP Assistant` → `Automation Engine` ট্যাব।
- কেবল অনুমোদিত `AUTOMATION_TEMPLATES` তালিকা থেকে Rule তৈরি করা যায় (Student, Attendance, Accounting, Residential, Examination)।
- **Duplicate Prevention:** প্রতিটি execution-এ `automationId + triggerEvent + dateBucket + entityId` দিয়ে একটি `idempotencyKey` তৈরি হয়। একই দিনে একই ইভেন্ট দ্বিতীয়বার চললে Cloud Function `duplicate_skipped` ফেরত দেয়।
- **নিরাপত্তা সীমা:** কোনো Automation নিজে থেকে অর্থ স্থানান্তর, Payment Success নিশ্চিতকরণ বা Admin অনুমোদন ছাড়া Result Publish করতে পারে না।

## ২. Automation Monitoring
- মোট/সক্রিয় Automation, সফল, ব্যর্থ ও Pending Job সংখ্যা রিয়েল-টাইম Firestore `automation_executions` এবং `automation_errors` থেকে আসে।
- ব্যর্থ কাজের জন্য **Retry** বাটন ব্যবহার করে পুনরায় `runAutomationJob` কল করা যায় এবং প্রতিটি চেষ্টার অডিট লগ সংরক্ষিত থাকে।

## ৩. Smart Report Builder
- তারিখ, শ্রেণি, শাখা, শিক্ষার্থী, শিক্ষক, মডিউল ও ডেটা ফিল্ড নির্বাচন করে বাস্তব Firestore রিপোর্ট তৈরি করা যায়।
- **RBAC:** প্রতিটি মডিউল কেবল অনুমোদিত Role-এর জন্য উন্মুক্ত (যেমন: আর্থিক মডিউল কেবল Admin/Accountant)।
- **Export:** UTF-8 BOM সহ `Excel/CSV` (বাংলা সঠিকভাবে খুলবে) এবং ব্রাউজার `Print / PDF`।

## ৪. Smart Analytics Dashboard
- Academic, Financial এবং Residential পরিসংখ্যান সরাসরি Firestore কালেকশন থেকে গণনা করা হয়। কোনো Fake বা Placeholder সংখ্যা দেখানো হয় না।

## ৫. Rule-Based ERP Assistant
- এটি একটি **Rule-based Read-Only ERP Assistant** (কোনো বাহ্যিক AI API সংযুক্ত নয় এবং ফ্রন্টএন্ডে কোনো API Key রাখা হয়নি)।
- Assistant নিজে থেকে কোনো পেমেন্ট, ছুটি অনুমোদন, ফলাফল প্রকাশ বা রোল পরিবর্তন করে না।
