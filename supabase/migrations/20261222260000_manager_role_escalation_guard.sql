-- Managers may manage staff but cannot grant manager or owner membership.
begin;
create or replace function public.update_business_member(p_business_id uuid,p_user_id uuid,p_role text default null,p_status text default null)
returns void
language plpgsql
security definer
set search_path=pg_catalog,public,private
as $$
declare
  v_actor uuid:=auth.uid();
  v_actor_role text;
  v_target_role text;
  v_owner_count integer;
begin
  if v_actor is null then raise exception 'Authentication required'; end if;
  if p_role is not null and p_role not in ('owner','manager','staff') then raise exception 'Invalid business membership role'; end if;
  if p_status is not null and p_status not in ('active','suspended') then raise exception 'Invalid business membership status'; end if;
  select role into v_actor_role from public.business_memberships
  where business_id=p_business_id and user_id=v_actor and status='active';
  if v_actor_role is null or v_actor_role not in ('owner','manager') then
    raise exception 'Business owner or manager permission required';
  end if;
  select role into v_target_role from public.business_memberships
  where business_id=p_business_id and user_id=p_user_id for update;
  if not found then raise exception 'Business membership not found'; end if;
  if v_actor_role='manager' then
    if v_target_role<>'staff' then raise exception 'Managers can only manage staff memberships'; end if;
    if p_role is not null and p_role<>'staff' then raise exception 'Only an owner can grant elevated membership roles'; end if;
  end if;
  if p_user_id=v_actor and p_status='suspended' then raise exception 'You cannot suspend your own membership'; end if;
  if v_target_role='owner' and ((p_role is not null and p_role<>'owner') or p_status='suspended') then
    perform pg_advisory_xact_lock(hashtextextended(p_business_id::text,0));
    select count(*) into v_owner_count from public.business_memberships
    where business_id=p_business_id and role='owner' and status='active';
    if v_owner_count<=1 then raise exception 'The business must keep at least one active owner'; end if;
  end if;
  update public.business_memberships set role=coalesce(p_role,role),status=coalesce(p_status,status)
  where business_id=p_business_id and user_id=p_user_id;
  insert into public.business_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(p_business_id,v_actor,'staff.membership.updated','business_membership',p_user_id::text,
    jsonb_build_object('role',p_role,'status',p_status));
end;
$$;
revoke all on function public.update_business_member(uuid,uuid,text,text) from public,anon;
grant execute on function public.update_business_member(uuid,uuid,text,text) to authenticated;
commit;
