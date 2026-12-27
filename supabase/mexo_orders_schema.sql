-- MYZOON customer, order, cancellation and return-request foundation
-- Run after myzoon_admin_schema.sql. Existing rows are preserved.
-- Orders and order items are created only by the trusted Fedshi Edge Function.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists full_name text,
  add column if not exists phone text,
  add column if not exists avatar_url text,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  order_number bigint generated always as identity unique,
  status text not null default 'new'
    check (status in ('new','preparing','shipped','in_transit','delivered','cancelled')),
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  currency text not null default 'د.ع',
  customer_name text not null,
  customer_phone text not null,
  delivery_address text not null,
  shipping_name text,
  shipping_phone text,
  shipping_address text,
  shipping_city text,
  shipping_district text,
  notes text,
  fedshi_order_id text,
  fedshi_external_order_id text,
  fedshi_status text,
  fedshi_created_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists orders_fedshi_external_order_id_uidx
  on public.orders(fedshi_external_order_id)
  where fedshi_external_order_id is not null;

create table if not exists public.return_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  reason text not null,
  status text not null default 'requested'
    check (status in ('requested','approved','rejected','in_transit','received','refunded')),
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cancellation_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null,
  status text not null default 'requested',
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists orders_user_created_idx on public.orders(user_id, created_at desc);
create index if not exists returns_user_created_idx on public.return_requests(user_id, created_at desc);
create index if not exists returns_order_idx on public.return_requests(order_id);
create index if not exists cancellations_user_created_idx on public.cancellation_requests(user_id, created_at desc);
create index if not exists cancellations_order_idx on public.cancellation_requests(order_id);

create unique index if not exists cancellation_requests_one_open_per_order_idx
  on public.cancellation_requests(order_id)
  where status in ('requested','pending','approved');
create unique index if not exists return_requests_one_open_per_order_idx
  on public.return_requests(order_id)
  where status in ('requested','approved','in_transit','received','refunded');

alter table public.profiles enable row level security;
alter table public.orders enable row level security;
alter table public.return_requests enable row level security;
alter table public.cancellation_requests enable row level security;

drop policy if exists "Customers read own profile" on public.profiles;
create policy "Customers read own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
drop policy if exists "Customers update own profile" on public.profiles;
create policy "Customers update own profile" on public.profiles
  for update to authenticated using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

drop policy if exists "Customers read own orders" on public.orders;
create policy "Customers read own orders" on public.orders
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Customers read own return requests" on public.return_requests;
create policy "Customers read own return requests" on public.return_requests
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Customers request returns for own orders" on public.return_requests;
create policy "Customers request returns for own orders" on public.return_requests
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and status = 'requested'
    and exists (
      select 1 from public.orders o
      where o.id = order_id and o.user_id = (select auth.uid())
        and lower(o.status) = 'delivered'
    )
  );

drop policy if exists "Customers read own cancellation requests" on public.cancellation_requests;
drop policy if exists "Customers and admins read cancellation requests" on public.cancellation_requests;
create policy "Customers and admins read cancellation requests" on public.cancellation_requests
  for select to authenticated using (public.myzoon_is_admin() or (select auth.uid()) = user_id);
drop policy if exists "Customers request cancellation for own pending orders" on public.cancellation_requests;
create policy "Customers request cancellation for own pending orders" on public.cancellation_requests
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and status = 'requested'
    and exists (
      select 1 from public.orders o
      where o.id = order_id and o.user_id = (select auth.uid())
        and lower(o.status) in ('new','preparing')
    )
  );

grant select, update on public.profiles to authenticated;
grant select on public.orders to authenticated;
grant select, insert on public.return_requests to authenticated;
grant select, insert on public.cancellation_requests to authenticated;

-- Keep profile basics in sync with Supabase Auth metadata.
create or replace function public.mexo_sync_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, phone, avatar_url, updated_at)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    new.raw_user_meta_data ->> 'phone',
    new.raw_user_meta_data ->> 'avatar_url',
    now()
  )
  on conflict (id) do update set
    full_name = excluded.full_name,
    phone = excluded.phone,
    avatar_url = excluded.avatar_url,
    updated_at = now();
  return new;
end;
$$;

drop trigger if exists mexo_sync_profile_after_auth_change on auth.users;
create trigger mexo_sync_profile_after_auth_change
  after insert or update of raw_user_meta_data on auth.users
  for each row execute function public.mexo_sync_profile();

insert into public.profiles (id, full_name, phone, avatar_url)
select
  u.id,
  coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'),
  u.raw_user_meta_data ->> 'phone',
  u.raw_user_meta_data ->> 'avatar_url'
from auth.users u
on conflict (id) do nothing;

revoke all on function public.mexo_sync_profile() from public, anon, authenticated;
