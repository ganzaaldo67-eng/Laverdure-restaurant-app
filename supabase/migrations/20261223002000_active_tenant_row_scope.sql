-- Scope operational data to the selected tenant while still listing all memberships for the switcher.
begin;
create or replace function private.is_business_member(p_business_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public
as $$
 select exists(select 1 from public.business_memberships bm
  where bm.business_id=p_business_id and bm.user_id=(select auth.uid()) and bm.status='active');
$$;
create or replace function private.is_active_business_member(p_business_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public
as $$
 select private.is_business_member(p_business_id) and exists(
  select 1 from public.profiles p where p.id=(select auth.uid()) and p.business_id=p_business_id
 );
$$;
create or replace function private.is_business_manager(p_business_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public
as $$
 select private.is_platform_admin() or (
  private.is_active_business_member(p_business_id) and exists(
   select 1 from public.business_memberships bm where bm.business_id=p_business_id
    and bm.user_id=(select auth.uid()) and bm.status='active' and bm.role in ('owner','manager')
  )
 );
$$;
revoke all on function private.is_business_member(uuid) from public,anon;
grant execute on function private.is_business_member(uuid) to authenticated;

create or replace function private.can_manage_profile(p_profile_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public
as $$
 select private.is_platform_admin() or exists (
  select 1
  from public.business_memberships target
  join public.business_memberships actor on actor.business_id=target.business_id
  join public.profiles active_actor on active_actor.id=actor.user_id and active_actor.business_id=target.business_id
  where target.user_id=p_profile_id and target.status='active'
    and actor.user_id=(select auth.uid()) and actor.status='active' and actor.role in ('owner','manager')
 );
$$;

drop policy if exists businesses_select_member_or_platform_admin on public.businesses;
create policy businesses_select_member_or_platform_admin on public.businesses
for select to authenticated
using(private.is_business_member(id) or private.is_platform_admin());

create or replace function public.switch_active_business(p_business_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public,private as $$
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if not private.is_business_member(p_business_id) then raise exception 'You are not an active member of this business'; end if;
 perform set_config('app.business_switch','true',true);
 update public.profiles set business_id=p_business_id where id=auth.uid();
 if not found then raise exception 'Staff profile not found'; end if;
 insert into public.business_audit_logs(business_id,actor_user_id,action,entity_type,entity_id)
 values(p_business_id,auth.uid(),'business.switched','business',p_business_id::text);
end; $$;
revoke all on function public.switch_active_business(uuid) from public,anon;
grant execute on function public.switch_active_business(uuid) to authenticated;
commit;
