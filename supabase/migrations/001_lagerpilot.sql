-- LagerPilot 1.0 – komplettes Datenbankmodell
-- Im Supabase-Dashboard unter "SQL Editor" einfügen und einmal auf "Run" klicken.
-- Das Skript darf gefahrlos mehrfach ausgeführt werden.

-- ───────────── Märkte und Benutzer ─────────────
create table if not exists public.markets (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.members (
  market_id uuid not null references public.markets(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  role text not null check (role in ('admin','deputy','viewer')),
  created_at timestamptz not null default now(),
  primary key (market_id, user_id)
);

create table if not exists public.invites (
  market_id uuid not null references public.markets(id) on delete cascade,
  email text not null,
  name text not null,
  role text not null check (role in ('admin','deputy','viewer')),
  created_at timestamptz not null default now(),
  primary key (market_id, email)
);

-- ───────────── Artikelstamm ─────────────
create table if not exists public.articles (
  market_id uuid not null references public.markets(id) on delete cascade,
  id text not null,
  brand text not null check (length(trim(brand)) > 0),
  name text not null check (length(trim(name)) > 0),
  manufacturer text,
  ean text check (ean is null or ean ~ '^[0-9]*$'),
  size numeric,
  unit text,
  packaging text,
  pack_type text,
  units_per_pack integer check (units_per_pack is null or units_per_pack > 0),
  product_group text,
  block text,
  aisle text,
  shelf_pos text,
  shelf_order integer,
  max_shelf integer,
  aliases text[] not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  primary key (market_id, id)
);

-- ───────────── Rollis und Bestand ─────────────
create table if not exists public.rollis (
  market_id uuid not null references public.markets(id) on delete cascade,
  id text not null,
  number integer not null check (number > 0),
  label text not null default '',
  product_group text not null default '',
  location text not null default '',
  kind text not null default 'regular' check (kind in ('regular','promo','reserve','season','other')),
  notes text not null default '',
  status text not null default 'open' check (status in ('open','progress','done')),
  counted_at timestamptz,
  counted_by text,
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  deleted_at timestamptz,
  primary key (market_id, id)
);
create unique index if not exists rollis_number_unique on public.rollis (market_id, number) where deleted_at is null;

create table if not exists public.rolli_items (
  market_id uuid not null,
  rolli_id text not null,
  article_id text not null,
  qty integer not null check (qty > 0),
  primary key (market_id, rolli_id, article_id),
  foreign key (market_id, rolli_id) references public.rollis(market_id, id) on delete cascade,
  foreign key (market_id, article_id) references public.articles(market_id, id)
);

-- Historie: wird nur geschrieben, nie geändert
create table if not exists public.recordings (
  market_id uuid not null references public.markets(id) on delete cascade,
  id text not null,
  rolli_id text not null,
  rolli_number integer not null,
  mode text not null check (mode in ('full','add','correct','move','clear','restore')),
  lines jsonb not null,
  after jsonb not null,
  transcript text not null default '',
  duration_sec integer not null default 0,
  created_at timestamptz not null default now(),
  by_name text not null,
  primary key (market_id, id)
);
create index if not exists recordings_time on public.recordings (market_id, created_at desc);

create table if not exists public.open_positions (
  market_id uuid not null,
  id text not null,
  rolli_id text not null,
  mode text not null,
  raw text not null,
  qty numeric,
  packs boolean not null default false,
  extra integer not null default 0,
  candidates text[] not null default '{}',
  created_at timestamptz not null default now(),
  by_name text not null,
  primary key (market_id, id),
  foreign key (market_id, rolli_id) references public.rollis(market_id, id) on delete cascade
);

-- ───────────── Zähldurchgänge und Bestandskontrollen ─────────────
create table if not exists public.count_runs (
  market_id uuid not null references public.markets(id) on delete cascade,
  id text not null,
  scope text not null default '',
  started_at timestamptz not null,
  started_by text not null,
  completed_at timestamptz,
  snapshot jsonb,
  primary key (market_id, id)
);
create unique index if not exists count_runs_one_open on public.count_runs (market_id, scope) where completed_at is null;

create table if not exists public.stock_checks (
  market_id uuid not null references public.markets(id) on delete cascade,
  id text not null,
  title text not null,
  started_at timestamptz not null,
  by_name text not null,
  completed_at timestamptz,
  primary key (market_id, id)
);
create table if not exists public.stock_check_lines (
  market_id uuid not null,
  check_id text not null,
  article_id text not null,
  stock integer not null,
  shelf integer check (shelf >= 0),        -- NULL = noch nicht gezählt, NICHT null Stück
  extra integer check (extra >= 0),
  system integer,
  done boolean not null default false,
  primary key (market_id, check_id, article_id),
  foreign key (market_id, check_id) references public.stock_checks(market_id, id) on delete cascade,
  foreign key (market_id, article_id) references public.articles(market_id, id)
);

-- ───────────── Schutz vor Doppelbuchung und Änderungsprotokoll ─────────────
create table if not exists public.applied_ops (
  market_id uuid not null references public.markets(id) on delete cascade,
  id text not null,
  kind text not null,
  by_user uuid,
  by_name text not null default '',
  at timestamptz not null default now(),
  payload jsonb not null,
  primary key (market_id, id)
);
create index if not exists applied_ops_time on public.applied_ops (market_id, at desc);

-- ───────────── Zugriffsregeln (Row Level Security) ─────────────
create or replace function public.member_role(m uuid) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.members where market_id = m and user_id = (select auth.uid())
$$;
create or replace function public.can_write(m uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.member_role(m) in ('admin','deputy'), false)
$$;

alter table public.markets enable row level security;
alter table public.members enable row level security;
alter table public.invites enable row level security;
drop policy if exists read_own on public.markets;
create policy read_own on public.markets for select to authenticated using (public.member_role(id) is not null);
drop policy if exists read_own on public.members;
create policy read_own on public.members for select to authenticated using (public.member_role(market_id) is not null);
drop policy if exists admin_all on public.members;
create policy admin_all on public.members for update to authenticated using (public.member_role(market_id) = 'admin') with check (public.member_role(market_id) = 'admin');
drop policy if exists admin_del on public.members;
create policy admin_del on public.members for delete to authenticated using (public.member_role(market_id) = 'admin' and user_id <> (select auth.uid()));
drop policy if exists admin_all on public.invites;
create policy admin_all on public.invites for all to authenticated using (public.member_role(market_id) = 'admin') with check (public.member_role(market_id) = 'admin');

do $$
declare t text;
begin
  foreach t in array array['articles','rollis','rolli_items','recordings','open_positions','count_runs','stock_checks','stock_check_lines','applied_ops'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists read_own on public.%I', t);
    execute format('create policy read_own on public.%I for select to authenticated using (public.member_role(market_id) is not null)', t);
    -- Geschrieben wird ausschließlich über die geprüfte Funktion apply_op.
    execute format('revoke insert, update, delete, truncate on public.%I from anon, authenticated', t);
    execute format('revoke select on public.%I from anon', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
revoke all on public.markets, public.members, public.invites from anon;
revoke insert, update, delete, truncate on public.markets from authenticated;
revoke insert, truncate on public.members from authenticated;
revoke update on public.members from authenticated;
grant select, delete on public.members to authenticated;
grant update (name, role) on public.members to authenticated;
grant select on public.markets to authenticated;
grant select, insert, update, delete on public.invites to authenticated;

-- ───────────── Anmeldung am Markt ─────────────
create or replace function public.create_market(market_name text, user_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare m uuid;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  if exists (select 1 from public.members where user_id = auth.uid()) then raise exception 'Du gehörst bereits zu einem Markt'; end if;
  insert into public.markets(name) values (market_name) returning id into m;
  insert into public.members(market_id, user_id, name, role) values (m, auth.uid(), user_name, 'admin');
  return m;
end $$;

-- Löst Einladungen ein. Nur bestätigte E-Mail-Adressen zählen.
create or replace function public.accept_invites() returns integer
language plpgsql security definer set search_path = '' as $$
declare mail text; n integer;
begin
  select lower(email) into mail from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if mail is null then return 0; end if;
  insert into public.members(market_id, user_id, name, role)
    select market_id, auth.uid(), name, role from public.invites where lower(email) = mail
    on conflict do nothing;
  get diagnostics n = row_count;
  delete from public.invites where lower(email) = mail;
  return n;
end $$;

-- ───────────── Alle Daten eines Marktes in einem Abruf ─────────────
create or replace function public.get_snapshot(m uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
select jsonb_build_object(
  'settings', (select settings from public.markets where id = m),
  'articles', coalesce((select jsonb_object_agg(id, jsonb_build_object(
      'id', id, 'brand', brand, 'name', name, 'manufacturer', manufacturer, 'ean', ean, 'size', size, 'unit', unit, 'packaging', packaging,
      'packType', pack_type, 'unitsPerPack', units_per_pack, 'group', product_group, 'block', block, 'aisle', aisle, 'shelfPos', shelf_pos,
      'shelfOrder', shelf_order, 'maxShelf', max_shelf, 'aliases', to_jsonb(aliases), 'active', active, 'createdAt', created_at, 'updatedAt', updated_at, 'version', version))
    from public.articles where market_id = m), '{}'::jsonb),
  'rollis', coalesce((select jsonb_object_agg(r.id, jsonb_build_object(
      'id', r.id, 'number', r.number, 'label', r.label, 'group', r.product_group, 'location', r.location, 'kind', r.kind, 'notes', r.notes, 'status', r.status,
      'countedAt', r.counted_at, 'countedBy', r.counted_by, 'updatedAt', r.updated_at, 'version', r.version, 'deletedAt', r.deleted_at,
      'items', coalesce((select jsonb_object_agg(i.article_id, i.qty) from public.rolli_items i where i.market_id = m and i.rolli_id = r.id), '{}'::jsonb)))
    from public.rollis r where r.market_id = m), '{}'::jsonb),
  'recordings', coalesce((select jsonb_agg(x.j order by x.created_at, x.id) from (
      select created_at, id, jsonb_build_object('id', id, 'rolliId', rolli_id, 'rolliNumber', rolli_number, 'mode', mode, 'lines', lines, 'after', after,
        'transcript', transcript, 'durationSec', duration_sec, 'createdAt', created_at, 'by', by_name) as j
      from public.recordings where market_id = m order by created_at desc, id desc limit 1500) x), '[]'::jsonb),
  'open', coalesce((select jsonb_object_agg(id, jsonb_build_object('id', id, 'rolliId', rolli_id, 'mode', mode, 'raw', raw, 'qty', qty, 'packs', packs, 'extra', extra,
      'candidates', to_jsonb(candidates), 'createdAt', created_at, 'by', by_name)) from public.open_positions where market_id = m), '{}'::jsonb),
  'runs', coalesce((select jsonb_object_agg(id, jsonb_build_object('id', id, 'scope', scope, 'startedAt', started_at, 'startedBy', started_by,
      'completedAt', completed_at, 'snapshot', snapshot)) from public.count_runs where market_id = m), '{}'::jsonb),
  'checks', coalesce((select jsonb_object_agg(c.id, jsonb_build_object('id', c.id, 'title', c.title, 'startedAt', c.started_at, 'by', c.by_name, 'completedAt', c.completed_at,
      'lines', coalesce((select jsonb_object_agg(l.article_id, jsonb_build_object('articleId', l.article_id, 'stock', l.stock, 'shelf', l.shelf, 'extra', l.extra, 'system', l.system, 'done', l.done))
        from public.stock_check_lines l where l.market_id = m and l.check_id = c.id), '{}'::jsonb))) from public.stock_checks c where c.market_id = m), '{}'::jsonb)
)
$$;

-- ───────────── Interne Helfer ─────────────
create or replace function public.lp_items(m uuid, r text) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(article_id, qty), '{}'::jsonb) from public.rolli_items where market_id = m and rolli_id = r
$$;

create or replace function public.lp_book(m uuid, r text, p_mode text, p_lines jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from jsonb_each_text(p_lines) l where l.value !~ '^[0-9]{1,7}$') then
    raise exception 'LP_INVALID: Mengen müssen ganze Zahlen ab 0 sein.';
  end if;
  if p_mode in ('full','clear','restore') then
    delete from public.rolli_items where market_id = m and rolli_id = r;
  end if;
  if p_mode = 'clear' then return; end if;
  if p_mode = 'add' then
    insert into public.rolli_items as i (market_id, rolli_id, article_id, qty)
      select m, r, key, value::int from jsonb_each_text(p_lines) where value::int > 0
      on conflict (market_id, rolli_id, article_id) do update set qty = i.qty + excluded.qty;
  else
    delete from public.rolli_items where market_id = m and rolli_id = r and article_id in (select key from jsonb_each_text(p_lines) where value::int = 0);
    insert into public.rolli_items as i (market_id, rolli_id, article_id, qty)
      select m, r, key, value::int from jsonb_each_text(p_lines) where value::int > 0
      on conflict (market_id, rolli_id, article_id) do update set qty = excluded.qty;
  end if;
end $$;

create or replace function public.lp_article(m uuid, a jsonb, t timestamptz) returns void
language plpgsql set search_path = '' as $$
declare cur integer;
begin
  select version into cur from public.articles where market_id = m and id = a->>'id' for update;
  if cur is not null and cur <> (a->>'version')::int then
    raise exception 'LP_CONFLICT: „% %“ wurde inzwischen geändert.', a->>'brand', a->>'name';
  end if;
  insert into public.articles (market_id, id, brand, name, manufacturer, ean, size, unit, packaging, pack_type, units_per_pack, product_group, block, aisle,
      shelf_pos, shelf_order, max_shelf, aliases, active, created_at, updated_at, version)
  values (m, a->>'id', a->>'brand', a->>'name', a->>'manufacturer', nullif(a->>'ean',''), (a->>'size')::numeric, a->>'unit', a->>'packaging', a->>'packType',
      (a->>'unitsPerPack')::int, a->>'group', a->>'block', a->>'aisle', a->>'shelfPos', (a->>'shelfOrder')::int, (a->>'maxShelf')::int,
      coalesce((select array_agg(x) from jsonb_array_elements_text(a->'aliases') x), '{}'), coalesce((a->>'active')::boolean, true),
      coalesce((a->>'createdAt')::timestamptz, t), t, (a->>'version')::int + 1)
  on conflict (market_id, id) do update set brand = excluded.brand, name = excluded.name, manufacturer = excluded.manufacturer, ean = excluded.ean,
      size = excluded.size, unit = excluded.unit, packaging = excluded.packaging, pack_type = excluded.pack_type, units_per_pack = excluded.units_per_pack,
      product_group = excluded.product_group, block = excluded.block, aisle = excluded.aisle, shelf_pos = excluded.shelf_pos, shelf_order = excluded.shelf_order,
      max_shelf = excluded.max_shelf, aliases = excluded.aliases, active = excluded.active, updated_at = excluded.updated_at, version = excluded.version;
end $$;

-- ───────────── Einziger Schreibweg der App ─────────────
-- Jede Änderung trägt eine eindeutige ID. Kommt sie nach einem Verbindungs-
-- abbruch ein zweites Mal an, passiert nichts.
create or replace function public.apply_op(m uuid, op jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  k text := op->>'kind';
  who text;
  t timestamptz := least((op->>'at')::timestamptz, now());
  r public.rollis%rowtype;
  r2 public.rollis%rowtype;
  o public.open_positions%rowtype;
  run public.count_runs%rowtype;
  l jsonb;
  have integer;
  missing integer;
  md text;
begin
  if not public.can_write(m) then raise exception 'LP_DENIED: Keine Schreibrechte.'; end if;
  select name into who from public.members where market_id = m and user_id = auth.uid();

  insert into public.applied_ops(market_id, id, kind, by_user, by_name, at, payload)
    values (m, op->>'id', k, auth.uid(), who, t, op - 'kind' - 'id' - 'at' - 'by')
    on conflict do nothing;
  if not found then return 'duplicate'; end if;

  if k = 'article' then
    perform public.lp_article(m, op->'row', t);

  elsif k = 'articles' then
    for l in select * from jsonb_array_elements(op->'rows') loop perform public.lp_article(m, l, t); end loop;

  elsif k = 'rolli' then
    l := op->'row';
    select * into r from public.rollis where market_id = m and id = l->>'id' for update;
    if found and r.version <> (op->>'expected')::int then raise exception 'LP_CONFLICT: Rolli % wurde inzwischen geändert.', r.number; end if;
    if exists (select 1 from public.rollis where market_id = m and number = (l->>'number')::int and deleted_at is null and id <> l->>'id') then
      raise exception 'LP_INVALID: Rolli % gibt es schon.', l->>'number';
    end if;
    insert into public.rollis (market_id, id, number, label, product_group, location, kind, notes, status, updated_at, version)
      values (m, l->>'id', (l->>'number')::int, l->>'label', l->>'group', l->>'location', l->>'kind', l->>'notes', l->>'status', t, 1)
    on conflict (market_id, id) do update set number = excluded.number, label = excluded.label, product_group = excluded.product_group, location = excluded.location,
      kind = excluded.kind, notes = excluded.notes, status = excluded.status, updated_at = t, version = public.rollis.version + 1;

  elsif k = 'rolli_delete' then
    select * into r from public.rollis where market_id = m and id = op->>'rolliId' for update;
    if not found then raise exception 'LP_INVALID: Rolli nicht gefunden.'; end if;
    if not (op->>'deleted')::boolean and exists (select 1 from public.rollis where market_id = m and number = r.number and deleted_at is null and id <> r.id) then
      raise exception 'LP_INVALID: Rolli % gibt es schon.', r.number;
    end if;
    update public.rollis set deleted_at = case when (op->>'deleted')::boolean then t end, version = version + 1, updated_at = t where market_id = m and id = r.id;

  elsif k = 'book' then
    md := op->>'mode';
    if md not in ('full','add','correct','clear','restore') then raise exception 'LP_INVALID: Unbekannte Buchungsart.'; end if;
    select * into r from public.rollis where market_id = m and id = op->>'rolliId' for update;
    if not found or r.deleted_at is not null then raise exception 'LP_INVALID: Rolli nicht gefunden.'; end if;
    if md <> 'add' and op->>'expected' is not null and (op->>'expected')::int <> r.version then
      raise exception 'LP_CONFLICT: Rolli % wurde inzwischen von % geändert.', r.number,
        coalesce((select by_name from public.recordings where market_id = m and rolli_id = r.id order by created_at desc limit 1), 'jemand anderem');
    end if;
    perform public.lp_book(m, r.id, md, op->'lines');
    if md in ('full','clear','restore') then delete from public.open_positions where market_id = m and rolli_id = r.id; end if;
    insert into public.open_positions (market_id, id, rolli_id, mode, raw, qty, packs, extra, candidates, created_at, by_name)
      select m, x->>'id', r.id, x->>'mode', x->>'raw', (x->>'qty')::numeric, (x->>'packs')::boolean, coalesce((x->>'extra')::int, 0),
        coalesce((select array_agg(c) from jsonb_array_elements_text(x->'candidates') c), '{}'), t, who
      from jsonb_array_elements(coalesce(op->'open', '[]'::jsonb)) x;
    update public.rollis set version = version + 1, updated_at = t, status = 'done',
      counted_at = case when md in ('full','clear') then t else counted_at end,
      counted_by = case when md in ('full','clear') then who else counted_by end
      where market_id = m and id = r.id;
    insert into public.recordings values (m, op->>'id', r.id, r.number, md, op->'lines', public.lp_items(m, r.id), coalesce(op->>'transcript',''),
      coalesce((op->>'durationSec')::numeric::int, 0), t, who);

  elsif k = 'move' then
    -- feste Reihenfolge der Sperren verhindert gegenseitiges Blockieren
    perform 1 from public.rollis where market_id = m and id in (op->>'fromId', op->>'toId') order by id for update;
    select * into r from public.rollis where market_id = m and id = op->>'fromId';
    select * into r2 from public.rollis where market_id = m and id = op->>'toId' and deleted_at is null;
    if r.id is null or r2.id is null or r.id = r2.id or (op->>'qty')::int <= 0 then raise exception 'LP_INVALID: Verschieben nicht möglich.'; end if;
    select qty into have from public.rolli_items where market_id = m and rolli_id = r.id and article_id = op->>'articleId';
    if coalesce(have, 0) < (op->>'qty')::int then
      raise exception 'LP_CONFLICT: Auf Rolli % sind nur noch % Stück hinterlegt.', r.number, coalesce(have, 0);
    end if;
    perform public.lp_book(m, r.id, 'correct', jsonb_build_object(op->>'articleId', have - (op->>'qty')::int));
    perform public.lp_book(m, r2.id, 'add', jsonb_build_object(op->>'articleId', (op->>'qty')::int));
    update public.rollis set version = version + 1, updated_at = t where market_id = m and id in (r.id, r2.id);
    insert into public.recordings values
      (m, op->>'id', r.id, r.number, 'move', jsonb_build_object(op->>'articleId', (op->>'qty')::int), public.lp_items(m, r.id), format('Verschoben nach Rolli %s', r2.number), 0, t, who),
      (m, (op->>'id') || ':b', r2.id, r2.number, 'move', jsonb_build_object(op->>'articleId', (op->>'qty')::int), public.lp_items(m, r2.id), format('Verschoben von Rolli %s', r.number), 0, t, who);

  elsif k = 'open_resolve' then
    delete from public.open_positions where market_id = m and id = op->>'openId' returning * into o;
    if o.id is null then return 'gone'; end if;
    if op->>'articleId' is not null then
      select * into r from public.rollis where market_id = m and id = o.rolli_id for update;
      md := case when o.mode = 'correct' then 'correct' else 'add' end;
      l := jsonb_build_object(op->>'articleId', (op->>'qty')::int);
      perform public.lp_book(m, r.id, md, l);
      update public.rollis set version = version + 1, updated_at = t where market_id = m and id = r.id;
      insert into public.recordings values (m, op->>'id', r.id, r.number, md, l, public.lp_items(m, r.id), format('Geklärt: „%s“', o.raw), 0, t, who);
    end if;

  elsif k = 'run_start' then
    if exists (select 1 from public.count_runs where market_id = m and scope = op->'run'->>'scope' and completed_at is null) then
      raise exception 'LP_INVALID: Dieser Zähldurchgang läuft bereits.';
    end if;
    insert into public.count_runs(market_id, id, scope, started_at, started_by) values (m, op->'run'->>'id', op->'run'->>'scope', t, who);

  elsif k = 'run_cancel' then
    delete from public.count_runs where market_id = m and id = op->>'runId' and completed_at is null;

  elsif k = 'run_finish' then
    select * into run from public.count_runs where market_id = m and id = op->>'runId' for update;
    if run.id is null or run.completed_at is not null then return 'gone'; end if;
    select count(*) into missing from public.rollis x where x.market_id = m and x.deleted_at is null and (run.scope = '' or x.product_group = run.scope)
      and (x.counted_at is null or x.counted_at < run.started_at or exists (select 1 from public.open_positions p where p.market_id = m and p.rolli_id = x.id));
    if missing > 0 then raise exception 'LP_INVALID: Es fehlen noch % Rollis.', missing; end if;
    with it as (
      select i.rolli_id, i.article_id, i.qty, coalesce(nullif(a.product_group, ''), 'Ohne Gruppe') g
      from public.rolli_items i join public.rollis x on x.market_id = m and x.id = i.rolli_id and x.deleted_at is null and (run.scope = '' or x.product_group = run.scope)
      join public.articles a on a.market_id = m and a.id = i.article_id where i.market_id = m)
    update public.count_runs set completed_at = t, snapshot = jsonb_build_object(
      'rollis', (select count(distinct rolli_id) from it), 'units', (select coalesce(sum(qty), 0) from it), 'articles', (select count(distinct article_id) from it),
      'byArticle', coalesce((select jsonb_object_agg(article_id, n) from (select article_id, sum(qty) n from it group by 1) z), '{}'::jsonb),
      'byGroup', coalesce((select jsonb_object_agg(g, n) from (select g, sum(qty) n from it group by 1) z), '{}'::jsonb))
      where market_id = m and id = run.id;

  elsif k = 'check_start' then
    insert into public.stock_checks(market_id, id, title, started_at, by_name) values (m, op->>'checkId', op->>'title', t, who);
    insert into public.stock_check_lines(market_id, check_id, article_id, stock, shelf, extra, system, done)
      select m, op->>'checkId', x->>'articleId', (x->>'stock')::int, (x->>'shelf')::int, (x->>'extra')::int, (x->>'system')::int, (x->>'done')::boolean
      from jsonb_array_elements(op->'lines') x;

  elsif k = 'check_line' then
    l := op->'line';
    insert into public.stock_check_lines(market_id, check_id, article_id, stock, shelf, extra, system, done)
      values (m, op->>'checkId', l->>'articleId', (l->>'stock')::int, (l->>'shelf')::int, (l->>'extra')::int, (l->>'system')::int, (l->>'done')::boolean)
      on conflict (market_id, check_id, article_id) do update set stock = excluded.stock, shelf = excluded.shelf, extra = excluded.extra, system = excluded.system, done = excluded.done;

  elsif k = 'check_finish' then
    update public.stock_checks set completed_at = t where market_id = m and id = op->>'checkId';

  elsif k = 'settings' then
    if public.member_role(m) <> 'admin' then raise exception 'LP_DENIED: Nur Administratoren dürfen Einstellungen ändern.'; end if;
    update public.markets set settings = op->'settings' where id = m;

  else
    raise exception 'LP_INVALID: Unbekannte Änderung %', k;
  end if;
  return 'ok';
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.member_role(uuid), public.can_write(uuid), public.create_market(text, text), public.accept_invites(), public.get_snapshot(uuid), public.apply_op(uuid, jsonb) to authenticated;
revoke execute on function public.lp_items(uuid, text), public.lp_book(uuid, text, text, jsonb), public.lp_article(uuid, jsonb, timestamptz) from authenticated;

-- ───────────── Live-Abgleich zwischen Geräten ─────────────
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'applied_ops') then
    alter publication supabase_realtime add table public.applied_ops;
  end if;
end $$;
