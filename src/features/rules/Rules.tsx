/** Public regulations page. Static text only: no login, no database. */
import { useEffect } from 'react';
import { Link } from 'react-router';
import { DEFAULT_POINTS } from '../../data/disciplines';
import { GENERAL_SECTIONS, PROVISIONAL, SPORT_SECTIONS, type RuleSection } from '../../data/regulations';

export default function Rules() {
  // the page loads after the address is read, so a link straight to one sport has to be followed by hand
  useEffect(() => document.getElementById(window.location.hash.slice(1))?.scrollIntoView(), []);
  return (
    <div className="mx-auto max-w-2xl px-4 pb-16 pt-3">
      <Link to="/" className="btn-ghost no-print -mr-4 px-4 text-base text-brand">→ לעמוד הבית</Link>
      <h1 className="text-4xl font-bold">תקנון האליפות</h1>
      <p className="mt-1 text-lg text-slate-700">יום חמישי, 25 בפברואר 2027 <span className="whitespace-nowrap">בשעות <span dir="ltr">08:15–13:30</span></span></p>
      {PROVISIONAL && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-amber-950">נוסח זמני. הניקוד והכללים עוד יכולים להשתנות.</p>}

      <nav aria-label="ענפים" className="no-print mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {SPORT_SECTIONS.map((s) => (
          <a key={s.id} href={`#${s.id}`} className="flex min-h-11 items-center justify-center rounded-lg bg-brand-soft px-2 font-semibold text-brand active:bg-blue-200">
            {s.title}
          </a>
        ))}
      </nav>

      <PointsLanes />

      {[...SPORT_SECTIONS, ...GENERAL_SECTIONS].map((s) => <Section key={s.id} section={s} />)}
    </div>
  );
}

/** What each place is worth, drawn as lanes: the length of the lane is the number of points. */
function PointsLanes() {
  return (
    <section className="mt-8" aria-labelledby="points">
      <h2 id="points" className="text-2xl font-bold text-brand">כמה נקודות שווה כל מקום</h2>
      <p className="mb-3 mt-1 text-slate-700">לבית הספר של המתחרה, בכל ענף, שכבה ומגדר.</p>
      <ol className="space-y-1">
        {DEFAULT_POINTS.map((p, i) => (
          <li key={i} className="flex items-center gap-3">
            <span className="w-16 shrink-0 font-semibold">מקום {i + 1}</span>
            <span className="flex-1">
              <span className="flex h-8 items-center rounded-l-lg bg-brand px-3 text-lg font-bold text-white tabular-nums print:border print:border-slate-500 print:text-black" style={{ width: `${(p / DEFAULT_POINTS[0]) * 100}%` }}>
                {p}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Section({ section }: { section: RuleSection }) {
  return (
    <section id={section.id} className="mt-6 scroll-mt-2 break-inside-avoid border-t border-slate-300 pt-5">
      <h2 className="text-2xl font-bold text-brand">{section.title}</h2>
      <ul className="mt-2 list-disc space-y-1.5 pr-5 text-lg leading-relaxed marker:text-brand">
        {section.rules.map((r) => <li key={r}>{r}</li>)}
      </ul>
    </section>
  );
}
