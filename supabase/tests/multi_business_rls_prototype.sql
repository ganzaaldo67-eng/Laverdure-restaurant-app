-- Laverdure tenant RLS prototype.
-- TEST ONLY: validated on the isolated laverdure-multibusiness-test fixture.
-- Do NOT apply this file to production as-is. Public customer ordering must be
-- moved to a trusted atomic RPC/Edge Function before direct anon order writes
-- are removed from the live app. Existing legacy policies must also be audited
-- and explicitly dropped in a reviewed production migration.

begin;

create or replace function public.is_active_business_member(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.business_memberships bm
    where bm.business_id = p_business_id
      and bm.user_id = (select auth.uid())
      and bm.status = 'active'
  );
$$;
revoke all on function public.is_active_business_member(uuid) from public, anon;
grant execute on function public.is_active_business_member(uuid) to authenticated;

create or replace function public.is_business_active(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.businesses b
    where b.id = p_business_id
      and b.status = 'active'
  );
$$;
revoke all on function public.is_business_active(uuid) from public;
grant execute on function public.is_business_active(uuid) to anon, authenticated;

alter table public.profiles enable row level security;
alter table public.menu_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.stock_movements enable row level security;

-- Fixture profile visibility: users see their own profile only.
drop policy if exists "test_profile_self_read" on public.profiles;
create policy "test_profile_self_read" on public.profiles
for select to authenticated
using (id = (select auth.uid()));

-- Active business menus are public. Business branding/slug resolution must
-- happen separately; public menu data is not private staff data.
drop policy if exists "test_menu_public_active_business_read" on public.menu_items;
create policy "test_menu_public_active_business_read" on public.menu_items
for select to anon, authenticated
using (public.is_business_active(business_id));

-- Authenticated staff can manage only rows belonging to an active membership.
drop policy if exists "test_menu_member_manage" on public.menu_items;
create policy "test_menu_member_manage" on public.menu_items
for all to authenticated
using (public.is_active_business_member(business_id))
with check (public.is_active_business_member(business_id));

drop policy if exists "test_orders_member_manage" on public.orders;
create policy "test_orders_member_manage" on public.orders
for all to authenticated
using (public.is_active_business_member(business_id))
with check (public.is_active_business_member(business_id));

drop policy if exists "test_order_items_member_manage" on public.order_items;
create policy "test_order_items_member_manage" on public.order_items
for all to authenticated
using (exists (
  select 1
  from public.orders o
  where o.id = order_items.order_id
    and public.is_active_business_member(o.business_id)
))
with check (exists (
  select 1
  from public.orders o
  where o.id = order_items.order_id
    and public.is_active_business_member(o.business_id)
));

drop policy if exists "test_stock_movements_member_manage" on public.stock_movements;
create policy "test_stock_movements_member_manage" on public.stock_movements
for all to authenticated
using (public.is_active_business_member(business_id))
with check (public.is_active_business_member(business_id));

commit;
