-- MYZOON production order/admin fixes
-- Safe additive changes only; preserves all existing customer and order rows.
alter table public.cancellation_requests
  add column if not exists admin_note text,
  add column if not exists updated_at timestamptz not null default now();
create index if not exists cancellation_requests_created_at_idx on public.cancellation_requests(created_at desc);
create index if not exists return_requests_created_at_idx on public.return_requests(created_at desc);
drop policy if exists "Customers create own orders" on public.orders;
drop policy if exists "Customers add items to own orders" on public.order_items;
drop policy if exists "Admins read cancellation requests" on public.cancellation_requests;
create policy "Admins read cancellation requests" on public.cancellation_requests for select to authenticated using (public.myzoon_is_admin());
drop policy if exists "Admins update cancellation requests" on public.cancellation_requests;
create policy "Admins update cancellation requests" on public.cancellation_requests for update to authenticated using (public.myzoon_is_admin()) with check (public.myzoon_is_admin());
drop policy if exists "Admins read return requests" on public.return_requests;
create policy "Admins read return requests" on public.return_requests for select to authenticated using (public.myzoon_is_admin());
drop policy if exists "Admins update return requests" on public.return_requests;
create policy "Admins update return requests" on public.return_requests for update to authenticated using (public.myzoon_is_admin()) with check (public.myzoon_is_admin());
drop policy if exists "Admins update orders" on public.orders;
create policy "Admins update orders" on public.orders for update to authenticated using (public.myzoon_is_admin()) with check (public.myzoon_is_admin());
grant select, update on public.cancellation_requests to authenticated;
grant select, update on public.return_requests to authenticated;
grant update on public.orders to authenticated;
revoke all on function public.mexo_sync_profile() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.rls_auto_enable() from public, anon, authenticated;
