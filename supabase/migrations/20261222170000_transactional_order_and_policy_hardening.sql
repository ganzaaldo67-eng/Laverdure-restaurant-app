-- Transactional, idempotent order creation/appending and cancellation.
-- Apply only after testing the complete migration chain on a disposable Supabase project.

begin;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create or replace function private.current_staff_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.profiles p
  where p.id = (select auth.uid())
    and p.status = 'active'
  limit 1;
$$;

create or replace function private.is_active_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.status = 'active'
      and p.role in (
        'admin','manager','operations_manager','room_manager',
        'reception','accountant','accounts','waiter','kitchen',
        'gatekeeper','cleaner'
      )
  );
$$;

create or replace function private.is_admin_or_manager()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.status = 'active'
      and p.role in ('admin','manager')
  );
$$;

revoke all on function private.current_staff_role() from public, anon;
revoke all on function private.is_active_staff() from public, anon;
revoke all on function private.is_admin_or_manager() from public, anon;
grant execute on function private.current_staff_role() to authenticated;
grant execute on function private.is_active_staff() to authenticated;
grant execute on function private.is_admin_or_manager() to authenticated;

-- Server-owned idempotency records; never exposed through the Data API.
create table if not exists public.order_request_keys (
  request_key uuid primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  source text not null check (source in ('customer','staff')),
  created_at timestamptz not null default now()
);
alter table public.order_request_keys enable row level security;
revoke all on public.order_request_keys from public, anon, authenticated;

-- A cancelled order is retained for audit/history rather than deleted.
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders
  add constraint orders_status_check
  check (status in ('pending','cooking','ready','served','paid','cancelled'));

create or replace function public.submit_order(
  p_request_key uuid,
  p_table_number integer,
  p_customer_name text,
  p_notes text,
  p_items jsonb,
  p_source text,
  p_order_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing_order_id uuid;
  v_order_id uuid;
  v_order_total numeric := 0;
  v_added_total numeric := 0;
  v_line record;
  v_menu public.menu_items%rowtype;
  v_is_staff boolean := false;
begin
  if p_request_key is null
     or p_source is null
     or p_table_number is null or p_table_number < 1
     or jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) < 1
     or jsonb_array_length(p_items) > 50
     or p_source not in ('customer','staff') then
    raise exception 'Invalid order request';
  end if;

  -- Serialize retries that share a key, including concurrent duplicate submits.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_request_key::text, 0)
  );

  select k.order_id into v_existing_order_id
  from public.order_request_keys k
  where k.request_key = p_request_key;

  if v_existing_order_id is not null then
    select o.total into v_order_total
    from public.orders o where o.id = v_existing_order_id;
    return jsonb_build_object(
      'order_id', v_existing_order_id,
      'total', coalesce(v_order_total, 0),
      'duplicate', true
    );
  end if;

  if p_source = 'staff' then
    if (select auth.uid()) is null or not private.is_active_staff() then
      raise exception 'An active staff account is required';
    end if;
    v_is_staff := true;
  elsif (select auth.uid()) is not null then
    -- Signed-in staff cannot bypass the staff workflow by labelling an order customer.
    raise exception 'Customer orders must use the public customer flow';
  end if;

  if p_source = 'customer' and p_order_id is not null then
    raise exception 'Customer orders cannot append to an existing order';
  end if;

  if p_order_id is not null then
    if not v_is_staff then
      raise exception 'Only staff may append to an existing order';
    end if;
    select o.id, o.total into v_order_id, v_order_total
    from public.orders o
    where o.id = p_order_id
      and o.status not in ('paid','cancelled')
    for update;
    if v_order_id is null then
      raise exception 'Open order not found';
    end if;
  else
    insert into public.orders (
      table_number, customer_name, notes, total, status, source, created_by
    ) values (
      p_table_number,
      coalesce(nullif(pg_catalog.btrim(p_customer_name), ''), 'Guest'),
      nullif(pg_catalog.btrim(p_notes), ''),
      0,
      'pending',
      p_source,
      case when v_is_staff then (select auth.uid()) else null end
    )
    returning id into v_order_id;
    v_order_total := 0;
  end if;

  -- Aggregate duplicate item IDs, validate all quantities, and use database prices.
  for v_line in
    select x.menu_item_id, sum(x.quantity)::integer as quantity
    from jsonb_to_recordset(p_items) as x(menu_item_id uuid, quantity integer)
    group by x.menu_item_id
    order by x.menu_item_id
  loop
    if v_line.menu_item_id is null or v_line.quantity is null
       or v_line.quantity < 1 or v_line.quantity > 100 then
      raise exception 'Invalid menu item or quantity';
    end if;

    select mi.* into v_menu
    from public.menu_items mi
    where mi.id = v_line.menu_item_id and mi.available = true
    for update;

    if not found then
      raise exception 'A selected menu item is unavailable';
    end if;

    if v_menu.track_stock then
      if coalesce(v_menu.stock_qty, 0) < v_line.quantity then
        raise exception 'Insufficient stock for %', v_menu.name;
      end if;
      update public.menu_items
      set stock_qty = coalesce(stock_qty, 0) - v_line.quantity,
          updated_at = now()
      where id = v_menu.id;

      insert into public.stock_movements
        (menu_item_id, item_name, change_qty, reason, order_id, created_by, note)
      values
        (v_menu.id, v_menu.name, -v_line.quantity, 'order', v_order_id,
         case when v_is_staff then (select auth.uid()) else null end,
         'Transactional order submission');
    end if;

    insert into public.order_items
      (order_id, menu_item_id, name, price, quantity)
    values
      (v_order_id, v_menu.id, v_menu.name, v_menu.price, v_line.quantity);

    v_added_total := v_added_total + (v_menu.price * v_line.quantity);
  end loop;

  if v_added_total <= 0 then
    raise exception 'Order total must be greater than zero';
  end if;

  update public.orders
  set total = total + v_added_total,
      notes = case
        when nullif(pg_catalog.btrim(p_notes), '') is null then notes
        when nullif(notes, '') is null then pg_catalog.btrim(p_notes)
        else notes || ' | ' || pg_catalog.btrim(p_notes)
      end,
      updated_at = now()
  where id = v_order_id;

  insert into public.order_request_keys(request_key, order_id, source)
  values (p_request_key, v_order_id, p_source);

  select o.total into v_order_total from public.orders o where o.id = v_order_id;
  return jsonb_build_object(
    'order_id', v_order_id,
    'total', v_order_total,
    'duplicate', false
  );
