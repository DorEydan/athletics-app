import { useEffect, useRef, useState } from 'react';
import { formatMeters, formatTime } from '../../domain/format';
import { parseDistance, parseSprintTime, parseTimeParts, splitTime } from '../../domain/parse';
import type { Attempt, ParseResult } from '../../domain/types';

/**
 * Enter saves and jumps to the next result box. Boxes sharing a round (data-result="1", "2")
 * go down the list first: in long jump and shot everyone takes attempt 1, then attempt 2.
 */
export function focusNextResult(el: HTMLInputElement) {
  const all = [...document.querySelectorAll<HTMLInputElement>('input[data-result]:not(:disabled)')];
  const col = el.getAttribute('data-result');
  let next: HTMLInputElement | undefined;
  if (col) {
    const same = all.filter((x) => x.getAttribute('data-result') === col);
    next = same[same.indexOf(el) + 1] ?? all.find((x) => x.getAttribute('data-result') === String(Number(col) + 1));
  } else if (col === '') next = all[all.indexOf(el) + 1];
  el.blur();
  if (next) {
    next.focus();
    next.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

/** Results are saved on Enter / leaving the field; the idle save is only a safety net. */
const RESULT_IDLE_MS = 5000;

/**
 * Local draft for one input. Commits on blur / Enter / 1.5s idle.
 * Incoming value never overwrites the field while it has focus (no cursor jumps).
 */
export function useDraft(value: string, commit: (v: string) => void, delay = 1500) {
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const last = useRef(value);
  // the idle timer must call the newest handler, not the one from the render it was set in
  const commitRef = useRef(commit);
  commitRef.current = commit;

  useEffect(() => {
    if (!focused.current) {
      setDraft(value);
      last.current = value;
    }
  }, [value]);

  const flush = (v = draft) => {
    window.clearTimeout(timer.current);
    if (v !== last.current) {
      last.current = v;
      commitRef.current(v);
    }
  };

  return {
    value: draft,
    onChange: (v: string) => {
      setDraft(v);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => flush(v), delay);
    },
    onFocus: (e?: React.FocusEvent<HTMLInputElement>) => {
      focused.current = true;
      e?.target.select();
    },
    onBlur: () => {
      focused.current = false;
      flush();
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') focusNextResult(e.target as HTMLInputElement);
    },
  };
}

export function TextField({ value, onCommit, placeholder, label, className = '', inputMode, error, delay, result }: {
  value: string; onCommit: (v: string) => void; placeholder?: string; label?: string; className?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode']; error?: string | null; delay?: number; result?: boolean;
}) {
  const d = useDraft(value, onCommit, delay);
  return (
    <label className={`block ${className}`}>
      {label && <span className="mb-1 block text-sm text-slate-600">{label}</span>}
      <input
        className={`field ${error ? 'field-error' : ''}`}
        value={d.value}
        placeholder={placeholder}
        inputMode={inputMode}
        autoComplete="off"
        enterKeyHint={result ? 'next' : undefined}
        data-result={result ? '' : undefined}
        onChange={(e) => d.onChange(e.target.value)}
        onFocus={(e) => d.onFocus(e)}
        onBlur={d.onBlur}
        onKeyDown={d.onKeyDown}
      />
      {error && <span className="mt-1 block text-sm font-semibold text-red-700">{error}</span>}
    </label>
  );
}

/** Parsed numeric input (60m time). */
export function ParsedField({ value, format, parse, onCommit, placeholder, label }: {
  value: number | null; format: (v: number) => string; parse: (s: string) => ParseResult;
  onCommit: (v: number | null) => void; placeholder: string; label: string;
}) {
  const [error, setError] = useState<string | null>(null);
  return (
    <TextField
      label={label}
      value={value === null ? '' : format(value)}
      placeholder={placeholder}
      inputMode="decimal"
      error={error}
      delay={RESULT_IDLE_MS}
      result
      onCommit={(s) => {
        if (!s.trim()) {
          setError(null);
          onCommit(null);
          return;
        }
        const r = parse(s);
        if (r.ok) {
          setError(null);
          onCommit(r.value);
        } else setError(r.error);
      }}
    />
  );
}

export const Time60Field = (p: { value: number | null; onCommit: (v: number | null) => void }) => (
  <ParsedField {...p} label="זמן (שנ')" placeholder="9.85" format={formatTime} parse={parseSprintTime} />
);

/** Two fields: minutes | seconds (no colon key on phone number pads). */
export function TimeMinSecField({ value, onCommit }: { value: number | null; onCommit: (v: number | null) => void }) {
  const parts = value === null ? { min: '', sec: '' } : splitTime(value);
  const [min, setMin] = useState(parts.min);
  const [sec, setSec] = useState(parts.sec);
  const [error, setError] = useState<string | null>(null);
  const focused = useRef(0);

  useEffect(() => {
    if (focused.current === 0) {
      const p = value === null ? { min: '', sec: '' } : splitTime(value);
      setMin(p.min);
      setSec(p.sec);
    }
  }, [value]);

  const commit = () => {
    if (!min.trim() && !sec.trim()) {
      setError(null);
      if (value !== null) onCommit(null);
      return;
    }
    const r = parseTimeParts(min, sec);
    if (r.ok) {
      setError(null);
      if (r.value !== value) onCommit(r.value);
    } else setError(r.error);
  };
  const handlers = {
    onFocus: (e: React.FocusEvent<HTMLInputElement>) => {
      focused.current += 1;
      e.target.select();
    },
    onBlur: () => {
      focused.current -= 1;
      // commit after focus moved between the two inputs settles
      window.setTimeout(() => focused.current === 0 && commit(), 0);
    },
    onKeyDown: (e: React.KeyboardEvent) => e.key === 'Enter' && focusNextResult(e.target as HTMLInputElement),
  };
  return (
    <div>
      <span className="mb-1 block text-sm text-slate-600">זמן (דקות | שניות)</span>
      <div className="flex items-center gap-1" dir="ltr">
        <input className={`field w-16 text-center ${error ? 'field-error' : ''}`} data-result="" enterKeyHint="next" inputMode="numeric" placeholder="1" value={min} onChange={(e) => setMin(e.target.value)} {...handlers} />
        <span className="text-2xl font-bold">:</span>
        <input className={`field w-28 text-center ${error ? 'field-error' : ''}`} data-result="" enterKeyHint="next" inputMode="decimal" placeholder="05.32" value={sec} onChange={(e) => setSec(e.target.value)} {...handlers} />
      </div>
      {error && <span className="mt-1 block text-sm font-semibold text-red-700">{error}</span>}
    </div>
  );
}

/** Field-event attempts: each a distance or X (foul). */
export function AttemptsField({ attempts, count, onCommit }: { attempts: Attempt[]; count: number; onCommit: (a: Attempt[]) => void }) {
  const list: Attempt[] = Array.from({ length: count }, (_, i) => attempts[i] ?? null);
  const [errors, setErrors] = useState<(string | null)[]>([]);
  // Attempts are stored as one array: build each change on the latest local array,
  // not on props, so two quick edits (before the snapshot re-renders) don't overwrite each other.
  const latest = useRef<Attempt[]>(list);
  const propsKey = JSON.stringify(list);
  useEffect(() => {
    latest.current = JSON.parse(propsKey);
  }, [propsKey]);
  const set = (i: number, v: Attempt) => {
    const next = [...latest.current];
    next[i] = v;
    latest.current = next;
    onCommit(next);
  };
  return (
    <div>
      <span className="mb-1 block text-sm text-slate-600">ניסיונות (מ')</span>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
        {list.map((a, i) => (
          <div key={i} className="flex flex-col gap-1">
            {a === 'X' ? (
              <button type="button" className="field bg-red-100 text-center font-bold text-red-800" onClick={() => set(i, null)} aria-label={`ניסיון ${i + 1}: פסילה, לחץ לביטול`}>
                X
              </button>
            ) : (
              <AttemptInput
                round={i + 1}
                value={a}
                error={errors[i] ?? null}
                onCommit={(s) => {
                  if (!s.trim()) {
                    setErrors((e) => Object.assign([...e], { [i]: null }));
                    if (latest.current[i] !== null) set(i, null);
                    return;
                  }
                  const r = parseDistance(s);
                  setErrors((e) => Object.assign([...e], { [i]: r.ok ? null : r.error }));
                  if (r.ok && r.value !== latest.current[i]) set(i, r.value);
                }}
              />
            )}
            {a !== 'X' && (
              <button type="button" className="rounded border border-red-300 py-1 text-sm font-semibold text-red-700" onClick={() => set(i, 'X')}>
                פסילה X
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function AttemptInput({ value, onCommit, error, round }: { value: number | null; onCommit: (s: string) => void; error: string | null; round: number }) {
  const d = useDraft(value === null ? '' : formatMeters(value), onCommit, RESULT_IDLE_MS);
  return (
    <>
      <input
        className={`field text-center ${error ? 'field-error' : ''}`}
        inputMode="decimal"
        enterKeyHint="next"
        data-result={String(round)}
        placeholder="3.45"
        value={d.value}
        onChange={(e) => d.onChange(e.target.value)}
        onFocus={(e) => d.onFocus(e)}
        onBlur={d.onBlur}
        onKeyDown={d.onKeyDown}
      />
      {error && <span className="text-xs font-semibold text-red-700">{error}</span>}
    </>
  );
}

/** Relay line-up, optional: 3 girls then 3 boys. */
export function RunnersField({ runners, onCommit }: { runners: string[]; onCommit: (r: string[]) => void }) {
  const list = Array.from({ length: 6 }, (_, i) => runners[i] ?? '');
  // one array in the database: build each change on the latest local copy (see AttemptsField)
  const latest = useRef(list);
  const key = JSON.stringify(list);
  useEffect(() => {
    latest.current = JSON.parse(key);
  }, [key]);
  const set = (i: number, v: string) => {
    const next = [...latest.current];
    next[i] = v.trim();
    latest.current = next;
    onCommit(next);
  };
  return (
    <details className="rounded-lg border-2 border-slate-200 p-2">
      <summary className="cursor-pointer font-semibold">שמות הרצים (לא חובה) · {list.filter(Boolean).length}/6</summary>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {list.map((r, i) => (
          <TextField key={i} label={i < 3 ? `בת ${i + 1}` : `בן ${i - 2}`} value={r} onCommit={(v) => set(i, v)} />
        ))}
      </div>
    </details>
  );
}
