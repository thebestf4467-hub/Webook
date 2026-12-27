-- MYZOON production order/admin fixes
-- Safe additive changes only; preserves all existing customer and order rows.

-- Align visit tracking with the fields already sent by the storefront.
alter table public.myzoon_site_visits
  add column if not exists event_type text,
  add column if not exists user_id uuid references auth.users(id) on delete set null;
update public.myzoon_site_visits set event_type = 'visit' where event_type is null;
alter table public.myzoon_site_visits
  alter column event_type set default 'visit',
  alter column event_type set not null;
do $
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.myzoon_site_visits'::regclass
      and conname = 'myzoon_site_visits_event_type_check'
  ) then
    alter table public.myzoon_site_visits
      add constraint myzoon_site_visits_event_type_check
      check (event_type in ('visit', 'login'));
  end if;
end
$;
create index if not exists myzoon_site_visits_event_time_idx
  on public.myzoon_site_visits(event_type, visited_at desc);
create index if not exists cancellation_requests_user_id_idx
  on public.cancellation_requests(user_id);

create index if not exists myzoon_site_visits_user_id_idx
  on public.myzoon_site_visits(user_id);
alter table public.myzoon_site_visits enable row level security;
drop policy if exists "Public can record visits" on public.myzoon_site_visits;
create policy "Public can record visits" on public.myzoon_site_visits
  for insert to anon, authenticated
  with check (
    (event_type = 'visit' and user_id is null and visitor_key is not null)
    or (event_type = 'login' and user_id = (select auth.uid()) and visitor_key is not null)
  );

-- Keep the admin dashboard response aligned with the fields it displays.
create or replace function public.myzoon_admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $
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
$;
revoke all on function public.myzoon_admin_overview() from public;
grant execute on function public.myzoon_admin_overview() to authenticated;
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

-- The admin-push Edge Function reads request rows with the service_role client.
-- Grant read-only access; request writes still go through authenticated RLS policies.
do $
begin
  if to_regclass('public.cancellation_requests') is not null then
    execute 'grant select on public.cancellation_requests to service_role';
  end if;
  if to_regclass('public.return_requests') is not null then
    execute 'grant select on public.return_requests to service_role';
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

-- Consolidate read policies and avoid per-row auth.uid() evaluation.
drop policy if exists "Admins read all orders" on public.orders;
drop policy if exists "Customers read own orders" on public.orders;
drop policy if exists "Customers and admins read orders" on public.orders;
create policy "Customers and admins read orders" on public.orders
  for select to authenticated
  using (public.myzoon_is_admin() or (select auth.uid()) = user_id);

drop policy if exists "Admins read all order items" on public.order_items;
drop policy if exists "Customers read own order items" on public.order_items;
drop policy if exists "Customers and admins read order items" on public.order_items;
create policy "Customers and admins read order items" on public.order_items
  for select to authenticated
  using (
    public.myzoon_is_admin()
    or exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid()))
  );

drop policy if exists "Admins read cancellation requests" on public.cancellation_requests;
drop policy if exists "Customers read own cancellation requests" on public.cancellation_requests;
drop policy if exists "Customers and admins read cancellation requests" on public.cancellation_requests;
create policy "Customers and admins read cancellation requests" on public.cancellation_requests
  for select to authenticated
  using (public.myzoon_is_admin() or (select auth.uid()) = user_id);

drop policy if exists "Admins read return requests" on public.return_requests;
drop policy if exists "Customers read own return requests" on public.return_requests;
drop policy if exists "Customers and admins read return requests" on public.return_requests
  for select to authenticated
  using (public.myzoon_is_admin() or (select auth.uid()) = user_id);

drop policy if exists "Admins manage MYZOON products" on public.myzoon_products;
drop policy if exists "Admins insert MYZOON products" on public.myzoon_products;
create policy "Admins insert MYZOON products" on public.myzoon_products
  for insert to authenticated with check (public.myzoon_is_admin());
drop policy if exists "Admins update MYZOON products" on public.myzoon_products;
create policy "Admins update MYZOON products"
  for update to authenticated using (public.myzoon_is_admin()) with check (public.myzoon_is_admin());
drop policy if exists "Admins delete MYZOON products" on public.myzoon_products;
create policy "Admins delete MYZOON products"
  for delete to authenticated using (public.myzoon_is_admin());

