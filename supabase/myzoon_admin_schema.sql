-- MYZOON Admin foundation
-- Run once in Supabase SQL Editor. Admin access is restricted to the allowlisted email.
create table if not exists public.myzoon_admin_allowlist (
  email text primary key check (email = lower(email))
);
insert into public.myzoon_admin_allowlist(email)
values ('thebestf4467@gmail.com')
on conflict (email) do nothing;

create or replace function public.myzoon_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.myzoon_admin_allowlist a
    where a.email = lower(coalesce(auth.jwt() ->> 'email',''))
  );
$$;
revoke all on function public.myzoon_is_admin() from public;
grant execute on function public.myzoon_is_admin() to authenticated;

create table if not exists public.myzoon_products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null default 'عام',
  description text,
  image_url text,
  price numeric(12,2) not null default 0 check (price >= 0),
  stock integer not null default 0 check (stock >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.myzoon_products enable row level security;
drop policy if exists "Public can read active MYZOON products" on public.myzoon_products;
create policy "Public can read active MYZOON products" on public.myzoon_products
  for select to anon, authenticated using (active = true or public.myzoon_is_admin());
drop policy if exists "Admins manage MYZOON products" on public.myzoon_products;
drop policy if exists "Admins insert MYZOON products" on public.myzoon_products;
create policy "Admins insert MYZOON products" on public.myzoon_products
  for insert to authenticated with check (public.myzoon_is_admin());
drop policy if exists "Admins update MYZOON products" on public.myzoon_products;
create policy "Admins update MYZOON products" on public.myzoon_products
  for update to authenticated using (public.myzoon_is_admin()) with check (public.myzoon_is_admin());
drop policy if exists "Admins delete MYZOON products" on public.myzoon_products;
create policy "Admins delete MYZOON products" on public.myzoon_products
  for delete to authenticated using (public.myzoon_is_admin());

create table if not exists public.myzoon_site_visits (
  id bigint generated always as identity primary key,
  visited_at timestamptz not null default now(),
  page_path text not null default '/',
  visitor_key text,
  event_type text not null default 'visit' check (event_type in ('visit','login')),
  user_id uuid references auth.users(id) on delete set null
);
create index if not exists myzoon_site_visits_visited_at_idx on public.myzoon_site_visits(visited_at desc);
create index if not exists myzoon_site_visits_event_time_idx on public.myzoon_site_visits(event_type, visited_at desc);
alter table public.myzoon_site_visits enable row level security;
drop policy if exists "Public can record visits" on public.myzoon_site_visits;
create policy "Public can record visits" on public.myzoon_site_visits
  for insert to anon, authenticated
  with check (
    (event_type = 'visit' and user_id is null and visitor_key is not null)
    or (event_type = 'login' and user_id = (select auth.uid()) and visitor_key is not null)
  );
drop policy if exists "Admins read visits" on public.myzoon_site_visits;
create policy "Admins read visits" on public.myzoon_site_visits
  for select to authenticated using (public.myzoon_is_admin());

create or replace function public.myzoon_admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare result jsonb;
begin
  if not public.myzoon_is_admin() then raise exception 'not_authorized'; end if;
  select jsonb_build_object(
    'users', (select count(*) from auth.users),
    'products', (select count(*) from public.myzoon_products),
    'active_products', (select count(*) from public.myzoon_products where active),
    'orders', (select count(*) from public.orders),
    'visits', (select count(*) from public.myzoon_site_visits where event_type = 'visit'),
    'visits_today', (select count(*) from public.myzoon_site_visits where event_type = 'visit' and visited_at >= date_trunc('day', now())),
    'unique_visitors', (select count(distinct visitor_key) from public.myzoon_site_visits where event_type = 'visit' and visitor_key is not null),
    'logins', (select count(*) from public.myzoon_site_visits where event_type = 'login'),
    'logins_today', (select count(*) from public.myzoon_site_visits where event_type = 'login' and visited_at >= date_trunc('day', now())),
    'sales', (select coalesce(sum(total_amount),0) from public.orders where status not in ('cancelled','refunded'))
  ) into result;
  return result;
end;
$$;
revoke all on function public.myzoon_admin_overview() from public;
grant execute on function public.myzoon_admin_overview() to authenticated;

create or replace function public.myzoon_admin_users()
returns table(id uuid, email text, full_name text, phone text, created_at timestamptz, last_sign_in_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.myzoon_is_admin() then raise exception 'not_authorized'; end if;
  return query
  select u.id, u.email::text,
    coalesce(p.full_name, u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'),
    coalesce(p.phone, u.raw_user_meta_data ->> 'phone'),
    u.created_at, u.last_sign_in_at
  from auth.users u
  left join public.profiles p on p.id = u.id
  order by u.created_at desc
  limit 500;
end;
$$;
revoke all on function public.myzoon_admin_users() from public;
grant execute on function public.myzoon_admin_users() to authenticated;
