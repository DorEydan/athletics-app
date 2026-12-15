import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { useCallback, useEffect, useRef, useState } from 'react';
import { buildPublicPayload } from '../../domain/standings';
import type { SportsByBib } from '../../domain/sports';
import type { CompEvent, Competition, School } from '../../domain/types';
import { getDb } from '../../firebase/init';
import { paths, type SnapState } from '../../firebase/db';

const KEY = 'athletics.livePublish';
const DEBOUNCE_MS = 10_000;
/** during a busy stretch the board still updates at least this often */
const MAX_WAIT_MS = 30_000;

/**
 * Publishes publicStandings/{compId} (PLAN.md §6.5).
 * - live toggle is per device (localStorage): only the HQ laptop publishes
 * - waits until competition, schools and events are loaded from the server
 * - writes only when the payload actually changed
 */
export function usePublisher(compId: string | null, comp: SnapState<Competition | null>, events: SnapState<CompEvent[]>, schools: SnapState<School[]>, usage: SportsByBib) {
  const [live, setLiveState] = useState(() => localStorage.getItem(KEY) === '1');
  const [lastPublished, setLastPublished] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastJson = useRef<string | null>(null);
  const lastUsage = useRef<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const pendingSince = useRef<number | null>(null);

  const ready = !!compId && !!comp.data && !comp.loading && !comp.fromCache && !events.loading && !events.fromCache && !schools.loading && !schools.fromCache;

  // learn what is currently published, so the first diff is real
  useEffect(() => {
    lastJson.current = null;
    lastUsage.current = null;
    if (!compId) return;
    getDoc(doc(getDb(), paths.publicStandings(compId)))
      .then((s) => {
        if (s.exists()) {
          const { updatedAt: _u, ...rest } = s.data();
          lastJson.current = JSON.stringify(rest);
        }
      })
      .catch(() => {});
  }, [compId]);

  const publish = useCallback(
    async (force: boolean) => {
      if (!ready || !compId || !comp.data) return false;
      // For the judges' two-sport check. Changes only when someone is added or removed, not with every result.
      const sports = Object.fromEntries(usage);
      const usageJson = JSON.stringify(sports);
      if (usageJson !== lastUsage.current) {
        // a failure here must not hold back the public board; it is tried again with the next change
        lastUsage.current = usageJson; // as queued, so going back to an earlier state is written too
        setDoc(doc(getDb(), paths.usage(compId)), { sports }).catch(() => { lastUsage.current = null; });
      }
      const payload = buildPublicPayload(comp.data, events.data, schools.data);
      const json = JSON.stringify(payload);
      if (!force && json === lastJson.current) return false;
      try {
        await setDoc(doc(getDb(), paths.publicStandings(compId)), { ...payload, updatedAt: serverTimestamp() });
        lastJson.current = json;
        setLastPublished(new Date());
        setError(null);
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        return false;
      }
    },
    [ready, compId, comp.data, events.data, schools.data, usage],
  );

  useEffect(() => {
    if (!live || !ready) return;
    pendingSince.current ??= Date.now();
    const wait = Math.max(0, Math.min(DEBOUNCE_MS, pendingSince.current + MAX_WAIT_MS - Date.now()));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      pendingSince.current = null;
      void publish(false);
    }, wait);
    return () => window.clearTimeout(timer.current);
  }, [live, ready, publish]);

  // hiding the board or the names must reach the public at once, even without live publishing
  const visibility = comp.data ? `${comp.data.publicLive}|${comp.data.publicNames}` : null;
  const lastVisibility = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || visibility === null) return;
    if (lastVisibility.current !== null && lastVisibility.current !== visibility) void publish(false);
    lastVisibility.current = visibility;
  }, [ready, visibility, publish]);

  const setLive = (v: boolean) => {
    localStorage.setItem(KEY, v ? '1' : '0');
    setLiveState(v);
  };

  return { live, setLive, ready, lastPublished, error, publishNow: () => publish(true) };
}

export type PublisherState = ReturnType<typeof usePublisher>;
