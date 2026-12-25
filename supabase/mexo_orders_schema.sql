-- MEXO customer, order and return-request foundation
-- Run this file in Supabase SQL Editor. Existing Firebase data/settings are untouched.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Upgrade an existing profiles table safely (CREATE TABLE IF NOT EXISTS
-- does not add columns to a table that already exists).
alter table public.profiles
  add column if not exists full_name text,
  add column if not exists phone text,
  add column if not exists avatar_url text,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  order_number text unique,
  status text not null default 'pending'
    check (status in ('pending','confirmed','processing','shipped','out_for_delivery','delivered','completed','cancelled','refunded')),
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  currency text not null default 'د.ع',
  shipping_name text,
  shipping_phone text,
  shipping_address text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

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

create index if not exists orders_user_created_idx on public.orders(user_id, created_at desc);
create index if not exists returns_user_created_idx on public.return_requests(user_id, created_at desc);
create index if not exists returns_order_idx on public.return_requests(order_id);

alter table public.profiles enable row level security;
alter table public.orders enable row level security;
alter table public.return_requests enable row level security;

-- A customer can read and update only their own profile.
drop policy if exists "Customers read own profile" on public.profiles;
create policy "Customers read own profile" on public.profiles
  for select to authenticated using (auth.uid() = id);
drop policy if exists "Customers update own profile" on public.profiles;
create policy "Customers update own profile" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

-- Orders are created/managed by trusted server-side admin processes.
-- Customers can only read their own orders.
drop policy if exists "Customers read own orders" on public.orders;
create policy "Customers read own orders" on public.orders
  for select to authenticated using (auth.uid() = user_id);

-- Customers can read their own return requests and submit a request only
-- for an order that belongs to them. Admin processing must use a trusted server.
drop policy if exists "Customers read own return requests" on public.return_requests;
create policy "Customers read own return requests" on public.return_requests
  for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Customers request returns for own orders" on public.return_requests;
create policy "Customers request returns for own orders" on public.return_requests
  for insert to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.orders o
      where o.id = order_id and o.user_id = auth.uid()
        and o.status in ('confirmed','processing','shipped','out_for_delivery','delivered','completed')
    )
  );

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

-- Backfill profiles for accounts that already exist.
insert into public.profiles (id, full_name, phone, avatar_url)
select
  u.id,
  coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'),
  u.raw_user_meta_data ->> 'phone',
  u.raw_user_meta_data ->> 'avatar_url'
from auth.users u
on conflict (id) do nothing;

-- Never expose service_role keys in the browser. Use server-side credentials
-- for creating orders, changing order status, and approving/rejecting returns.
