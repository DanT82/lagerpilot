-- LagerPilot 1.0.2 – tägliche Sicherung innerhalb der Datenbank (30 Tage)
-- Schützt vor Versehen in der App, ersetzt aber keine Sicherung außerhalb von Supabase.
create extension if not exists pg_cron;
create schema if not exists lp_backup;
revoke all on schema lp_backup from public, anon, authenticated;
create table if not exists lp_backup.snapshots (
  market_id uuid not null,
  day date not null default current_date,
  taken_at timestamptz not null default now(),
  data jsonb not null,
  primary key (market_id, day)
);
alter table lp_backup.snapshots enable row level security;
revoke all on lp_backup.snapshots from public, anon, authenticated;

create or replace function lp_backup.take() returns integer
language plpgsql set search_path = '' as $$
declare n integer;
begin
  insert into lp_backup.snapshots (market_id, data)
    select id, public.get_snapshot(id) from public.markets
    on conflict (market_id, day) do update set data = excluded.data, taken_at = now();
  get diagnostics n = row_count;
  delete from lp_backup.snapshots where day < current_date - 30;
  return n;
end $$;
revoke all on function lp_backup.take() from public, anon, authenticated;

select cron.schedule('lagerpilot-sicherung', '15 2 * * *', 'select lp_backup.take()');
