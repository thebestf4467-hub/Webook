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
do $
begin
  if to_regprocedure('public.handle_new_user()') is not null then
    execute 'revoke all on function public.handle_new_user() from public, anon, authenticated';
  end if;
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke all on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end
$;

-- Restrict customer-submitted requests to pending requests on eligible orders.
drop policy if exists "Customers request cancellation for own pending orders" on public.cancellation_requests;
create policy "Customers request cancellation for own pending orders" on public.cancellation_requests
  for insert to authenticated
  with check (
    auth.uid() = user_id
    and status = 'requested'
    and exists (
      select 1 from public.orders o
      where o.id = order_id and o.user_id = auth.uid()
        and lower(o.status) in ('new','preparing')
    )
  );

drop policy if exists "Customers request returns for own orders" on public.return_requests;
create policy "Customers request returns for own orders" on public.return_requests
  for insert to authenticated
  with check (
    auth.uid() = user_id
    and status = 'requested'
    and exists (
      select 1 from public.orders o
      where o.id = order_id and o.user_id = auth.uid()
        and lower(o.status) = 'delivered'
    )
  );

create unique index if not exists cancellation_requests_one_open_per_order_idx
  on public.cancellation_requests(order_id)
  where status in ('requested','pending','approved');
create unique index if not exists return_requests_one_open_per_order_idx
  on public.return_requests(order_id)
  where status in ('requested','approved','in_transit','received','refunded');