end;
$$;

create or replace function public.cancel_order_transaction(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_line record;
  v_restored integer := 0;
begin
  if (select auth.uid()) is null or not private.is_active_staff() then
    raise exception 'An active staff account is required';
  end if;

  select o.* into v_order
  from public.orders o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  if v_order.status = 'cancelled' then
    return jsonb_build_object('cancelled', true, 'duplicate', true, 'restored_items', 0);
  end if;
  if v_order.status = 'paid' then
    raise exception 'Paid orders cannot be cancelled';
  end if;

  for v_line in
    select oi.menu_item_id, oi.name, sum(oi.quantity)::integer as quantity
    from public.order_items oi
    join public.menu_items mi on mi.id = oi.menu_item_id
    where oi.order_id = p_order_id and mi.track_stock = true
    group by oi.menu_item_id, oi.name
    order by oi.menu_item_id
  loop
    update public.menu_items
    set stock_qty = coalesce(stock_qty, 0) + v_line.quantity,
        updated_at = now()
    where id = v_line.menu_item_id;

    insert into public.stock_movements
      (menu_item_id, item_name, change_qty, reason, order_id, created_by, note)
    values
      (v_line.menu_item_id, v_line.name, v_line.quantity, 'cancel',
       p_order_id, (select auth.uid()), 'Transactional order cancellation');

    v_restored := v_restored + 1;
  end loop;

  update public.orders
  set status = 'cancelled', updated_at = now()
  where id = p_order_id;

  return jsonb_build_object('cancelled', true, 'duplicate', false, 'restored_items', v_restored);
end;
$$;

revoke all on function public.submit_order(uuid,integer,text,text,jsonb,text,uuid) from public;
grant execute on function public.submit_order(uuid,integer,text,text,jsonb,text,uuid) to anon, authenticated;
revoke all on function public.cancel_order_transaction(uuid) from public, anon;
grant execute on function public.cancel_order_transaction(uuid) to authenticated;

-- The old stock endpoints are unsafe and are no longer used by the client.
drop function if exists public.reduce_order_stock(jsonb, uuid);
drop function if exists public.restore_order_stock(jsonb, uuid);

-- Remove broad policies and replace them with role-gated staff access.
do $$
declare r record;
begin
  for r in
    select schemaname, tablename, policyname
    from pg_catalog.pg_policies
    where schemaname = 'public'
      and tablename in ('orders','order_items','profiles','menu_items','stock_movements')
  loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

create policy "Active staff read orders"
on public.orders for select to authenticated
using ((select private.is_active_staff()));

create policy "Active staff update orders"
on public.orders for update to authenticated
using ((select private.is_active_staff()))
with check ((select private.is_active_staff()));

create policy "Active staff read order items"
on public.order_items for select to authenticated
using ((select private.is_active_staff()));

create policy "Users read own profile or managers read all"
on public.profiles for select to authenticated
using (
  id = (select auth.uid())
  or (select private.is_admin_or_manager())
);

create policy "Users update own profile or managers update all"
on public.profiles for update to authenticated
using (
  id = (select auth.uid())
  or (select private.is_admin_or_manager())
)
with check (
  id = (select auth.uid())
  or (select private.is_admin_or_manager())
);

create policy "Public can read available menu"
on public.menu_items for select to anon, authenticated
using (available = true);

create policy "Managers insert menu items"
on public.menu_items for insert to authenticated
with check ((select private.is_admin_or_manager()));

create policy "Managers update menu items"
on public.menu_items for update to authenticated
using ((select private.is_admin_or_manager()))
with check ((select private.is_admin_or_manager()));

create policy "Managers delete menu items"
on public.menu_items for delete to authenticated
using ((select private.is_admin_or_manager()));

create policy "Active staff read stock movements"
on public.stock_movements for select to authenticated
using ((select private.is_active_staff()));

-- Keep menu images public, but restrict writes to active staff.
do $$
declare r record;
begin
  for r in
    select policyname
    from pg_catalog.pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and (
        coalesce(qual, '') ilike '%menu-images%'
        or coalesce(with_check, '') ilike '%menu-images%'
      )
  loop
    execute format('drop policy %I on storage.objects', r.policyname);
  end loop;
end $$;

create policy "Public can read menu images"
on storage.objects for select to anon, authenticated
using (bucket_id = 'menu-images');

create policy "Active staff upload menu images"
on storage.objects for insert to authenticated
with check (bucket_id = 'menu-images' and (select private.is_active_staff()));

create policy "Managers update menu images"
on storage.objects for update to authenticated
using (bucket_id = 'menu-images' and (select private.is_admin_or_manager()))
with check (bucket_id = 'menu-images' and (select private.is_admin_or_manager()));

create policy "Managers delete menu images"
on storage.objects for delete to authenticated
using (bucket_id = 'menu-images' and (select private.is_admin_or_manager()));

-- Make identity buckets private and remove every existing policy that grants access to them.
update storage.buckets set public = false
where id in ('staff-ids','staff-photos');

do $$
declare r record;
begin
  for r in
    select policyname
    from pg_catalog.pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and (
        coalesce(qual, '') ilike '%staff-ids%'
        or coalesce(qual, '') ilike '%staff-photos%'
        or coalesce(with_check, '') ilike '%staff-ids%'
        or coalesce(with_check, '') ilike '%staff-photos%'
      )
  loop
    execute format('drop policy %I on storage.objects', r.policyname);
  end loop;
end $$;

create policy "Staff read own identity files and managers read all"
on storage.objects for select to authenticated
using (
  bucket_id in ('staff-ids','staff-photos')
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select private.is_admin_or_manager())
  )
);

