/** Bausteine der Oberfläche. */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { Settings } from '../core/types.ts';
import { ageOf } from '../core/ops.ts';

const P: Record<string, string> = {
  home: 'M3 11.5 12 4l9 7.5M5.5 10v10h13V10M10 20v-6h4v6',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3',
  cart: 'M4 4v13h16V4M4 9h16M4 13h16M7.5 20.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM16.5 20.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM16 16l5 5',
  more: 'M4 6h16M4 12h16M4 18h16',
  bottle: 'M10 3h4v4l2 3v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10l2-3ZM8 13h8',
  check: 'M9 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-3M9 3h6v4H9ZM8.5 14l2.5 2.5 4.5-5',
  chart: 'M4 4v16h16M8 16v-4M12.5 16V8M17 16v-6',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM12 3v2.5M12 18.5V21M4.2 7.5l2.2 1.3M17.6 15.2l2.2 1.3M4.2 16.5l2.2-1.3M17.6 8.8l2.2-1.3',
  tick: 'M5 12.5 10 17.5 19.5 7', x: 'M6 6l12 12M18 6 6 18', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  back: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', undo: 'M4 9h11a5 5 0 0 1 0 10h-4M4 9l4-4M4 9l4 4', pause: 'M8 5v14M16 5v14', play: 'M7 4.5v15l12-7.5Z',
  stop: 'M6 6h12v12H6Z', speaker: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5ZM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6', edit: 'M4 20h4L20 8l-4-4L4 16ZM14 6l4 4', move: 'M4 8h13M14 4l4 4-4 4M20 16H7M10 12l-4 4 4 4',
  file: 'M12 4v11M7.5 11 12 15.5 16.5 11M4 19.5h16', warn: 'M12 4 2.5 20h19ZM12 10v5M12 17.5v.5', cloud: 'M7 18.5a4.5 4.5 0 0 1 0-9 5.5 5.5 0 0 1 10.6 1A4 4 0 0 1 17 18.5Z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5.5l3.5 2', user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20.5a7.5 7.5 0 0 1 15 0', merge: 'M6 4v5l6 5v6M18 4v5l-6 5',
};
export type IconName = keyof typeof P;
export const Icon = ({ n, s = 24, className = '' }: { n: IconName; s?: number; className?: string }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${className}`}>
    <path d={P[n]} />
  </svg>
);

type Tone = 'primary' | 'plain' | 'ok' | 'danger' | 'quiet';
const TONES: Record<Tone, string> = {
  primary: 'bg-navy text-onnavy border-transparent',
  plain: 'bg-card text-ink border-line',
  ok: 'bg-[#1a7a43] text-white border-transparent',
  danger: 'bg-card text-bad border-line',
  quiet: 'bg-transparent text-link border-transparent',
};
export function Btn({ tone = 'plain', icon, children, big, className = '', ...p }: { tone?: Tone; icon?: IconName; big?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...p} className={`inline-flex items-center justify-center gap-2 rounded-xl border px-4 font-semibold active:scale-[.98] disabled:opacity-45 ${big ? 'min-h-14 text-lg' : 'min-h-12'} ${TONES[tone]} ${className}`}>
      {icon && <Icon n={icon} s={22} />}
      {children}
    </button>
  );
}
export const Card = ({ children, className = '', ...p }: React.HTMLAttributes<HTMLDivElement>) => (
  <section {...p} className={`rounded-2xl border border-line bg-card p-4 ${className}`}>{children}</section>
);
export const H = ({ children, right }: { children: ReactNode; right?: ReactNode }) => (
  <div className="mb-3 flex min-h-9 items-center justify-between gap-3">
    <h2 className="text-xl font-bold leading-tight">{children}</h2>
    {right}
  </div>
);
export function Field({ label, children, hint }: { label: string; children: (id: string) => ReactNode; hint?: string }) {
  const id = useId();
  return (
    <div className="grid content-start gap-1">
      <label htmlFor={id} className="text-[15px] font-semibold text-muted">{label}</label>
      {children(id)}
      {hint && <p className="text-sm text-muted">{hint}</p>}
    </div>
  );
}
export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-xl bg-greybg p-1">
      {options.map(([v, t]) => (
        <button key={v} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)} className={`min-h-11 flex-1 rounded-lg px-2 text-base font-semibold leading-tight ${v === value ? 'bg-navy text-onnavy' : 'text-ink'}`}>{t}</button>
      ))}
    </div>
  );
}
/** Zahlenfeld mit großen Tasten. Leer bleibt leer (= noch nicht gezählt). */
export function Stepper({ value, onChange, label, nullable, step = 1 }: { value: number | null; onChange: (v: number | null) => void; label: string; nullable?: boolean; step?: number }) {
  const [t, setT] = useState(value === null ? '' : String(value));
  useEffect(() => setT(value === null ? '' : String(value)), [value]);
  const commit = (s: string) => {
    const n = s.trim() === '' ? null : Math.round(Number(s.replace(',', '.')));
    if (n === null) return nullable ? onChange(null) : setT(value === null ? '' : String(value));
    if (!Number.isFinite(n) || n < 0) return setT(value === null ? '' : String(value));
    onChange(n);
  };
  const b = 'grid size-12 place-items-center rounded-xl border border-line bg-soft text-ink';
  return (
    <div className="flex items-center gap-1">
      <button type="button" className={b} aria-label={`${label} verringern`} onClick={() => onChange(Math.max(0, (value ?? 0) - step))}><Icon n="minus" s={20} /></button>
      <input aria-label={label} inputMode="numeric" className="field num w-16! px-1! text-center text-lg font-bold" placeholder="–" value={t} onChange={(e) => setT(e.target.value)} onBlur={() => t !== (value === null ? '' : String(value)) && commit(t)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} onFocus={(e) => e.target.select()} />
      <button type="button" className={b} aria-label={`${label} erhöhen`} onClick={() => onChange((value ?? 0) + step)}><Icon n="plus" s={20} /></button>
    </div>
  );
}
export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => e.target === e.currentTarget && onClose()} className="m-auto mb-0 max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-card p-0 text-ink backdrop:bg-black/55 sm:mb-auto sm:rounded-3xl">
      <div className="p-5 pb-[calc(20px+env(safe-area-inset-bottom))]">
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 className="text-xl font-bold">{title}</h2>
          <button type="button" aria-label="Schließen" className="-m-2 grid size-12 place-items-center rounded-xl" onClick={onClose}><Icon n="x" /></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
const AGE = { fresh: 'bg-okbg text-ok', aging: 'bg-warnbg text-warn', stale: 'bg-badbg text-bad', none: 'bg-greybg text-grey' };
export function AgeBadge({ at, settings }: { at: string | null; settings: Settings }) {
  const a = ageOf(at, settings);
  const t = a.age === 'none' ? 'Noch keine Aufnahme' : a.days === 0 ? 'Heute' : a.days === 1 ? 'Gestern' : `Vor ${a.days} Tagen`;
  return <Badge className={AGE[a.age]} icon={a.age === 'stale' ? 'warn' : 'clock'}>{t}</Badge>;
}
export const Badge = ({ children, className = 'bg-greybg text-grey', icon }: { children: ReactNode; className?: string; icon?: IconName }) => (
  <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-sm font-semibold ${className}`}>{icon && <Icon n={icon} s={16} />}{children}</span>
);
export const Note = ({ tone = 'warn', children }: { tone?: 'warn' | 'bad' | 'ok' | 'info'; children: ReactNode }) => (
  <div role="status" className={`flex items-start gap-2 rounded-xl px-3 py-2.5 text-base ${{ warn: 'bg-warnbg text-warn', bad: 'bg-badbg text-bad', ok: 'bg-okbg text-ok', info: 'bg-greybg text-ink' }[tone]}`}>
    <Icon n={tone === 'ok' ? 'tick' : 'warn'} s={20} className="mt-0.5" />
    <div className="min-w-0 flex-1">{children}</div>
  </div>
);
export const Empty = ({ children }: { children: ReactNode }) => <div className="rounded-2xl border border-dashed border-line p-6 text-center text-muted">{children}</div>;
export const fmtDate = (s: string | null, time = true) =>
  s ? new Date(s).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) + (time ? `, ${new Date(s).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr` : '') : '–';
