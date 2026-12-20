# arba-verify · تحقق من خصوصية arba

**AR —** هذا المستودع يحتوي على **كل ملفات JavaScript** التي تعمل في موقع arba (مجلد `site/`) وعلى بصماتها (`integrity.json`). كل الكود الذي يتعامل مع التشفير ومفاتيح المستخدمين موجود هنا ليراه ويدقّقه أي شخص. باقي الموقع (PHP وقاعدة البيانات والتصميم) غير منشور.

**EN —** This repository holds **every JavaScript file** the arba website runs (files named `assets__*.js` and `sw.js`; `assets__app.js` is the site's `assets/app.js`) and their SHA-256 fingerprints (`integrity.json`). All code that touches encryption and users' keys is here to be read and audited. The rest of the site (PHP, database, design) is not published.

## How to verify a site / كيف تتحقق
1. Open the verifier page: `https://YOUR-NAME.github.io/arba-verify/` (افتح صفحة التحقق).
2. Enter the site address and press **Verify**. (أدخل عنوان الموقع واضغط تحقق.)
3. Green = every script served by the site is byte-for-byte the public one, the login page has no inline script, and the CSP only allows the site's own files.
   Red = the site runs different code: **do not send private messages.**

Inside the site, **Messages → lock icon → "Verify the site code"** does the same check (it trusts the site's own page to run, so the standalone verifier above is the stronger check).

## Why you can trust this / لماذا يمكن الوثوق بهذا
- Private messages are encrypted in the browser with keys that never leave it; the server stores ciphertext only.
- The one way an operator could still read messages is by changing the scripts to steal keys. Here every script is public and fingerprinted, the CSP forbids any other script, and any change to the official list is a **visible, timestamped commit** in this repository's history.
- Honest limits: the operator also controls this repository, so for the highest assurance compare `integrity.json` with a copy held by an independent party (a mirror, an auditor, a fork), and repeat the check from different devices and networks.

## Publishing a new version (site owner) / نشر نسخة جديدة
```
python3 make_integrity.py /path/to/arba 7.4     # copies the scripts here and rewrites integrity.json
git add -A && git commit -m "arba 7.4" && git push
```
Upload the same files to the website at the same time. If the files on the site and the list on GitHub differ, the verifier shows red.
