-- Minimal stand-in for the Supabase pieces the migrations rely on. LOCAL THROWAWAY DATABASES ONLY.
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
-- Supabase Storage: only the bucket table the shop migration (20261207120000) writes to.
create schema storage;
create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
-- Phone column used by customer sign-in (Supabase stores it without the leading +).
alter table auth.users add column if not exists phone text;