export const nf = (n: number) => n.toLocaleString('de-DE');
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Fortschritt vom Ausgangswert zum Zielwert */
export function Progress({ value, label }: { value: number; label: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} className="h-3 overflow-hidden rounded-full bg-greybg">
      <div className="h-full rounded-full bg-ok" style={{ width: `${v}%` }} />
    </div>
  );
}

/** Verlauf einer Kennzahl; Zeitachse ist maßstäblich. */
export function LineChart({ points, unit }: { points: { at: number; v: number; label: string }[]; unit: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(340);
  const [hot, setHot] = useState<number | null>(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, e.contentRect.width)));
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const h = 210, l = 46, r = 18, t = 26, b = 30;
  const max = Math.max(1, ...points.map((p) => p.v));
  const mag = 10 ** Math.floor(Math.log10(max / 3 || 1));
  const st = Math.max(1, [1, 2, 5, 10].map((k) => k * mag).find((k) => max / k <= 4) ?? mag * 10);
  const top = Math.ceil(max / st) * st;
  const x0 = points[0]?.at ?? 0;
  const span = (points[points.length - 1]?.at ?? 1) - x0 || 1;
  const X = (a: number) => (points.length === 1 ? (l + w - r) / 2 : l + ((a - x0) / span) * (w - l - r));
  const Y = (v: number) => t + (1 - v / top) * (h - t - b);
  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let best = 0;
    points.forEach((p, i) => Math.abs(X(p.at) - px) < Math.abs(X(points[best].at) - px) && (best = i));
    setHot(best);
  };
  const act = hot ?? points.length - 1;
  const p = points[act];
  const dd = (a: number) => new Date(a).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
  return (
    <div ref={box}>
      <svg width={w} height={h} role="img" aria-label={points.map((q) => `${dd(q.at)}: ${nf(q.v)} ${unit}`).join(', ')} onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setHot(null)} className="block touch-pan-y">
        {Array.from({ length: top / st + 1 }, (_, i) => i * st).map((v) => (
          <g key={v}><line x1={l} x2={w - r} y1={Y(v)} y2={Y(v)} stroke="var(--line)" /><text x={l - 8} y={Y(v) + 5} textAnchor="end" fontSize="13" fill="var(--muted)">{nf(v)}</text></g>
        ))}
        {hot !== null && <line x1={X(p.at)} x2={X(p.at)} y1={t} y2={h - b} stroke="var(--muted)" strokeDasharray="3 3" />}
        <polyline points={points.map((q) => `${X(q.at)},${Y(q.v)}`).join(' ')} fill="none" stroke="var(--link)" strokeWidth="2" strokeLinejoin="round" />
        {points.map((q, i) => <circle key={i} cx={X(q.at)} cy={Y(q.v)} r={i === act ? 6 : 4} fill="var(--link)" stroke="var(--card)" strokeWidth="2" />)}
        {p && <text x={Math.min(w - r, Math.max(l + 30, X(p.at)))} y={Math.max(16, Y(p.v) - 12)} textAnchor={X(p.at) > w - 60 ? 'end' : 'middle'} fontSize="15" fontWeight="700" fill="var(--ink)">{nf(p.v)}</text>}
        {p && <text x={Math.min(w - r, Math.max(l + 20, X(p.at)))} y={h - 8} textAnchor={X(p.at) > w - 60 ? 'end' : 'middle'} fontSize="13" fill="var(--ink)">{dd(p.at)}</text>}
        {points.length > 1 && act !== 0 && X(p.at) - l > 90 && <text x={l} y={h - 8} fontSize="13" fill="var(--muted)">{dd(x0)}</text>}
      </svg>
    </div>
  );
}
export function Bars({ rows, unit = '' }: { rows: { label: string; v: number; note?: string }[]; unit?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.v));
  return (
    <ul className="grid gap-3">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate">{r.label}</span><span className="num whitespace-nowrap font-bold">{nf(r.v)}{unit}{r.note && <span className="ml-2 font-normal text-muted">{r.note}</span>}</span></div>
          <div className="mt-1 h-2.5 rounded-full bg-greybg"><div className="h-full rounded-full bg-link" style={{ width: `${(r.v / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}
