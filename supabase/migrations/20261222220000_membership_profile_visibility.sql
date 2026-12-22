-- Membership-based profile visibility and safe active-business switching.
begin;
create or replace function private.can_manage_profile(p_profile_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public
as $$
 select private.is_platform_admin() or exists (
  select 1
  from public.business_memberships target
  join public.business_memberships actor on actor.business_id=target.business_id
  where target.user_id=p_profile_id
    and target.status='active'
    and actor.user_id=(select auth.uid())
    and actor.status='active'
    and actor.role in ('owner','manager')
 );
$$;
revoke all on function private.can_manage_profile(uuid) from public,anon;
grant execute on function private.can_manage_profile(uuid) to authenticated;

drop policy if exists profiles_read_same_business on public.profiles;
create policy profiles_read_same_business on public.profiles
for select to authenticated
using (id=(select auth.uid()) or private.can_manage_profile(id) or private.is_platform_admin());

drop policy if exists profiles_update_self_or_manager on public.profiles;
create policy profiles_update_self_or_manager on public.profiles
for update to authenticated
using (id=(select auth.uid()) or private.can_manage_profile(id))
with check (id=(select auth.uid()) or private.can_manage_profile(id));
commit;
