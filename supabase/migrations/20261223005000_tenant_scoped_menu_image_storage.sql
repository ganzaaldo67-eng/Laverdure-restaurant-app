-- Tenant-scoped menu image storage.
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('menu-images','menu-images',true,5242880,array['image/png','image/jpeg','image/webp'])
on conflict(id) do update set public=true,file_size_limit=5242880,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists menu_images_public_read on storage.objects;
create policy menu_images_public_read on storage.objects
for select to public using(bucket_id='menu-images');

drop policy if exists menu_images_manager_insert on storage.objects;
create policy menu_images_manager_insert on storage.objects
for insert to authenticated
with check(bucket_id='menu-images' and name ~* '^[0-9a-f-]{36}/' and private.is_business_manager(split_part(name,'/',1)::uuid));

drop policy if exists menu_images_manager_update on storage.objects;
create policy menu_images_manager_update on storage.objects
for update to authenticated
using(bucket_id='menu-images' and name ~* '^[0-9a-f-]{36}/' and private.is_business_manager(split_part(name,'/',1)::uuid))
with check(bucket_id='menu-images' and name ~* '^[0-9a-f-]{36}/' and private.is_business_manager(split_part(name,'/',1)::uuid));

drop policy if exists menu_images_manager_delete on storage.objects;
create policy menu_images_manager_delete on storage.objects
for delete to authenticated
using(bucket_id='menu-images' and name ~* '^[0-9a-f-]{36}/' and private.is_business_manager(split_part(name,'/',1)::uuid));
commit;
