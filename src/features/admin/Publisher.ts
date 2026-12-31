import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { useCallback, useEffect, useRef, useState } from 'react';
import { buildPublicPayload } from '../../domain/standings';
import { BOARD_GAP_MS, publishWait } from '../../domain/publishTiming';
import type { SportsByBib } from '../../domain/sports';
import type { CompEvent, Competition, School } from '../../domain/types';
import { getDb } from '../../firebase/init';
import { paths, type SnapState } from '../../firebase/db';

const KEY = 'athletics.livePublish';

/**
 * Publishes publicStandings/{compId} (PLAN.md §6.5).
 * - live toggle is per device (localStorage): only the HQ laptop publishes
 * - waits until competition, schools and events are loaded from the server
 * - writes only when the payload actually changed, and automatically at most every two minutes
 */
export function usePublisher(compId: string | null, comp: SnapState<Competition | null>, events: SnapState<CompEvent[]>, schools: SnapState<School[]>, usage: SportsByBib) {
  const [live, setLiveState] = useState(() => localStorage.getItem(KEY) === '1');
  const [lastPublished, setLastPublished] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastJson = useRef<string | null>(null);
  const lastUsage = useRef<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const pendingSince = useRef<number | null>(null);
  const usageTimer = useRef<number | undefined>(undefined);
  const usagePendingSince = useRef<number | null>(null);
  const lastWrite = useRef<number | null>(null);

  const ready = !!compId && !!comp.data && !comp.loading && !comp.fromCache && !events.loading && !events.fromCache && !schools.loading && !schools.fromCache;

  // learn what is currently published, so the first diff is real
  useEffect(() => {
    lastJson.current = null;
    lastUsage.current = null;
    lastWrite.current = null;
    if (!compId) return;
    let current = true;
    getDoc(doc(getDb(), paths.publicStandings(compId)))
      .then((s) => {
        // nothing to learn once this screen published something itself
        if (current && s.exists() && lastWrite.current === null) {
          const { updatedAt, ...rest } = s.data();
          lastJson.current = JSON.stringify(rest);
          lastWrite.current = updatedAt?.toMillis?.() ?? null;
        }
      })
      .catch(() => {});
    return () => { current = false; };
  }, [compId]);

  // For the judges' two-sport check. Changes only when someone is added or removed, not with every result.
  const publishUsage = useCallback(() => {
    if (!ready || !compId) return;
    const sports = Object.fromEntries(usage);
    const usageJson = JSON.stringify(sports);
    if (usageJson === lastUsage.current) return;
    // a failure here must not hold back the public board; it is tried again with the next change
    lastUsage.current = usageJson; // as queued, so going back to an earlier state is written too
    setDoc(doc(getDb(), paths.usage(compId)), { sports }).catch(() => { lastUsage.current = null; });
  }, [ready, compId, usage]);

  const publish = useCallback(
    async (force: boolean) => {
      if (!ready || !compId || !comp.data) return false;
      publishUsage();
      const payload = buildPublicPayload(comp.data, events.data, schools.data);
      const json = JSON.stringify(payload);
      if (!force && json === lastJson.current) return false;
      // as queued: a change back (names hidden again) must be written too, and the gap counts from here
      lastJson.current = json;
      lastWrite.current = Date.now();
      try {
        await setDoc(doc(getDb(), paths.publicStandings(compId)), { ...payload, updatedAt: serverTimestamp() });
        setLastPublished(new Date());
        setError(null);
        return true;
      } catch (e) {
        if (lastJson.current === json) lastJson.current = null;
        setError(e instanceof Error ? e.message : String(e));
        return false;
      }
    },
    [ready, compId, comp.data, events.data, schools.data, publishUsage],
  );

  useEffect(() => {
    if (!live || !ready) return;
    pendingSince.current ??= Date.now();
    const wait = publishWait(Date.now(), pendingSince.current, lastWrite.current, BOARD_GAP_MS);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      pendingSince.current = null;
      void publish(false);
    }, wait);
    return () => window.clearTimeout(timer.current);
  }, [live, ready, publish]);

  // the judges' warning does not wait for the board's gap
  useEffect(() => {
    if (!live || !ready) return;
    usagePendingSince.current ??= Date.now();
    window.clearTimeout(usageTimer.current);
    usageTimer.current = window.setTimeout(() => {
      usagePendingSince.current = null;
      publishUsage();
    }, publishWait(Date.now(), usagePendingSince.current));
    return () => window.clearTimeout(usageTimer.current);
  }, [live, ready, publishUsage]);

  // hiding the board or the names must reach the public at once, even without live publishing
  const visibility = comp.data ? `${compId}|${comp.data.publicLive}|${comp.data.publicNames}` : null;
  const lastVisibility = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || visibility === null) return;
    // another competition is not a change of visibility
    if (lastVisibility.current?.split('|')[0] === compId && lastVisibility.current !== visibility) void publish(false);
    lastVisibility.current = visibility;
  }, [ready, visibility, publish]);

  const setLive = (v: boolean) => {
    localStorage.setItem(KEY, v ? '1' : '0');
    setLiveState(v);
  };

  return { live, setLive, ready, lastPublished, error, publishNow: () => publish(true) };
}

export type PublisherState = ReturnType<typeof usePublisher>;
