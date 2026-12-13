# אפליקציית תוצאות – אליפות אתלטיקה קלה

Web App (PWA) להזנת תוצאות בזמן אמת, דירוג 1–2–3 לכל מקצה וסיכום נקודות לבתי ספר.
התוכנית המלאה: [PLAN.md](PLAN.md) · דף למשגיח: [docs/judge-guide.md](docs/judge-guide.md) · יום התחרות: [docs/event-day-runbook.md](docs/event-day-runbook.md)

## הרצה מקומית (בלי חשבון Firebase)

```powershell
npm install
npm run emulators        # חלון 1: Firestore + Auth מקומיים (דורש Java 21)
npm run dev              # חלון 2: http://127.0.0.1:5173
```

`.env.local` עם `VITE_USE_EMULATORS=true` (ברירת המחדל ב-`.env.example`).
חשבון מנהל מקומי: `node scripts/emulator-owner.mjs` (סיסמת הבדיקה כתובה בקובץ).
נתוני דוגמה: צרו תחרות ב-`/admin/manage` (15 בתי הספר נוספים לבד), ואז `node scripts/seed-demo.mjs`.

## מי יכול מה

| | כניסה | מותר |
|---|---|---|
| צוות שטח | שם + הקוד לשטח (ברירת מחדל `eilat`), בלי חשבון | להזין ולעדכן תוצאות, לסיים ולפתוח מקצה, ליצור גמר 60 מ' |
| מנהל | סיסמה בלבד ב-`/admin` | הכול: הגדרות, קוד, בתי ספר, נעילה, פרסום, ייצוא, יומן, מחיקה |
| הורים וקהל | בלי כניסה, `/board` | צפייה בלבד |

## בדיקות

```powershell
npm test                 # לוגיקת דירוג/ניקוד/פענוח
npm run test:rules       # חוקי האבטחה מול Emulator
npm run build            # בדיקת טיפוסים + בנייה
```

## העלאה לאוויר (פעם אחת)

1. ב-[Firebase Console](https://console.firebase.google.com): פרויקט חדש → Authentication: להפעיל **Anonymous** ו-**Email/Password** → Firestore: **Standard**, מיקום **me-west1 (Tel Aviv)** → Project settings → Add Web App, להעתיק את ה-config.
2. Authentication → Users → **Add user** פעמיים: `owner@athletics.local` ו-`owner2@athletics.local` (רזרבי), עם סיסמה שרק אתם יודעים (לפחות 6 תווים). להעתיק את ה-**User UID** של כל אחד.
3. למלא `.env.local`: `VITE_FB_API_KEY`, `VITE_FB_AUTH_DOMAIN`, `VITE_FB_PROJECT_ID`, `VITE_FB_APP_ID`, ו-`VITE_USE_EMULATORS=false`.
4. `.firebaserc`: להחליף את `demo-athletics` במזהה הפרויקט.
5. להריץ (עם שני ה-UID מסעיף 2):
   ```powershell
   npx firebase login
   node scripts/set-owners.mjs <UID> <UID-רזרבי>
   npm run deploy
   ```
6. הכתובת: `https://<project-id>.web.app`. ב-`/admin` מקלידים את הסיסמה, יוצרים תחרות (הקוד לשטח נקבע ל-`eilat`), ומדפיסים QR מהמסך "משגיחים".

החלפת סיסמת מנהל: Authentication → Users בקונסולה.

אין צורך בשרת אצלך ואין port forwarding: הכול רץ ב-Firebase (חינם, תוכנית Spark).

## הדגמה מהמחשב דרך מנהרה (בלי Firebase אמיתי)

לתצוגה בלבד, לא ליום התחרות: גרסת הפיתוח (Emulator) לא מאובטחת באמת.

```powershell
npm run demo:emulators   # נתונים נשמרים ב-.demo-data ונטענים בהפעלה הבאה
npm run demo:build
npm run demo:serve       # http://127.0.0.1:4173, מעביר את התעבורה ל-Emulator
& "C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --no-autoupdate --url http://127.0.0.1:4173
```

הכתובת `https://....trycloudflare.com` מודפסת בפלט של cloudflared ומשתנה בכל הפעלה. המחשב צריך להישאר דלוק ומחובר.

## מבנה

- `src/domain` – לוגיקה טהורה (פענוח קלט, דירוג, קפיצה לגובה, ניקוד, עלייה לגמר, רשימות זינוק, יומן) + `tests/domain`
- `src/data/schedule.seed.ts` – 37 המקצים מלוח הזמנים
- `src/firebase` – חיבור, הרשאות, כתיבה ברמת שדה, outbox לזיהוי כתיבות שנדחו
- `src/features` – join / judge / admin / board
- `firestore.rules` + `tests/rules` – הרשאות
