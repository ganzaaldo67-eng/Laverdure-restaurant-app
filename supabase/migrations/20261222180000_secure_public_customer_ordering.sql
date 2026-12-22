-- Secure public tenant lookup and atomic customer ordering.
-- Additive migration: keep direct production RLS changes separate until full regression passes.

begin;

create or replace function public.get_public_business(p_slug text)
returns table (
  id uuid,
  name text,
  logo_url text,
  primary_color text,
  accent_color text
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select b.id, b.name, b.logo_url, b.primary_color, b.accent_color
  from public.businesses b
  where b.slug = pg_catalog.lower(pg_catalog.btrim(p_slug))
    and b.status = 'active'
  limit 1;
$$;

revoke all on function public.get_public_business(text) from public;
grant execute on function public.get_public_business(text) to anon, authenticated;

create or replace function public.place_customer_order(
  p_business_slug text,
  p_table_number integer,
  p_customer_name text,
  p_notes text,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_business_id uuid;
  v_order_id uuid;
  v_total numeric(12,2) := 0;
  v_customer_name text;
  v_notes text;
  v_line record;
  v_menu public.menu_items%rowtype;
begin
  if p_table_number is null or p_table_number < 1 then
    raise exception 'A valid table number is required';
  end if;
  if p_items is null
     or jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) < 1
     or jsonb_array_length(p_items) > 40 then
    raise exception 'Order must contain between 1 and 40 item lines';
  end if;

  select b.id into v_business_id
  from public.businesses b
  where b.slug = pg_catalog.lower(pg_catalog.btrim(p_business_slug))
    and b.status = 'active'
  limit 1;

  if v_business_id is null then
    raise exception 'Restaurant is unavailable';
  end if;

  v_customer_name := coalesce(nullif(pg_catalog.btrim(p_customer_name), ''), 'Guest');
  v_customer_name := pg_catalog.left(v_customer_name, 120);
  v_notes := nullif(pg_catalog.left(pg_catalog.btrim(p_notes), 500), '');

  -- Validate all requested items against the selected tenant and calculate
  -- totals from database prices, never from client-supplied prices.
  for v_line in
    select x.menu_item_id, sum(x.quantity)::integer as quantity
    from jsonb_to_recordset(p_items) as x(menu_item_id uuid, quantity integer)
    group by x.menu_item_id
  loop
    if v_line.menu_item_id is null or v_line.quantity is null or v_line.quantity < 1 then
      raise exception 'Invalid order item or quantity';
    end if;

    select * into v_menu
    from public.menu_items mi
    where mi.id = v_line.menu_item_id
      and mi.business_id = v_business_id
      and mi.available = true
    for update;

    if not found then
      raise exception 'One or more menu items are unavailable';
    end if;

    if v_menu.track_stock and coalesce(v_menu.stock_qty, 0) < v_line.quantity then
      raise exception 'Insufficient stock for %', v_menu.name;
    end if;

    v_total := v_total + (v_menu.price * v_line.quantity);
  end loop;

  insert into public.orders (
    business_id, table_number, customer_name, notes, total, status, source
  ) values (
    v_business_id, p_table_number, v_customer_name, v_notes, v_total, 'pending', 'customer'
  )
  returning id into v_order_id;

  for v_line in
    select x.menu_item_id, sum(x.quantity)::integer as quantity
    from jsonb_to_recordset(p_items) as x(menu_item_id uuid, quantity integer)
    group by x.menu_item_id
  loop
    select * into v_menu
    from public.menu_items mi
    where mi.id = v_line.menu_item_id
      and mi.business_id = v_business_id
      and mi.available = true
    for update;

    insert into public.order_items (
      order_id, business_id, menu_item_id, name, price, quantity
    ) values (
      v_order_id, v_business_id, v_menu.id, v_menu.name, v_menu.price, v_line.quantity
    );

    if v_menu.track_stock then
      update public.menu_items
      set stock_qty = coalesce(stock_qty, 0) - v_line.quantity,
          updated_at = pg_catalog.now()
      where id = v_menu.id and business_id = v_business_id;

      insert into public.stock_movements (
        business_id, menu_item_id, item_name, change_qty, reason,
        order_id, created_by, note
      ) values (
        v_business_id, v_menu.id, v_menu.name, -v_line.quantity, 'order',
        v_order_id, auth.uid(), 'Atomic public customer order'
      );
    end if;
  end loop;

  return pg_catalog.jsonb_build_object(
    'order_id', v_order_id,
    'total', v_total,
    'business_id', v_business_id
  );
end;
$$;

revoke all on function public.place_customer_order(text, integer, text, text, jsonb) from public;
grant execute on function public.place_customer_order(text, integer, text, text, jsonb) to anon, authenticated;

commit;
