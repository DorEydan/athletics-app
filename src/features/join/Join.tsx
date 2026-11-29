import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { ensureAnonymous, isAdminUser, useUser } from '../../firebase/auth';
import { getDb } from '../../firebase/init';
import { paths } from '../../firebase/db';
import { ErrorBox, Page } from '../../components/ui';
import { InAppBrowserBanner } from '../../components/SyncStatus';

const NAME_KEY = 'athletics.judgeName';

export default function Join() {
  const user = useUser();
  const nav = useNavigate();
  const [code, setCode] = useState('');
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const m = /code=([A-Za-z0-9]+)/.exec(window.location.hash);
    if (m) {
      setCode(m[1].toUpperCase());
      // keep the code out of history/screenshots
      history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  const join = async () => {
    setError(null);
    if (!name.trim()) return setError('נא להזין שם');
    if (code.trim().length < 6) return setError('נא להזין קוד');
    setBusy(true);
    try {
      const u = await ensureAnonymous();
      const db = getDb();
      // The active competition id is public; the code is validated by the security rules.
      const active = await getDoc(doc(db, paths.active));
      const compId = active.data()?.compId as string | undefined;
      if (!compId) throw new Error('אין תחרות פעילה כרגע');
      await setDoc(doc(db, paths.judge(u.uid)), {
        name: name.trim().slice(0, 40), code: code.trim().toUpperCase(), compId, blocked: false, joinedAt: serverTimestamp(),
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
    <Page title="כניסת משגיח" back="/">
      <InAppBrowserBanner />
      {isAdminUser(user) && (
        <div className="my-3 rounded-lg border-2 border-brand bg-brand-soft p-3">
          אתה מחובר כמנהל. אין צורך בקוד – המנהל יכול לערוך כל מקצה ממסך הניהול.
        </div>
      )}
      <div className="card space-y-4">
        <label className="block">
          <span className="mb-1 block">השם שלך</span>
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="לדוגמה: יוסי – קפיצה לגובה" autoComplete="name" />
        </label>
        <label className="block">
          <span className="mb-1 block">קוד משגיח</span>
          <input className="field text-center font-mono tracking-widest" dir="ltr" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="מה-QR" autoCapitalize="characters" autoComplete="off" />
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
