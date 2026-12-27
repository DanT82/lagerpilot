import { useMemo, useState } from 'react';
import { uid, type Article, type Unit } from '../core/types.ts';
import { articleLabel, matchArticle, sizeLabel, tokenizeFor } from '../core/matcher.ts';
import { articleKey } from '../core/catalog.ts';
import { stockOf } from '../core/query.ts';
import { norm } from '../core/text.ts';
import { exports } from '../core/exports.ts';
import { Badge, Btn, Card, Empty, Field, Icon, Modal, nf } from './kit.tsx';
import { useApp } from './ctx.tsx';

export const blankArticle = (p: Partial<Article> = {}): Article => {
  const now = new Date().toISOString();
  return { id: uid(), brand: '', name: '', size: null, unit: 'l', packaging: '', packType: 'Karton', unitsPerPack: null, group: '', block: '', aliases: [], active: true, createdAt: now, updatedAt: now, version: 0, ...p };
};
export function filterArticles(list: Article[], q: string): Article[] {
  const w = norm(q).split(' ').filter(Boolean);
  return list.filter((a) => {
    const t = norm([a.brand, a.name, ...a.aliases, a.ean ?? '', a.group ?? '', a.block ?? ''].join(' '));
    return w.every((x) => t.includes(x));
  });
}
const byShelf = (a: Article, b: Article) => a.brand.localeCompare(b.brand, 'de') || (a.shelfOrder ?? 1e9) - (b.shelfOrder ?? 1e9) || a.name.localeCompare(b.name, 'de');

/** Löschen ohne Nachfrage, dafür mit "Rückgängig" */
function useDelete() {
  const { store, run, toast } = useApp();
  return async (ids: string[]) => {
    const old = ids.map((id) => store.state.data.articles[id]).filter(Boolean);
    if (!old.length || !(await run({ kind: 'articles_delete', ids }))) return false;
    const now = store.state.data.articles;
    const hidden = old.filter((a) => now[a.id]).length;
    const t = old.length === 1 ? `${articleLabel(old[0])} ${hidden ? 'ausgeblendet' : 'gelöscht'}` : `${old.length} Artikel gelöscht${hidden ? `, davon ${hidden} mit Bestand nur ausgeblendet` : ''}`;
    toast(t, 'ok', () => {
      const cur = store.state.data.articles;
      void run({ kind: 'articles', rows: old.map((a) => (cur[a.id] ? { ...cur[a.id], active: a.active } : a)) }, 'Wiederhergestellt');
    });
    return true;
  };
}

