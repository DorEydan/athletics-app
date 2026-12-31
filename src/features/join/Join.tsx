import { useState } from 'react';
import { useNavigate } from 'react-router';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { ensureAnonymous, isAdminUser, useUser } from '../../firebase/auth';
import { getDb } from '../../firebase/init';
import { normalizeCode, paths } from '../../firebase/db';
import { ErrorBox, Page } from '../../components/ui';
import { InAppBrowserBanner, OutboxBanner } from '../../components/SyncStatus';

const NAME_KEY = 'athletics.judgeName';

export default function Join() {
  const user = useUser();
  const nav = useNavigate();
  const [code, setCode] = useState('');
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const join = async () => {
    setError(null);
    if (!name.trim()) return setError('נא להזין שם');
    if (name.includes('מנהל')) return setError('כתבו את השם הפרטי שלכם (בלי המילה "מנהל")');
    if (!code.trim()) return setError('נא להזין קוד');
    setBusy(true);
    try {
      const u = await ensureAnonymous();
      const db = getDb();
      // The active competition id is public; the code is validated by the security rules.
      const active = await getDoc(doc(db, paths.active));
      const compId = active.data()?.compId as string | undefined;
      if (!compId) throw new Error('אין תחרות פעילה כרגע');
      await setDoc(doc(db, paths.judge(u.uid)), {
        name: name.trim().slice(0, 40), code: normalizeCode(code), compId, blocked: false, joinedAt: serverTimestamp(),
      });
      localStorage.setItem(NAME_KEY, name.trim());
      nav('/judge', { replace: true });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(/permission|insufficient/i.test(msg) ? 'הקוד שגוי, הוחלף, או שהגישה נחסמה' : !navigator.onLine ? 'אין רשת. הכניסה הראשונה דורשת חיבור.' : msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page title="כניסת שופט" back="/">
      <InAppBrowserBanner />
      <OutboxBanner />
      {isAdminUser(user) && (
        <div className="my-3 rounded-lg border-2 border-brand bg-brand-soft p-3">
          אתם מחוברים כמנהל. אין צורך בקוד – אפשר לערוך כל מקצה ממסך הניהול.
        </div>
      )}
      <div className="card space-y-4">
        <label className="block">
          <span className="mb-1 block">השם שלך</span>
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="לדוגמה: יוסי – קפיצה לגובה" autoComplete="name" />
        </label>
        <label className="block">
          <span className="mb-1 block">הקוד לשטח</span>
          <input className="field text-center font-mono tracking-widest" dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} placeholder="הקוד שקיבלתם מהמטה" autoCapitalize="none" autoCorrect="off" autoComplete="off" />
        </label>
        {error && <ErrorBox>{error}</ErrorBox>}
        <button className="btn-primary w-full" disabled={busy || isAdminUser(user)} onClick={join}>
          {busy ? 'מתחבר…' : 'התחל'}
        </button>
        <p className="text-sm text-slate-600">טיפ: אחרי הכניסה השאר את הלשונית פתוחה בדפדפן. האפליקציה ממשיכה לעבוד גם בלי קליטה.</p>
      </div>
    </Page>
  );
}
