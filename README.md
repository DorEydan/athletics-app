# אפליקציית תוצאות – אליפות אתלטיקה קלה

Web App (PWA) להזנת תוצאות בזמן אמת, דירוג 1–2–3 לכל מקצה וסיכום נקודות לבתי ספר.
התוכנית המלאה: [PLAN.md](PLAN.md) · דף לשופט: [docs/judge-guide.md](docs/judge-guide.md) · יום התחרות: [docs/event-day-runbook.md](docs/event-day-runbook.md)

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
| שופט | שם + הקוד לשטח (אקראי, נקבע במסך "שופטים"), בלי חשבון | להזין ולעדכן תוצאות, לסיים ולפתוח מקצה, ליצור גמר 60 מ' |
| מנהל | סיסמה בלבד ב-`/admin` | הכול: הגדרות, קוד, בתי ספר, נעילה, פרסום, ייצוא, יומן, מחיקה |
| הורים וקהל | בלי כניסה, `/board` | צפייה בלבד |

## בדיקות

```powershell
npm test                 # לוגיקת דירוג/ניקוד/פענוח
npm run test:rules       # חוקי האבטחה מול Emulator
npm run build            # בדיקת טיפוסים + בנייה
```

## האתר באוויר

https://eilat-athletics.web.app (פרויקט Firebase: `eilat-athletics`, מסד נתונים `me-west1` תל אביב, תוכנית Spark). הועלה לראשונה ב-31.12.2026.

העלאת גרסה חדשה:

```powershell
npm run deploy
```

אם מופיעה שגיאת התחברות: `npx firebase login`. האתר של Firebase (console) דורש אימות דו-שלבי בחשבון Google; הפקודות כאן עובדות בלעדיו.

החלפת סיסמת מנהל (צריך את הסיסמה הנוכחית):

```powershell
node --use-system-ca scripts/owner-accounts.mjs --change
```

תחרות ניסיון עם נתונים בדויים (15 בתי ספר, 360 ילדים, תוצאות). מוחקים אותה אחר כך ב-`/admin/manage`:

```powershell
node --use-system-ca scripts/seed-practice.mjs
```

שכחתם את הסיסמה: לשנות את `VITE_OWNER_LOGIN` ב-`.env.production` לשם חדש (למשל `owner3@athletics.local`), להריץ `node --use-system-ca scripts/owner-accounts.mjs`, ואז `npm run deploy`. הנתונים לא נפגעים.

- `.env.production` (לא ב-git): הגדרות האתר האמיתי, לפי `.env.example` עם `VITE_USE_EMULATORS=false`. במחשב חדש: `npx firebase apps:sdkconfig WEB` מציג את הערכים. ההגנה על הנתונים היא ב-`firestore.rules`. `.env.local` נשאר לפיתוח מול ה-Emulator.
- שיטות הכניסה (אנונימית וסיסמה) מוגדרות ב-`firebase.json` ומופעלות עם `npx firebase deploy --only auth`.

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
