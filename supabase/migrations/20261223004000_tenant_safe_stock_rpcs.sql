-- Tenant-safe atomic stock operations for authenticated staff.
begin;

create or replace function public.reduce_order_stock(p_items jsonb,p_order_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare
 item jsonb; v_item_id uuid; v_qty integer; v_name text; v_stock integer; v_business_id uuid;
begin
 if auth.uid() is null or p_order_id is null or jsonb_typeof(p_items)<>'array' then raise exception 'Invalid stock request'; end if;
 select o.business_id into v_business_id from public.orders o
 where o.id=p_order_id and o.status<>'paid' for update;
 if v_business_id is null or not private.is_active_business_member(v_business_id) then raise exception 'Order is not in your active business'; end if;

 for item in select value from jsonb_array_elements(p_items) loop
  v_item_id:=(item->>'menu_item_id')::uuid;
  v_qty:=(item->>'quantity')::integer;
  if v_qty is null or v_qty<1 then raise exception 'Invalid stock quantity'; end if;
  if not exists(select 1 from public.order_items oi where oi.order_id=p_order_id and oi.menu_item_id=v_item_id and oi.quantity=v_qty and oi.business_id=v_business_id) then
   raise exception 'Stock request does not match active business order items';
  end if;
  select mi.name,mi.stock_qty into v_name,v_stock from public.menu_items mi
   where mi.id=v_item_id and mi.business_id=v_business_id and mi.track_stock=true for update;
  if not found then continue; end if;
  if coalesce(v_stock,0)<v_qty then raise exception 'Insufficient stock for %',v_name; end if;
  update public.menu_items set stock_qty=coalesce(stock_qty,0)-v_qty,updated_at=now()
   where id=v_item_id and business_id=v_business_id;
  insert into public.stock_movements(menu_item_id,item_name,change_qty,reason,order_id,created_by,note,business_id)
   values(v_item_id,v_name,-v_qty,'order',p_order_id,auth.uid(),'Tenant-validated order stock deduction',v_business_id);
 end loop;
end; $$;
revoke all on function public.reduce_order_stock(jsonb,uuid) from public,anon;
grant execute on function public.reduce_order_stock(jsonb,uuid) to authenticated;

create or replace function public.restore_order_stock(p_items jsonb,p_order_id uuid)
returns integer language plpgsql security definer set search_path=''
as $$
declare
 item jsonb; v_item_id uuid; v_qty integer; v_name text; v_business_id uuid; v_restored integer:=0;
begin
 if auth.uid() is null or p_order_id is null or jsonb_typeof(p_items)<>'array' then raise exception 'Invalid stock restoration request'; end if;
 select o.business_id into v_business_id from public.orders o where o.id=p_order_id for update;
 if v_business_id is null or not private.is_business_manager(v_business_id) then raise exception 'Manager permission in the active business is required'; end if;
 for item in select value from jsonb_array_elements(p_items) loop
  v_item_id:=(item->>'menu_item_id')::uuid;
  v_qty:=(item->>'quantity')::integer;
  if v_qty is null or v_qty<1 then raise exception 'Invalid stock quantity'; end if;
  if not exists(select 1 from public.order_items oi where oi.order_id=p_order_id and oi.menu_item_id=v_item_id and oi.quantity=v_qty and oi.business_id=v_business_id) then
   raise exception 'Stock restoration does not match active business order items';
  end if;
  select mi.name into v_name from public.menu_items mi where mi.id=v_item_id and mi.business_id=v_business_id and mi.track_stock=true for update;
  if not found then continue; end if;
  update public.menu_items set stock_qty=coalesce(stock_qty,0)+v_qty,updated_at=now()
   where id=v_item_id and business_id=v_business_id;
  insert into public.stock_movements(menu_item_id,item_name,change_qty,reason,order_id,created_by,note,business_id)
   values(v_item_id,v_name,v_qty,'cancel',p_order_id,auth.uid(),'Tenant-validated order stock restoration',v_business_id);
  v_restored:=v_restored+1;
 end loop;
 return v_restored;
end; $$;
revoke all on function public.restore_order_stock(jsonb,uuid) from public,anon;
grant execute on function public.restore_order_stock(jsonb,uuid) to authenticated;

create or replace function public.adjust_stock(p_menu_item_id uuid,p_new_quantity integer,p_note text default null)
returns void language plpgsql security definer set search_path=''
as $$
declare v_business_id uuid; v_name text; v_old_quantity integer;
begin
 if auth.uid() is null or p_new_quantity is null or p_new_quantity<0 then raise exception 'Invalid stock adjustment'; end if;
 select mi.business_id,mi.name,mi.stock_qty into v_business_id,v_name,v_old_quantity
 from public.menu_items mi where mi.id=p_menu_item_id and mi.track_stock=true for update;
 if v_business_id is null or not private.is_business_manager(v_business_id) then raise exception 'Manager permission in the active business is required'; end if;
 update public.menu_items set stock_qty=p_new_quantity,updated_at=now()
 where id=p_menu_item_id and business_id=v_business_id;
 insert into public.stock_movements(menu_item_id,item_name,change_qty,reason,created_by,note,business_id)
 values(p_menu_item_id,v_name,p_new_quantity-coalesce(v_old_quantity,0),'adjustment',auth.uid(),nullif(p_note,''),v_business_id);
end; $$;
revoke all on function public.adjust_stock(uuid,integer,text) from public,anon;
grant execute on function public.adjust_stock(uuid,integer,text) to authenticated;
commit;
