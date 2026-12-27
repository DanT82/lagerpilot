\set ON_ERROR_STOP on
-- Nachbildung der Supabase-Umgebung für lokale Tests
create role anon nologin; create role authenticated nologin;
create schema auth;
create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
create publication supabase_realtime;
insert into auth.users values
 ('00000000-0000-0000-0000-000000000001','daniel@test.de',now()),
 ('00000000-0000-0000-0000-000000000002','philipp@test.de',now()),
 ('00000000-0000-0000-0000-000000000003','fremd@test.de',now()),
 ('00000000-0000-0000-0000-000000000004','lesen@test.de',now()),
 ('00000000-0000-0000-0000-000000000005','Unbestaetigt@test.de',null);
