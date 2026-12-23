# GitHub Pages-এ সহজে ডিপ্লয় করার নিয়ম (বাংলা)

এই প্রজেক্টটি **GitHub Pages**-এ সাব-পাথ (`https://USERNAME.github.io/REPO/`) হিসেবে চালানোর জন্য প্রস্তুত করা হয়েছে:
- `public/index.html`, `public/manifest.json`, `public/service-worker.js`, ও `public/js/pwa-manager.js`-এর সব `/...` পাথকে `./...` রিলেটিভ পাথে পরিবর্তন করা হয়েছে।
- `.github/workflows/deploy-pages.yml` যুক্ত করা হয়েছে, যা `main` বা `master` ব্রাঞ্চে কোড পুশ করলেই স্বয়ংক্রিয়ভাবে `public/` ফোল্ডারটি লাইভ করে দেবে।
- Firebase-এর সব ফাইল (`firebase.json`, `firestore.rules`, `storage.rules`, `functions/`) আগের মতোই অক্ষত রাখা হয়েছে।

## মোবাইল থেকে চালু করার ধাপ
1. GitHub-এ একটি নতুন রিপোজিটরি তৈরি করুন (যেমন: `madrasa-erp`)।
   - *ফ্রি অ্যাকাউন্টে GitHub Pages ব্যবহার করতে রিপোজিটরি **Public** রাখতে হয়।*
2. ZIP ফাইলটি আনজিপ করে রিপোজিটরিতে সব ফাইল আপলোড করুন (বা Git দিয়ে push করুন)।
3. রিপোজিটরির **Settings → Pages** অপশনে যান।
4. **Build and deployment → Source**-এ গিয়ে **GitHub Actions** সিলেক্ট করুন।
5. এরপর **Actions** ট্যাবে গিয়ে `Deploy Madrasah ERP to GitHub Pages` ওয়ার্কফ্লোটি শেষ হওয়া পর্যন্ত (প্রায় ১ মিনিট) অপেক্ষা করুন।
6. শেষ হলেই আপনার লাইভ লিংক তৈরি হবে: `https://YOUR_USERNAME.github.io/madrasa-erp/`

## গুরুত্বপূর্ণ নোট
- **GitHub Pages শুধু ফ্রন্টএন্ড (ডিজাইন, UI, লগইন স্ক্রিন)** দেখাবে।
- লাইভ লগইন, ডেটাবেস সেভ, ও Cloud Functions ব্যবহারের জন্য `public/js/firebase-config.js`-এ আপনার আসল Firebase Web App কী বসাতে হবে এবং ডেটাবেস/ফাংশনগুলো পরে Firebase-এ ডিপ্লয় করতে হবে।
