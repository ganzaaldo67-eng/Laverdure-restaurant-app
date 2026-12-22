-- Allow managers and owners to revoke only pending invitations in their business.
begin;
create or replace function public.revoke_business_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path=pg_catalog,public,private
as $$
declare
  v_business_id uuid;
  v_status text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select business_id,status into v_business_id,v_status
  from public.business_invitations
  where id=p_invitation_id
  for update;
  if not found then raise exception 'Invitation not found'; end if;
  if not private.is_business_manager(v_business_id) then
    raise exception 'Business owner or manager permission required';
  end if;
  if v_status<>'pending' then raise exception 'Only pending invitations can be revoked'; end if;
  update public.business_invitations set status='revoked' where id=p_invitation_id;
  insert into public.business_audit_logs(business_id,actor_user_id,action,entity_type,entity_id)
  values(v_business_id,auth.uid(),'staff.invitation.revoked','business_invitation',p_invitation_id::text);
end;
$$;
revoke all on function public.revoke_business_invitation(uuid) from public,anon;
grant execute on function public.revoke_business_invitation(uuid) to authenticated;
commit;
