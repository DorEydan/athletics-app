# אפליקציית תוצאות – אליפות אתלטיקה קלה

Web App (PWA) להזנת תוצאות בזמן אמת, דירוג 1–2–3 לכל מקצה וסיכום נקודות לבתי ספר.
התוכנית המלאה: [PLAN.md](PLAN.md) · דף למשגיח: [docs/judge-guide.md](docs/judge-guide.md) · יום התחרות: [docs/event-day-runbook.md](docs/event-day-runbook.md)

## הרצה מקומית (בלי חשבון Firebase)

```powershell
npm install
npm run emulators        # חלון 1: Firestore + Auth מקומיים (דורש Java 21)
npm run dev              # חלון 2: http://127.0.0.1:5173
```

`.env.local` עם `VITE_USE_EMULATORS=true` (ברירת המחדל ב-`.env.example`). כניסת מנהל במצב הזה היא בלחיצה, בלי Google.
נתוני דוגמה: צור תחרות ב-`/admin/manage`, הוסף בתי ספר ב-`/admin/setup`, ואז `node scripts/seed-demo.mjs`.

## בדיקות

```powershell
npm test                 # לוגיקת דירוג/ניקוד/פענוח (83 בדיקות)
npm run test:rules       # חוקי האבטחה מול Emulator (23 בדיקות)
npm run build            # בדיקת טיפוסים + בנייה
```

## העלאה לאוויר (פעם אחת)

1. ב-[Firebase Console](https://console.firebase.google.com): פרויקט חדש → Authentication: להפעיל **Anonymous** ו-**Google** → Firestore: **Standard**, מיקום **me-west1 (Tel Aviv)** → Project settings → Add Web App, להעתיק את ה-config.
2. למלא `.env.local`: `VITE_FB_API_KEY`, `VITE_FB_AUTH_DOMAIN`, `VITE_FB_PROJECT_ID`, `VITE_FB_APP_ID`, `VITE_ADMIN_EMAILS` (מיילים של המנהלים), ו-`VITE_USE_EMULATORS=false`.
3. `.firebaserc`: להחליף את `demo-athletics` במזהה הפרויקט.
4. ```powershell
   npx firebase login
   node scripts/set-admins.mjs
   npm run deploy
   ```
5. הכתובת: `https://<project-id>.web.app`. נכנסים ל-`/admin`, יוצרים תחרות, מוסיפים בתי ספר, מדפיסים QR.

אין צורך בשרת אצלך ואין port forwarding: הכול רץ ב-Firebase (חינם, תוכנית Spark).

## מבנה

- `src/domain` – לוגיקה טהורה (פענוח קלט, דירוג, ניקוד, עלייה לגמר) + `tests/domain`
- `src/data/schedule.seed.ts` – 37 המקצים מלוח הזמנים
- `src/firebase` – חיבור, הרשאות, כתיבה ברמת שדה, outbox לזיהוי כתיבות שנדחו
- `src/features` – join / judge / admin / board
- `firestore.rules` + `tests/rules` – הרשאות
