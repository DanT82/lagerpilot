// LagerPilot – Serverfunktion "transcribe"
// Wandelt ein kurzes Sprachstück in Text um. Speichert nichts.
// Geheimnis DEEPGRAM_API_KEY im Supabase-Dashboard unter Edge Functions > Secrets hinterlegen.
// Anderen Anbieter nutzen: nur die Funktion recognize() austauschen.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const MAX_BYTES = 2_000_000; // rund 60 Sekunden

async function recognize(audio: Blob, terms: string[], key: string): Promise<string> {
  const p = new URLSearchParams({ model: 'nova-3', language: 'de', punctuate: 'true', mip_opt_out: 'true' });
  for (const t of terms.slice(0, 90)) p.append('keyterm', t);
  // Server in der EU
  const r = await fetch(`https://api.eu.deepgram.com/v1/listen?${p}`, { method: 'POST', headers: { Authorization: `Token ${key}`, 'Content-Type': 'audio/wav' }, body: audio });
  if (!r.ok) throw new Error(`Deepgram ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const d = await r.json();
  return d?.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? '';
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  // Ohne Schlüssel meldet auch die Verfügbarkeitsprüfung (GET) 501, dann nutzt die App die Browser-Erkennung
  const key = Deno.env.get('DEEPGRAM_API_KEY');
  if (!key) return json({ error: 'not_configured' }, 501);
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  try {
    const form = await req.formData();
    const audio = form.get('audio');
    const market = String(form.get('market') ?? '');
    if (!(audio instanceof Blob) || !audio.size || audio.size > MAX_BYTES) return json({ error: 'audio' }, 400);
    if (!/^[0-9a-f-]{36}$/i.test(market)) return json({ error: 'market' }, 400);

    // Nur angemeldete Mitglieder mit Schreibrecht dürfen die Spracherkennung nutzen.
    const check = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/can_write`, {
      method: 'POST',
      headers: { apikey: req.headers.get('apikey') ?? '', Authorization: req.headers.get('Authorization') ?? '', 'Content-Type': 'application/json' },
      body: JSON.stringify({ m: market }),
    });
    if (!check.ok || (await check.json()) !== true) return json({ error: 'forbidden' }, 403);

    let terms: string[] = [];
    try {
      const t = JSON.parse(String(form.get('terms') ?? '[]'));
      if (Array.isArray(t)) terms = t.filter((x) => typeof x === 'string').map((x) => x.slice(0, 40));
    } catch { /* ohne Begriffsliste weiter */ }
    return json({ text: await recognize(audio, terms, key) });
  } catch (e) {
    console.error(e instanceof Error ? e.message : 'Fehler');
    return json({ error: 'recognition' }, 502);
  }
});
