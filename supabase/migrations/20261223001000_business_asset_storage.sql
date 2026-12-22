-- Business logo/assets bucket with public read and tenant-manager write access.
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('business-assets','business-assets',true,5242880,array['image/png','image/jpeg','image/webp','image/svg+xml'])
on conflict(id) do update set public=true,file_size_limit=5242880,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists business_assets_public_read on storage.objects;
create policy business_assets_public_read on storage.objects
for select to public using(bucket_id='business-assets');

drop policy if exists business_assets_manager_insert on storage.objects;
create policy business_assets_manager_insert on storage.objects
for insert to authenticated
with check (
 bucket_id='business-assets'
 and name ~* '^[0-9a-f-]{36}/'
 and private.is_business_manager(split_part(name,'/',1)::uuid)
);

drop policy if exists business_assets_manager_update on storage.objects;
create policy business_assets_manager_update on storage.objects
for update to authenticated
using (
 bucket_id='business-assets'
 and name ~* '^[0-9a-f-]{36}/'
 and private.is_business_manager(split_part(name,'/',1)::uuid)
)
with check (
 bucket_id='business-assets'
 and name ~* '^[0-9a-f-]{36}/'
 and private.is_business_manager(split_part(name,'/',1)::uuid)
);

drop policy if exists business_assets_manager_delete on storage.objects;
create policy business_assets_manager_delete on storage.objects
for delete to authenticated
using (
 bucket_id='business-assets'
 and name ~* '^[0-9a-f-]{36}/'
 and private.is_business_manager(split_part(name,'/',1)::uuid)
);
commit;
