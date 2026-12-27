-- MYZOON Fedshi order integration
-- Run once in Supabase SQL Editor after mexo_orders_schema.sql and myzoon_admin_schema.sql.

alter table public.orders
  add column if not exists fedshi_order_id text,
  add column if not exists fedshi_external_order_id text,
  add column if not exists fedshi_status text,
  add column if not exists shipping_city text,
  add column if not exists shipping_district text,
  add column if not exists fedshi_created_at timestamptz;

create unique index if not exists orders_fedshi_external_order_id_uidx
  on public.orders(fedshi_external_order_id)
  where fedshi_external_order_id is not null;

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  fedshi_variant_id text not null,
  product_name text not null,
  sku text,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  created_at timestamptz not null default now()
);

create index if not exists order_items_order_id_idx on public.order_items(order_id);
alter table public.order_items enable row level security;

drop policy if exists "Customers read own order items" on public.order_items;
drop policy if exists "Admins read all order items" on public.order_items;
drop policy if exists "Customers and admins read order items" on public.order_items;
create policy "Customers and admins read order items" on public.order_items
  for select to authenticated using (
    public.myzoon_is_admin()
    or exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid()))
  );

drop policy if exists "Admins read all orders" on public.orders;
drop policy if exists "Customers read own orders" on public.orders;
drop policy if exists "Customers and admins read orders" on public.orders;
create policy "Customers and admins read orders" on public.orders
  for select to authenticated using (public.myzoon_is_admin() or (select auth.uid()) = user_id);

grant select on public.order_items to authenticated;
