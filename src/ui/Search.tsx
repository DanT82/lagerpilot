import { useEffect, useState } from 'react';
import { answer, type AnswerResult } from '../core/query.ts';
import { articleLabel } from '../core/matcher.ts';
import { speak } from '../speech/engines.ts';
import { recorder, textOf } from '../speech/recorder.ts';
import { AgeBadge, Btn, Card, nf, Note } from './kit.tsx';
import { useApp, useRec } from './ctx.tsx';

const IDEAS = ['Haben wir noch Albi Multivitamin?', 'Was befindet sich auf Rolli vier?', 'Welche Rollis enthalten Albi?', 'Welche Artikel befinden sich auf mehreren Rollis?', 'Welche Rollis wurden länger als sieben Tage nicht kontrolliert?', 'Wie viele Packungen Saft insgesamt?'];

export function SearchPage() {
  const { d, ix, prefs, go, record } = useApp();
  const r = useRec();
  const [q, setQ] = useState('');
  const [res, setRes] = useState<AnswerResult | null>(null);
  const live = r.purpose === 'search' && r.phase !== 'idle';
  const ask = (t: string, voice = false) => {
    setQ(t);
    if (!t.trim()) return setRes(null);
    const a = answer(t, d, ix);
    setRes(a);
    if (voice && prefs.voiceReplies) void speak(a.text);
  };
  const text = live ? textOf(r).trim() : '';
  useEffect(() => {
    if (!text) return;
    void recorder.clear();
    ask(text, true);
  }, [text]);
  useEffect(() => () => void (recorder.state.purpose === 'search' && recorder.state.phase !== 'idle' && recorder.clear()), []);
  const label = (id: string) => articleLabel(d.articles[id], ix.byId.values());
  return (
    <div className="grid gap-4">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
        <input id="q" type="search" enterKeyHint="search" aria-label="Artikel oder Frage" className="field" placeholder="Artikel oder Frage" value={live ? r.interim || 'Ich höre zu …' : q} readOnly={live} onChange={(e) => setQ(e.target.value)} />
        <Btn type="submit" icon="search" aria-label="Suchen" />
      </form>
      <Btn tone="primary" big icon={live ? 'stop' : 'mic'} className={live ? 'bg-[#b42318]!' : ''} onClick={() => (live ? void recorder.clear() : record('search'))}>{live ? 'Abbrechen' : 'Frage stellen'}</Btn>
      {live && r.error && <Note>{r.error}</Note>}
      {!res && <Card><p className="mb-2 font-semibold">Zum Beispiel</p><ul className="grid">{IDEAS.map((t) => <li key={t}><button type="button" className="min-h-12 w-full py-1 text-left text-link" onClick={() => ask(t)}>{t}</button></li>)}</ul></Card>}
      {res && (
        <Card aria-live="polite">
          <p className="text-xl font-bold leading-snug">{res.text}</p>
          <Btn tone="quiet" icon="speaker" className="mt-1 px-0!" onClick={() => void speak(res.text)}>Vorlesen</Btn>
          <ul className="mt-1 divide-y divide-line">
            {res.hits.map((h) => (
              <li key={h.articleId} className="py-3">
                <div className="flex items-baseline justify-between gap-3"><b className="text-lg">{label(h.articleId)}</b><b className="num text-xl">{nf(h.total)}</b></div>
                {h.places.map((p) => <button key={p.rolli.id} type="button" className="flex min-h-12 w-full items-center justify-between gap-2 text-left" onClick={() => go('rollis', p.rolli.id)}><span className="text-link">Rolli {p.rolli.number}{p.rolli.location && `, ${p.rolli.location}`}: <b className="num">{p.qty}</b></span><AgeBadge at={p.rolli.countedAt} settings={d.settings} /></button>)}
                {!h.places.length && <p className="text-base text-muted">Kein Bestand hinterlegt.</p>}
              </li>
            ))}
            {!res.hits.length && res.rollis.map((x) => <li key={x.id}><button type="button" className="flex min-h-13 w-full items-center justify-between gap-2" onClick={() => go('rollis', x.id)}><span className="text-link">Rolli {x.number}{x.label && ` – ${x.label}`}</span><AgeBadge at={x.countedAt} settings={d.settings} /></button></li>)}
          </ul>
        </Card>
      )}
    </div>
  );
}
