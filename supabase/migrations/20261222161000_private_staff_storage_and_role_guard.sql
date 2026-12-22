-- Follow-up security hardening for La Verdure.
-- Review-branch migration only. Do not apply to production until the
-- application branch has passed CI and the migration is reviewed.

begin;

-- Private helper schema for profile/storage authorization.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create or replace function private.is_admin_or_manager()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.role in ('admin','manager')
      and p.status = 'active'
  );
$$;
revoke all on function private.is_admin_or_manager() from public, anon;
grant execute on function private.is_admin_or_manager() to authenticated;

-- Remove every existing policy that mentions either private identity bucket.
do $$
declare r record;
begin
  for r in
    select policyname
    from pg_catalog.pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and (
        coalesce(qual, '') ilike '%staff-ids%'
        or coalesce(qual, '') ilike '%staff-photos%'
        or coalesce(with_check, '') ilike '%staff-ids%'
        or coalesce(with_check, '') ilike '%staff-photos%'
      )
  loop
    execute format('drop policy %I on storage.objects', r.policyname);
  end loop;
end $$;

update storage.buckets set public = false
where id in ('staff-ids', 'staff-photos');

create policy "Staff can read own identity files"
on storage.objects for select to authenticated
using (
  bucket_id in ('staff-ids', 'staff-photos')
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select private.is_admin_or_manager())
  )
);

create policy "Staff can upload own identity files"
on storage.objects for insert to authenticated
with check (
  bucket_id in ('staff-ids', 'staff-photos')
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Staff can update own identity files"
on storage.objects for update to authenticated
using (
  bucket_id in ('staff-ids', 'staff-photos')
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id in ('staff-ids', 'staff-photos')
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Staff can delete own identity files"
on storage.objects for delete to authenticated
using (
  bucket_id in ('staff-ids', 'staff-photos')
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

-- Replace permissive/overlapping profile policies with explicit ownership and manager access.
do $$
declare r record;
begin
  for r in
    select policyname from pg_catalog.pg_policies
    where schemaname = 'public' and tablename = 'profiles'
  loop
    execute format('drop policy %I on public.profiles', r.policyname);
  end loop;
end $$;

create policy "Users read own profile or managers read all"
on public.profiles for select to authenticated
using (
  id = (select auth.uid())
  or (select private.is_admin_or_manager())
);

create policy "Users update own profile or managers update all"
on public.profiles for update to authenticated
using (
  id = (select auth.uid())
  or (select private.is_admin_or_manager())
)
with check (
  id = (select auth.uid())
  or (select private.is_admin_or_manager())
);

-- Never trust role supplied through user-editable signup metadata.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (
    id, email, full_name, phone, emergency_name, emergency_phone, role, status
  )
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data ->> 'phone',
    new.raw_user_meta_data ->> 'emergency_name',
    new.raw_user_meta_data ->> 'emergency_phone',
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
     and not (select private.is_admin_or_manager())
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

revoke all on function public.is_admin_or_manager() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;

commit;
