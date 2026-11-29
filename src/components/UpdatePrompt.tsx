import { useRegisterSW } from 'virtual:pwa-register/react';

/** "New version" prompt. Never reloads on its own (a judge may be typing). */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();
  if (!needRefresh) return null;
  return (
    <div className="no-print fixed inset-x-3 bottom-3 z-50 mx-auto flex max-w-md items-center gap-2 rounded-xl bg-slate-900 p-3 text-white shadow-lg">
      <span className="flex-1">יש גרסה חדשה של האפליקציה</span>
      <button className="btn min-h-10 bg-white text-slate-900" onClick={() => void updateServiceWorker(true)}>
        רענן
      </button>
      <button className="btn min-h-10" onClick={() => setNeedRefresh(false)}>
        אחר כך
      </button>
    </div>
  );
}
