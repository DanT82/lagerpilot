-- LagerPilot 1.0.1 – Artikel löschen
-- Nach 001 ausführen. Darf mehrfach laufen.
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

  elsif k = 'articles_delete' then
    if jsonb_typeof(op->'ids') <> 'array' then raise exception 'LP_INVALID: Keine Artikel angegeben.'; end if;
    -- Artikel mit Bestand oder Historie bleiben erhalten und werden nur ausgeblendet
    update public.articles a set active = false, version = version + 1, updated_at = t
      where a.market_id = m and a.id in (select jsonb_array_elements_text(op->'ids')) and (
        exists (select 1 from public.rolli_items i where i.market_id = m and i.article_id = a.id)
        or exists (select 1 from public.stock_check_lines c where c.market_id = m and c.article_id = a.id)
        or exists (select 1 from public.recordings x where x.market_id = m and (x.after ? a.id or x.lines ? a.id)));
    delete from public.articles a
      where a.market_id = m and a.id in (select jsonb_array_elements_text(op->'ids'))
        and not exists (select 1 from public.rolli_items i where i.market_id = m and i.article_id = a.id)
        and not exists (select 1 from public.stock_check_lines c where c.market_id = m and c.article_id = a.id)
        and not exists (select 1 from public.recordings x where x.market_id = m and (x.after ? a.id or x.lines ? a.id));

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
