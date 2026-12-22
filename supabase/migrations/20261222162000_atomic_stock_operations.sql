-- Atomic stock operations used by the customer and staff order flows.
-- This migration is review-branch only; test on a disposable project first.
begin;

create or replace function public.reduce_order_stock(
  p_items jsonb,
  p_order_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  v_item_id uuid;
  v_qty integer;
  v_name text;
  v_stock integer;
begin
  if p_order_id is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Invalid stock request';
  end if;

  if not exists (
    select 1 from public.orders o
    where o.id = p_order_id and o.status <> 'paid'
  ) then
    raise exception 'Order not found or already paid';
  end if;

  for item in select value from jsonb_array_elements(p_items)
  loop
    v_item_id := (item ->> 'menu_item_id')::uuid;
    v_qty := (item ->> 'quantity')::integer;

    if v_qty is null or v_qty < 1 then
      raise exception 'Invalid stock quantity';
    end if;

    if not exists (
      select 1 from public.order_items oi
      where oi.order_id = p_order_id
        and oi.menu_item_id = v_item_id
        and oi.quantity = v_qty
    ) then
      raise exception 'Stock request does not match order items';
    end if;

    select mi.name, mi.stock_qty
      into v_name, v_stock
    from public.menu_items mi
    where mi.id = v_item_id and mi.track_stock = true
    for update;

    if not found then
      continue;
    end if;

    if coalesce(v_stock, 0) < v_qty then
      raise exception 'Insufficient stock for %', v_name;
    end if;

    update public.menu_items
      set stock_qty = coalesce(stock_qty, 0) - v_qty,
          updated_at = now()
    where id = v_item_id;

    insert into public.stock_movements
      (menu_item_id, item_name, change_qty, reason, order_id, created_by, note)
    values
      (v_item_id, v_name, -v_qty, 'order', p_order_id, auth.uid(), 'Atomic order stock deduction');
  end loop;
end;
$$;

create or replace function public.restore_order_stock(
  p_items jsonb,
  p_order_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  v_item_id uuid;
  v_qty integer;
  v_name text;
  v_restored integer := 0;
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role in ('admin', 'manager', 'operations_manager')
      and p.status = 'active'
  ) then
    raise exception 'Only an administrator or manager can restore order stock';
  end if;

  if p_order_id is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Invalid stock restoration request';
  end if;

  for item in select value from jsonb_array_elements(p_items)
  loop
    v_item_id := (item ->> 'menu_item_id')::uuid;
    v_qty := (item ->> 'quantity')::integer;

    if v_qty is null or v_qty < 1 then
      raise exception 'Invalid stock quantity';
    end if;

    select mi.name into v_name
    from public.menu_items mi
    where mi.id = v_item_id and mi.track_stock = true
    for update;

    if not found then
      continue;
    end if;

    update public.menu_items
      set stock_qty = coalesce(stock_qty, 0) + v_qty,
          updated_at = now()
    where id = v_item_id;

    insert into public.stock_movements
      (menu_item_id, item_name, change_qty, reason, order_id, created_by, note)
    values
      (v_item_id, v_name, v_qty, 'cancel', p_order_id, auth.uid(), 'Order stock restoration');

    v_restored := v_restored + 1;
  end loop;

  return v_restored;
end;
$$;

revoke all on function public.reduce_order_stock(jsonb, uuid) from public;
grant execute on function public.reduce_order_stock(jsonb, uuid) to anon, authenticated;
revoke all on function public.restore_order_stock(jsonb, uuid) from public;
grant execute on function public.restore_order_stock(jsonb, uuid) to authenticated;

commit;
