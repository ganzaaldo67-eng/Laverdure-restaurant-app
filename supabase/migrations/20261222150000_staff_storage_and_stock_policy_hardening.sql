-- La Verdure security hardening (DRAFT)
-- This migration is intentionally committed to the review branch only.
-- Do not apply to production until the app changes for private storage and
-- customer order submission have been reviewed and tested.

begin;

-- 1) Staff identity documents and face photos must never be publicly readable.
update storage.buckets
set public = false
where id in ('staff-ids', 'staff-photos');

-- Remove existing policies for these two buckets so old public-read rules
-- cannot remain effective. Policies for unrelated buckets are untouched.
do $$
declare p record;
begin
  for p in
    select policyname
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and (
        coalesce(qual, '') ilike '%staff-ids%'
        or coalesce(qual, '') ilike '%staff-photos%'
        or coalesce(with_check, '') ilike '%staff-ids%'
        or coalesce(with_check, '') ilike '%staff-photos%'
      )
  loop
    execute format('drop policy if exists %I on storage.objects', p.policyname);
  end loop;
end $$;

create policy "Staff can read own identity files"
on storage.objects for select
to authenticated
using (
  bucket_id in ('staff-ids', 'staff-photos')
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.is_admin_or_manager()
  )
);

create policy "Staff can upload own identity files"
on storage.objects for insert
to authenticated
with check (
  bucket_id in ('staff-ids', 'staff-photos')
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "Staff can update own identity files"
on storage.objects for update
to authenticated
using (
  bucket_id in ('staff-ids', 'staff-photos')
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id in ('staff-ids', 'staff-photos')
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "Staff can delete own identity files"
on storage.objects for delete
to authenticated
using (
  bucket_id in ('staff-ids', 'staff-photos')
  and (storage.foldername(name))[1] = auth.uid()::text
);

-- 2) A new account must never be able to choose its own privileged role
-- through user-editable auth metadata. Every new profile starts pending.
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

-- 3) Remove anonymous stock updates and broad authenticated updates.
drop policy if exists "public_update_stock" on public.menu_items;
drop policy if exists "staff_update_menu_items" on public.menu_items;
drop policy if exists "Staff can manage menu" on public.menu_items;

create policy "Managers can manage menu items"
on public.menu_items for all
to authenticated
using (public.is_admin_or_manager())
with check (public.is_admin_or_manager());

-- Staff can still read the public menu; menu writes require admin/manager.

commit;

-- Follow-up required before production:
-- * Replace getPublicUrl() usage with stored object paths + createSignedUrl().
-- * Replace client-side stock read/update loops with a reviewed transactional
--   order RPC. Do not grant anonymous callers a raw stock-adjustment function.
-- * Replace public order SELECT/UPDATE/DELETE policies with customer-safe RPCs
--   and staff-only policies; current customer ordering code depends on those
--   broad policies, so removing them before refactoring would break ordering.
