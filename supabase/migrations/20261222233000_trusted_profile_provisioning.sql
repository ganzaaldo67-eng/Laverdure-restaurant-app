-- Allow trusted membership-checked RPCs to provision/update the caller's role fields.
create or replace function private.guard_profile_authorization_fields()
returns trigger language plpgsql set search_path=pg_catalog as $$
begin
 if auth.uid()=old.id and coalesce(current_setting('app.business_switch',true),'')<>'true'
   and (new.role is distinct from old.role or new.status is distinct from old.status or new.business_id is distinct from old.business_id) then
  raise exception 'Staff cannot change their own role, status, or business assignment';
 end if;
 return new;
end; $$;
