-- Cover tenant foreign keys and consolidate business SELECT policy evaluation.
begin;
create index if not exists business_audit_logs_actor_user_idx on public.business_audit_logs(actor_user_id);
create index if not exists business_invitations_invited_by_idx on public.business_invitations(invited_by);
create index if not exists business_invitations_accepted_by_idx on public.business_invitations(accepted_by);
create index if not exists menu_items_business_idx on public.menu_items(business_id);
create index if not exists orders_business_idx on public.orders(business_id);
create index if not exists profiles_business_idx on public.profiles(business_id);
create index if not exists stock_movements_business_idx on public.stock_movements(business_id);
create index if not exists order_items_order_business_idx on public.order_items(order_id,business_id);
create index if not exists order_items_menu_business_idx on public.order_items(menu_item_id,business_id);
create index if not exists stock_movements_order_business_idx on public.stock_movements(order_id,business_id);
create index if not exists stock_movements_menu_business_idx on public.stock_movements(menu_item_id,business_id);

drop policy if exists businesses_platform_admin_all on public.businesses;
drop policy if exists businesses_platform_admin_read on public.businesses;
drop policy if exists businesses_read_member on public.businesses;
create policy businesses_select_member_or_platform_admin on public.businesses
for select to authenticated
using(private.is_active_business_member(id) or private.is_platform_admin());
create policy businesses_platform_admin_insert on public.businesses
for insert to authenticated with check(private.is_platform_admin());
create policy businesses_platform_admin_update on public.businesses
for update to authenticated using(private.is_platform_admin()) with check(private.is_platform_admin());
create policy businesses_platform_admin_delete on public.businesses
for delete to authenticated using(private.is_platform_admin());
commit;