drop policy if exists "Customers read own profile" on public.profiles;
create policy "Customers read own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
drop policy if exists "Customers update own profile" on public.profiles;
create policy "Customers update own profile" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

drop policy if exists "Customers request cancellation for own pending orders" on public.cancellation_requests;
create policy "Customers request cancellation for own pending orders" on public.cancellation_requests
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id and status = 'requested'
    and exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid()) and lower(o.status) in ('new','preparing'))
  );
drop policy if exists "Customers request returns for own orders" on public.return_requests;
create policy "Customers request returns for own orders" on public.return_requests
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id and status = 'requested'
    and exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid()) and lower(o.status) = 'delivered')
  );


-- MYZOON atomic admin request processing.
-- Approval of a cancellation and the linked order status update happen in one transaction.
create or replace function public.myzoon_admin_update_request(
  p_type text,
  p_id uuid,
  p_status text,
  p_note text default null
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_order_id uuid;
begin
  if not public.myzoon_is_admin() then
    raise exception 'Not authorized to process customer requests';
  end if;

  if p_type = 'cancellations' then
    if p_status not in ('requested','approved','rejected') then
      raise exception 'Invalid cancellation request status';
    end if;

    update public.cancellation_requests
       set status = p_status,
           admin_note = nullif(trim(p_note), ''),
           updated_at = now()
     where id = p_id
     returning order_id into v_order_id;

    if not found then
      raise exception 'Cancellation request not found';
    end if;

    if p_status = 'approved' then
      update public.orders
         set status = 'cancelled',
             updated_at = now()
       where id = v_order_id
         and status in ('new','preparing');

      if not found then
        raise exception 'The order has already progressed and cannot be canceled automatically. Reject the request or review the shipment manually.';
      end if;
    end if;

  elsif p_type = 'returns' then
    if p_status not in ('requested','approved','rejected','in_transit','received','refunded') then
      raise exception 'Invalid return request status';
    end if;

    update public.return_requests
       set status = p_status,
           admin_note = nullif(trim(p_note), ''),
           updated_at = now()
     where id = p_id;

    if not found then
      raise exception 'Return request not found';
    end if;
  else
    raise exception 'Invalid request type';
  end if;
end;
$$;

revoke all on function public.myzoon_admin_update_request(text,uuid,text,text) from public, anon;
grant execute on function public.myzoon_admin_update_request(text,uuid,text,text) to authenticated;


-- Updated atomic request processor: approving an already-cancelled order is idempotent.
create or replace function public.myzoon_admin_update_request(
  p_type text,
  p_id uuid,
  p_status text,
  p_note text default null
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_order_id uuid;
  v_order_status text;
begin
  if not public.myzoon_is_admin() then
    raise exception 'Not authorized to process customer requests';
  end if;

  if p_type = 'cancellations' then
    if p_status not in ('requested','approved','rejected') then
      raise exception 'Invalid cancellation request status';
    end if;

    update public.cancellation_requests
       set status = p_status,
           admin_note = nullif(trim(p_note), ''),
           updated_at = now()
     where id = p_id
     returning order_id into v_order_id;

    if not found then
      raise exception 'Cancellation request not found';
    end if;

    if p_status = 'approved' then
      select status into v_order_status
        from public.orders
       where id = v_order_id
       for update;

      if not found then
        raise exception 'Linked order not found';
      end if;

      -- If Fedshi has already canceled the order, approving the request is
      -- still valid and must not fail or change the final order state.
      if v_order_status <> 'cancelled' then
        update public.orders
           set status = 'cancelled',
               updated_at = now()
         where id = v_order_id
           and status in ('new','preparing');

        if not found then
          raise exception 'The order has already progressed and cannot be canceled automatically. Reject the request or review the shipment manually.';
        end if;
      end if;
    end if;

  elsif p_type = 'returns' then
    if p_status not in ('requested','approved','rejected','in_transit','received','refunded') then
      raise exception 'Invalid return request status';
    end if;

    update public.return_requests
       set status = p_status,
           admin_note = nullif(trim(p_note), ''),
           updated_at = now()
     where id = p_id;

    if not found then
      raise exception 'Return request not found';
    end if;
  else
    raise exception 'Invalid request type';
  end if;
end;
$$;

revoke all on function public.myzoon_admin_update_request(text,uuid,text,text) from public, anon;
grant execute on function public.myzoon_admin_update_request(text,uuid,text,text) to authenticated;
