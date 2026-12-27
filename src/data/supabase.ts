/** Verbindung zu Supabase. Ohne Zugangsdaten läuft die App nur im Demomodus. */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AppData } from '../core/types.ts';
import { RemoteError, type Remote } from './store.ts';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const sb: SupabaseClient | null = url && key ? createClient(url, key) : null;

export type Role = 'admin' | 'deputy' | 'viewer';
export interface Membership {
  marketId: string;
  market: string;
  name: string;
  role: Role;
}

export async function memberships(): Promise<Membership[]> {
  await sb!.rpc('accept_invites');
  const { data: u } = await sb!.auth.getSession();
  const { data, error } = await sb!.from('members').select('market_id, name, role, markets(name)').eq('user_id', u.session?.user.id ?? '');
  if (error) throw error;
  return (data as unknown as { market_id: string; name: string; role: Role; markets: { name: string } }[]).map((m) => ({ marketId: m.market_id, market: m.markets?.name ?? '', name: m.name, role: m.role }));
}

export function remoteFor(marketId: string): Remote {
  return {
    async load() {
      const { data, error } = await sb!.rpc('get_snapshot', { m: marketId });
      if (error) throw error;
      return data as AppData;
    },
    async send(op) {
      const { error } = await sb!.rpc('apply_op', { m: marketId, op });
      if (!error) return;
      const m = error.message.match(/LP_(CONFLICT|INVALID|DENIED): (.*)/);
      if (m) throw new RemoteError(m[1].toLowerCase() as 'conflict' | 'invalid' | 'denied', m[2]);
      // Verletzte Datenbankregel (Klasse 22/23): Wiederholen hilft nicht
      if (/^(22|23)/.test(error.code ?? '')) throw new RemoteError('invalid', 'Die Änderung passt nicht zu den Daten auf dem Server.');
      throw error;
    },
    subscribe(cb) {
      const ch = sb!
        .channel(`market-${marketId}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'applied_ops', filter: `market_id=eq.${marketId}` }, cb)
        .subscribe();
      return () => void sb!.removeChannel(ch);
    },
  };
}

/** Ist die Serverfunktion eingerichtet? null = gerade nicht feststellbar (kein Netz) */
export async function serverSpeechReady(): Promise<boolean | null> {
  try {
    // Unsere Funktion beantwortet GET mit 405; fehlt sie, meldet Supabase 404
    return (await fetch(`${url}/functions/v1/transcribe`, { headers: { apikey: key! } })).status === 405;
  } catch {
    return null;
  }
}

/** Ein Sprachstück an die Serverfunktion schicken; dort liegt der geheime Schlüssel. */
export async function transcribe(wav: Blob, marketId: string, terms: string[]): Promise<string> {
  const { data } = await sb!.auth.getSession();
  const f = new FormData();
  f.set('audio', wav, 'teil.wav');
  f.set('market', marketId);
  f.set('terms', JSON.stringify(terms));
  const r = await fetch(`${url}/functions/v1/transcribe`, { method: 'POST', body: f, headers: { apikey: key!, Authorization: `Bearer ${data.session?.access_token ?? ''}` } });
  if (r.status === 501 || r.status === 404) throw new Error('not_configured');
  if (!r.ok) throw new Error(`Spracherkennung: ${r.status}`);
  return ((await r.json()) as { text: string }).text;
}
