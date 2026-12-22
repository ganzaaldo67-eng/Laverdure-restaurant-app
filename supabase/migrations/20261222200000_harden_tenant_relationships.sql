-- Prevent self-escalation and enforce cross-tenant parent/child consistency.
begin;
create or replace function private.guard_profile_authorization_fields()
returns trigger language plpgsql set search_path=pg_catalog as $$
begin
 if auth.uid()=old.id and (new.role is distinct from old.role or new.status is distinct from old.status or new.business_id is distinct from old.business_id) then
  raise exception 'Staff cannot change their own role, status, or business assignment';
 end if;
 return new;
end; $$;
drop trigger if exists guard_profile_authorization_fields on public.profiles;
create trigger guard_profile_authorization_fields before update on public.profiles for each row execute function private.guard_profile_authorization_fields();

create unique index if not exists orders_id_business_uidx on public.orders(id,business_id);
create unique index if not exists menu_items_id_business_uidx on public.menu_items(id,business_id);
do $$ begin
 if not exists(select 1 from pg_constraint where conname='order_items_order_business_fk') then
  alter table public.order_items add constraint order_items_order_business_fk foreign key(order_id,business_id) references public.orders(id,business_id) on delete cascade;
 end if;
 if not exists(select 1 from pg_constraint where conname='order_items_menu_business_fk') then
  alter table public.order_items add constraint order_items_menu_business_fk foreign key(menu_item_id,business_id) references public.menu_items(id,business_id);
 end if;
 if not exists(select 1 from pg_constraint where conname='stock_movements_menu_business_fk') then
  alter table public.stock_movements add constraint stock_movements_menu_business_fk foreign key(menu_item_id,business_id) references public.menu_items(id,business_id);
 end if;
 if not exists(select 1 from pg_constraint where conname='stock_movements_order_business_fk') then
  alter table public.stock_movements add constraint stock_movements_order_business_fk foreign key(order_id,business_id) references public.orders(id,business_id);
 end if;
end $$;
commit;
