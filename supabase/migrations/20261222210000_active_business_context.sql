-- Active tenant switching and compatibility for existing staff insert paths.
begin;
create or replace function private.guard_profile_authorization_fields()
returns trigger language plpgsql set search_path=pg_catalog as $$
begin
 if auth.uid()=old.id and (
  new.role is distinct from old.role or new.status is distinct from old.status
  or (new.business_id is distinct from old.business_id and coalesce(current_setting('app.business_switch',true),'')<>'true')
 ) then raise exception 'Staff cannot change their own role, status, or business assignment'; end if;
 return new;
end; $$;

create or replace function public.switch_active_business(p_business_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public,private as $$
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if not private.is_active_business_member(p_business_id) then raise exception 'You are not an active member of this business'; end if;
 perform set_config('app.business_switch','true',true);
 update public.profiles set business_id=p_business_id where id=auth.uid();
 if not found then raise exception 'Staff profile not found'; end if;
 insert into public.business_audit_logs(business_id,actor_user_id,action,entity_type,entity_id)
 values(p_business_id,auth.uid(),'business.switched','business',p_business_id::text);
end; $$;
revoke all on function public.switch_active_business(uuid) from public,anon;
grant execute on function public.switch_active_business(uuid) to authenticated;

create or replace function private.assign_current_business()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_business_id uuid;
begin
 if new.business_id is null then
  select p.business_id into v_business_id from public.profiles p where p.id=auth.uid();
  if v_business_id is null then raise exception 'Choose an active business before creating records'; end if;
  new.business_id:=v_business_id;
 end if;
 return new;
end; $$;

create or replace function private.assign_order_item_business()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_business_id uuid; v_menu_business_id uuid;
begin
 select o.business_id into v_business_id from public.orders o where o.id=new.order_id;
 if v_business_id is null then raise exception 'Order not found or has no business'; end if;
 if new.business_id is null then new.business_id:=v_business_id; end if;
 if new.business_id is distinct from v_business_id then raise exception 'Order item business does not match order'; end if;
 if new.menu_item_id is not null then
  select mi.business_id into v_menu_business_id from public.menu_items mi where mi.id=new.menu_item_id;
  if v_menu_business_id is distinct from v_business_id then raise exception 'Menu item belongs to another business'; end if;
 end if;
 return new;
end; $$;

create or replace function private.assign_stock_movement_business()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_business_id uuid; v_order_business_id uuid;
begin
 if new.menu_item_id is not null then select mi.business_id into v_business_id from public.menu_items mi where mi.id=new.menu_item_id; end if;
 if new.order_id is not null then
  select o.business_id into v_order_business_id from public.orders o where o.id=new.order_id;
  if v_business_id is not null and v_business_id is distinct from v_order_business_id then raise exception 'Stock movement order and item belong to different businesses'; end if;
  v_business_id:=coalesce(v_business_id,v_order_business_id);
 end if;
 if new.business_id is null then new.business_id:=v_business_id; end if;
 if new.business_id is null then select p.business_id into new.business_id from public.profiles p where p.id=auth.uid(); end if;
 if new.business_id is null then raise exception 'Choose an active business before recording stock movements'; end if;
 if v_business_id is not null and new.business_id is distinct from v_business_id then raise exception 'Stock movement belongs to another business'; end if;
 return new;
end; $$;

drop trigger if exists assign_current_business_orders on public.orders;
create trigger assign_current_business_orders before insert on public.orders for each row execute function private.assign_current_business();
drop trigger if exists assign_current_business_menu on public.menu_items;
create trigger assign_current_business_menu before insert on public.menu_items for each row execute function private.assign_current_business();
drop trigger if exists assign_order_item_business on public.order_items;
create trigger assign_order_item_business before insert or update on public.order_items for each row execute function private.assign_order_item_business();
drop trigger if exists assign_stock_movement_business on public.stock_movements;
create trigger assign_stock_movement_business before insert on public.stock_movements for each row execute function private.assign_stock_movement_business();
commit;
