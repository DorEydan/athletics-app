/** Relay team: 3 girls and 3 boys by bib. A number from the roster brings the name; otherwise the name can be typed. */
import { useEffect, useRef, useState } from 'react';
import { normalizeBib, type RosterIndex } from '../../domain/roster';
import type { Entry, School } from '../../domain/types';
import { TextField } from './inputs';

type Team = { bibs: string[]; names: string[] };
const six = (list: string[] | undefined) => Array.from({ length: 6 }, (_, i) => list?.[i] ?? '');

export function RelayRunners({ entry, roster, schools, onSave }: { entry: Entry; roster: RosterIndex; schools: School[]; onSave: (patch: { runnerBibs: string[]; runners: string[]; name: string }) => void }) {
  const team: Team = { bibs: six(entry.runnerBibs), names: six(entry.runners) };
  // arrays in the database: build each change on the latest local copy, also when two fields change quickly
  const latest = useRef(team);
  const key = JSON.stringify(team);
  useEffect(() => {
    latest.current = JSON.parse(key) as Team;
  }, [key]);
  const [errors, setErrors] = useState<Record<number, string>>({});
  const set = (i: number, patch: { bib?: string; name?: string }) => {
    const { bibs, names } = latest.current;
    latest.current = {
      bibs: patch.bib === undefined ? bibs : bibs.map((b, j) => (j === i ? patch.bib! : b)),
      names: patch.name === undefined ? names : names.map((n, j) => (j === i ? patch.name! : n)),
    };
    onSave({ runnerBibs: latest.current.bibs, runners: latest.current.names, name: latest.current.names.filter(Boolean).join(', ') });
  };
  const setBib = (i: number, text: string) => {
    const bib = text.trim() ? normalizeBib(text) : '';
    if (bib === null) return setErrors((e) => ({ ...e, [i]: 'מספר בלבד' }));
    setErrors(({ [i]: _gone, ...rest }) => rest);
    // a name typed by hand stays; one that came from the old number goes with it
    const old = roster.get(latest.current.bibs[i]);
    const name = roster.get(bib)?.athlete.name ?? (old?.athlete.name === latest.current.names[i] ? '' : undefined);
    set(i, { bib, name });
  };
  const count = team.bibs.filter((b, i) => b || team.names[i]).length;
  return (
    <details className="rounded-lg border-2 border-slate-200 p-2">
      <summary className="cursor-pointer font-semibold">הרצים לפי מספר חזה: {count} מתוך 6</summary>
      <div className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {[0, 3].map((start) => (
          <div key={start} className="space-y-2">
            <div className="font-semibold">{start === 0 ? 'בנות' : 'בנים'}</div>
            {[start, start + 1, start + 2].map((i) => {
              const listed = roster.get(team.bibs[i]);
              return (
                <div key={i} className="flex items-center gap-2">
                  <TextField className="w-20" ariaLabel={`מספר חזה, ${i < 3 ? `בת ${i + 1}` : `בן ${i - 2}`}`} placeholder="חזה" inputMode="numeric" error={errors[i]} value={team.bibs[i]} onCommit={(v) => setBib(i, v)} />
                  {listed && listed.athlete.name === team.names[i]
                    ? (
                      <span className="flex-1 font-semibold">
                        {team.names[i]}
                        {entry.schoolId && listed.schoolId !== entry.schoolId && <span className="block text-sm text-amber-800">⚠️ {schools.find((s) => s.id === listed.schoolId)?.name ?? 'בית ספר אחר'}</span>}
                      </span>
                    )
                    : <TextField className="flex-1" ariaLabel={`שם, ${i < 3 ? `בת ${i + 1}` : `בן ${i - 2}`}`} placeholder="שם" value={team.names[i]} onCommit={(v) => set(i, { name: v.trim() })} />}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </details>
  );
}
