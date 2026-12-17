# ☁️ সেটআপ ও GitHub গাইড — ধার খাতা (Loan & Repayment Tracker)

## ১. পুরানো Google Sheet আপডেট (সব পুরানো ডাটা রেখে)

আপনার যদি আগে থেকেই Google Sheet কানেক্ট করা থাকে, তাহলে নতুন শীট বানানোর দরকার নেই:

1. আপনার পুরানো **Google Sheet** খুলুন (`LoanData` ট্যাব যেখানে আছে)
2. মেনু থেকে যান: **Extensions → Apps Script**
3. পুরানো কোড মুছে নতুন **`google-apps-script.js`** কোড পেস্ট করে **Ctrl+S** দিয়ে সেভ করুন
4. উপরে **Deploy → Manage deployments → ✏️ (Edit)** আইকনে ক্লিক করে **Version → New version** সিলেক্ট করে **Deploy** দিন
   - *(অথবা **Deploy → New deployment → Web app** করুন এবং নতুন URL অ্যাপের **সেটআপ**-এ বসান)*
5. নতুন কোড নিজে থেকেই পুরানো `LoanData` শীটের ডান পাশে `Paid Amount`, `Remaining`, `Last Paid Date`, `Repayments JSON` কলাম যোগ করবে — **আগের কোনো রো ডিলিট হবে না**!

*(প্রথমবার সেটআপ করলে [sheets.new](https://sheets.new) থেকে নতুন Sheet খুলে ওপরের ৩–৪ ধাপ অনুসরণ করুন — `Execute as: Me`, `Who has access: Anyone`।)*

---

## ২. GitHub Pages দিয়ে অটো-আপডেট (যেকোনো ডিভাইস থেকে চালানোর জন্য)

এই ফোল্ডারটিকে GitHub রিপোজিটরিতে আপলোড করলে পিসি বন্ধ থাকলেও ফোন/পিসি সব জায়গা থেকে চলবে, এবং GitHub-এ কোনো আপডেট পুশ করলেই সব ডিভাইসে অটোমেটিক আপডেট হয়ে যাবে:

1. **[github.com/new](https://github.com/new)** এ গিয়ে একটি নতুন পাবলিক রিপোজিটরি তৈরি করুন (যেমন: `loan-tracker`)
2. এই ফোল্ডারে টার্মিনাল খুলে নিচের কমান্ডগুলো চালান:
   ```bash
   git add .
   git commit -m "Update loan tracker with repayment support"
   git branch -M main
   git remote add origin https://github.com/<আপনার-ইউজারনেম>/loan-tracker.git
   git push -u origin main
   ```
3. GitHub রিপোজিটরির **Settings → Pages** এ যান
4. **Source** থেকে `Deploy from a branch` সিলেক্ট করে **Branch: `main` / `/ (root)`** দিয়ে **Save** করুন
5. ১ মিনিট পর আপনার লাইভ লিংক তৈরি হবে:
   `https://<আপনার-ইউজারনেম>.github.io/loan-tracker/`

ভবিষ্যতে কোনো পরিবর্তন করলে শুধু `git add .`, `git commit -m "..."`, `git push` দিলেই ৩০–৬০ সেকেন্ডে সব ডিভাইসে আপডেট হয়ে যাবে!