export function ArticlesPage() {
  const { d, canWrite, record, save } = useApp();
  const del = useDelete();
  const [sel, setSel] = useState<Set<string> | null>(null);
  const flip = (ids: string[], on: boolean) => setSel((v) => { const n = new Set(v); ids.forEach((id) => (on ? n.add(id) : n.delete(id))); return n; });
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Article | null>(null);
  const [off, setOff] = useState(false);
  const all = Object.values(d.articles);
  const list = filterArticles(all.filter((a) => off || a.active), q).sort(byShelf);
  const brands = [...new Set(list.map((a) => a.brand))];
  return (
    <div className="grid gap-4">
      {canWrite && <Btn tone="primary" big icon="mic" onClick={() => record('catalog')}>Artikel einsprechen</Btn>}
      <div className="flex gap-2">
        <input id="aq" aria-label="Artikel suchen" className="field" placeholder={`${all.length} Artikel durchsuchen`} value={q} onChange={(e) => setQ(e.target.value)} />
        {canWrite && <Btn icon="plus" aria-label="Artikel von Hand anlegen" onClick={() => setEdit(blankArticle())} />}
        <Btn icon="file" aria-label="Als Excel-Datei speichern" onClick={() => void save(exports.articles(d), 'LagerPilot Artikelstamm')} />
      </div>
      {canWrite && list.length > 0 && (sel ? (
        <div className="sticky top-16 z-10 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-card p-2 shadow-lg">
          <Btn className="flex-1" onClick={() => flip(list.map((a) => a.id), !list.every((a) => sel.has(a.id)))}>{list.every((a) => sel.has(a.id)) ? 'Keine' : 'Alle'}</Btn>
          <Btn tone="danger" icon="trash" className="flex-1" disabled={!sel.size} onClick={async () => { if (await del([...sel])) setSel(null); }}>{sel.size} löschen</Btn>
          <Btn icon="x" aria-label="Auswahl beenden" onClick={() => setSel(null)} />
        </div>
      ) : <Btn tone="quiet" icon="tick" className="justify-self-start px-0!" onClick={() => setSel(new Set())}>Mehrere auswählen und löschen</Btn>)}
      {!all.length && <Empty>Noch keine Artikel. Sprich sie am Regal ein, das dauert pro Sortimentsblock nur einen Satz.</Empty>}
      {all.length > 0 && !list.length && <Empty>Kein Treffer für „{q}“.</Empty>}
      {brands.map((b) => (
        <Card key={b} className="py-2!">
          <h2 className="flex min-h-12 items-center justify-between border-b border-line text-xl font-bold">{b}{sel && <Tick label={`Alle von ${b}`} on={list.filter((a) => a.brand === b).every((a) => sel.has(a.id))} set={(on) => flip(list.filter((a) => a.brand === b).map((a) => a.id), on)} />}</h2>
          <ul className="divide-y divide-line">
            {list.filter((a) => a.brand === b).map((a) => {
              const n = stockOf(d, a.id).total;
              return (
                <li key={a.id} className="flex items-center gap-1">
                  <button type="button" className="flex min-h-14 flex-1 items-center gap-3 py-2 text-left" onClick={() => (sel ? flip([a.id], !sel.has(a.id)) : setEdit(a))}>
                    <span className="min-w-0 flex-1"><span className="block text-lg font-semibold leading-snug">{a.name}</span><span className="block text-base text-muted">{[sizeLabel(a), a.packaging, a.unitsPerPack ? `VE ${a.unitsPerPack}` : 'VE unbekannt'].filter(Boolean).join(' · ')}</span></span>
                    {!a.active && <Badge>Inaktiv</Badge>}
                    {n > 0 && <span className="num font-bold">{nf(n)}</span>}
                  </button>
                  {sel ? <Tick label={articleLabel(a)} on={sel.has(a.id)} set={(on) => flip([a.id], on)} /> : canWrite && <button type="button" aria-label={`${articleLabel(a)} löschen`} className="-mr-2 grid size-12 place-items-center text-muted" onClick={() => void del([a.id])}><Icon n="trash" s={20} /></button>}
                </li>
              );
            })}
          </ul>
        </Card>
      ))}
      {all.some((a) => !a.active) && <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-6 accent-navy" checked={off} onChange={(e) => setOff(e.target.checked)} />Inaktive Artikel zeigen</label>}
      {edit && <ArticleForm a={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

const Tick = ({ on, set, label }: { on: boolean; set: (v: boolean) => void; label: string }) => <label className="grid size-12 place-items-center"><input type="checkbox" aria-label={label} className="size-6 accent-navy" checked={on} onChange={(e) => set(e.target.checked)} /></label>;

export function ArticleForm({ a, onClose, onSaved }: { a: Article; onClose: () => void; onSaved?: (id: string) => void }) {
  const { d, run, canWrite } = useApp();
  const del = useDelete();
  const [v, setV] = useState(a);
  const [al, setAl] = useState(a.aliases.join(', '));
  const [sz, setSz] = useState(a.size ? nf(a.size) : '');
  const [err, setErr] = useState('');
  const s = (k: keyof Article) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const i = (k: 'unitsPerPack' | 'shelfOrder' | 'maxShelf') => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value.trim() === '' ? null : Math.max(1, parseInt(e.target.value, 10) || 1) });
  const save = async () => {
    const size = sz.trim() ? parseFloat(sz.replace(',', '.')) : null;
    const row: Article = { ...v, brand: v.brand.trim(), name: v.name.trim(), size: size && size > 0 ? size : null, ean: (v.ean ?? '').replace(/\s/g, '') || undefined, aliases: [...new Set(al.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean))] };
    if (!row.brand || !row.name) return setErr('Marke und Artikelbezeichnung sind nötig.');
    if (row.ean && !/^\d+$/.test(row.ean)) return setErr('Die EAN darf nur Ziffern enthalten.');
    const twin = Object.values(d.articles).find((x) => x.id !== row.id && articleKey(x) === articleKey(row));
    if (twin) return setErr(`„${articleLabel(twin)}“ gibt es mit denselben Angaben schon. Unterscheide die Artikel durch Name, Füllmenge oder Verpackung.`);
    if (await run({ kind: 'article', row }, 'Artikel gespeichert')) {
      onSaved?.(row.id);
      onClose();
    }
  };
  const F = (label: string, k: keyof Article, p: React.InputHTMLAttributes<HTMLInputElement> = {}) => <Field label={label}>{(id) => <input id={id} className="field" value={(v[k] as string) ?? ''} onChange={s(k)} {...p} />}</Field>;
  return (
    <Modal title={a.version ? articleLabel(a) : 'Neuer Artikel'} onClose={onClose}>
      <fieldset disabled={!canWrite} className="grid gap-3">
        <div className="grid grid-cols-2 gap-3">{F('Marke', 'brand')}{F('Artikel', 'name')}</div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Füllmenge">{(id) => <input id={id} className="field" inputMode="decimal" value={sz} onChange={(e) => setSz(e.target.value)} />}</Field>
          <Field label="Einheit">{(id) => <select id={id} className="field" value={v.unit ?? ''} onChange={(e) => setV({ ...v, unit: (e.target.value || null) as Unit | null })}>{['l', 'ml', 'cl', 'kg', 'g', 'Stück'].map((u) => <option key={u}>{u}</option>)}</select>}</Field>
          <Field label="Stück pro VE">{(id) => <input id={id} className="field" inputMode="numeric" value={v.unitsPerPack ?? ''} onChange={i('unitsPerPack')} />}</Field>
        </div>
        <Field label="Weitere Bezeichnungen" hint="So nennst du den Artikel sonst noch. Mit Komma trennen.">{(id) => <textarea id={id} rows={2} className="field" value={al} onChange={(e) => setAl(e.target.value)} />}</Field>
        <div className="grid grid-cols-2 gap-3">{F('Warengruppe', 'group')}{F('Verpackung', 'packaging')}</div>
        <details>
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-link">Weitere Angaben</summary>
          <div className="grid grid-cols-2 gap-3">
            {F('EAN', 'ean', { inputMode: 'numeric' })}{F('Hersteller', 'manufacturer')}{F('Verpackungseinheit', 'packType')}{F('Sortimentsblock', 'block')}{F('Gang', 'aisle')}{F('Regalposition', 'shelfPos')}
            <Field label="Regalreihenfolge">{(id) => <input id={id} className="field" inputMode="numeric" value={v.shelfOrder ?? ''} onChange={i('shelfOrder')} />}</Field>
            <Field label="Max. Regalmenge">{(id) => <input id={id} className="field" inputMode="numeric" value={v.maxShelf ?? ''} onChange={i('maxShelf')} />}</Field>
          </div>
        </details>
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-6 accent-navy" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} />Aktiv im Sortiment</label>
        {err && <p role="alert" className="font-semibold text-bad">{err}</p>}
        {canWrite && <Btn tone="ok" big icon="tick" onClick={() => void save()}>Speichern</Btn>}
        {canWrite && a.version > 0 && <Btn tone="danger" icon="trash" onClick={async () => { if (await del([a.id])) onClose(); }}>Artikel löschen</Btn>}
      </fieldset>
    </Modal>
  );
}

export function ArticlePicker({ onPick, onClose, hint = '' }: { onPick: (id: string) => void; onClose: () => void; hint?: string }) {
  const { d, ix } = useApp();
  const [q, setQ] = useState('');
  const [neu, setNeu] = useState(false);
  const act = Object.values(d.articles).filter((a) => a.active);
  const list = useMemo(() => {
    if (q.trim()) return filterArticles(act, q).sort(byShelf).slice(0, 30);
    const near = hint ? matchArticle({ words: tokenizeFor(hint, ix).flatMap((t) => (t.t === 'word' ? [t.w] : [])) }, ix).ids : [];
    return [...near.map((id) => d.articles[id]), ...act.filter((a) => !near.includes(a.id)).sort(byShelf)].slice(0, 30);
  }, [q, d.articles]);
  const words = hint.split(' ').filter(Boolean);
  if (neu) return <ArticleForm a={blankArticle({ brand: cap(words[0] ?? ''), name: words.slice(1).map(cap).join(' ') })} onClose={onClose} onSaved={onPick} />;
  return (
    <Modal title="Artikel wählen" onClose={onClose}>
      <input id="pick" autoFocus aria-label="Artikel suchen" className="field" placeholder="Marke oder Sorte" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="my-3 max-h-[46dvh] divide-y divide-line overflow-y-auto">
        {list.map((a) => <li key={a.id}><button type="button" className="min-h-13 w-full py-2 text-left text-lg font-semibold" onClick={() => onPick(a.id)}>{articleLabel(a, ix.byId.values())}</button></li>)}
        {!list.length && <li className="py-3 text-muted">Kein Treffer.</li>}
      </ul>
      <Btn icon="plus" className="w-full" onClick={() => setNeu(true)}>Neuen Artikel anlegen</Btn>
    </Modal>
  );
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