create policy "Staff upload own identity files"
on storage.objects for insert to authenticated
with check (
  bucket_id in ('staff-ids','staff-photos')
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Staff update own identity files"
on storage.objects for update to authenticated
using (
  bucket_id in ('staff-ids','staff-photos')
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id in ('staff-ids','staff-photos')
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Staff delete own identity files"
on storage.objects for delete to authenticated
using (
  bucket_id in ('staff-ids','staff-photos')
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

-- Stop exposing legacy role helpers as public RPC endpoints.
revoke all on function public.get_user_role() from public, anon, authenticated;
revoke all on function public.is_admin_or_manager() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (
    id, email, full_name, phone, emergency_name, emergency_phone, role, status
  )
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data ->> 'phone',
    new.raw_user_meta_data ->> 'emergency_name',
    new.raw_user_meta_data ->> 'emergency_phone',
    'pending',
    'pending'
  );
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

create or replace function public.protect_profile_privileges()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) = old.id
     and not (select private.is_admin_or_manager())
     and (
       new.role is distinct from old.role
       or new.status is distinct from old.status
     ) then
    raise exception 'Only an administrator or manager can change staff role or status';
  end if;
  return new;
end;
$$;
revoke all on function public.protect_profile_privileges() from public, anon, authenticated;

commit;
