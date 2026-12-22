-- Follow-up security hardening for La Verdure.
-- Review-branch migration only. Do not apply to production until the
-- application branch has passed CI and the migration is reviewed.

begin;

-- Private staff identity storage. Keep public menu images untouched.
update storage.buckets set public = false
where id in ('staff-ids', 'staff-photos');

drop policy if exists "Public read staff ids" on storage.objects;
drop policy if exists "Public read staff photos" on storage.objects;
drop policy if exists "Staff upload ids" on storage.objects;
drop policy if exists "Staff upload photos" on storage.objects;

create policy "Staff can read own identity files"
on storage.objects for select to authenticated
using (
  bucket_id in ('staff-ids', 'staff-photos')
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.is_admin_or_manager()
  )
);

create policy "Staff can upload own identity files"
on storage.objects for insert to authenticated
with check (
  bucket_id in ('staff-ids', 'staff-photos')
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "Staff can update own identity files"
on storage.objects for update to authenticated
using (
  bucket_id in ('staff-ids', 'staff-photos')
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id in ('staff-ids', 'staff-photos')
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "Staff can delete own identity files"
on storage.objects for delete to authenticated
using (
  bucket_id in ('staff-ids', 'staff-photos')
  and (storage.foldername(name))[1] = auth.uid()::text
);

-- Never trust role supplied through user-editable signup metadata.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, role, status)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    'pending',
    'pending'
  );
  return new;
end;
$$;

-- A user may edit their contact details, but cannot self-assign a role
-- or activate their account. Admins/managers retain the approval workflow.
create or replace function public.protect_profile_privileges()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() = old.id
     and not public.is_admin_or_manager()
     and (new.role is distinct from old.role
          or new.status is distinct from old.status) then
    raise exception 'Only an administrator or manager can change staff role or status';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_privileges on public.profiles;
create trigger protect_profile_privileges
before update on public.profiles
for each row execute function public.protect_profile_privileges();

commit;
