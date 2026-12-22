-- Public resolver for verified custom business domains.
create or replace function public.get_public_business_by_domain(p_hostname text)
returns table(id uuid,slug text,name text,logo_url text,primary_color text,accent_color text)
language sql stable security definer set search_path=pg_catalog,public
as $$
 select b.id,b.slug,b.name,b.logo_url,b.primary_color,b.accent_color
 from public.business_domains d
 join public.businesses b on b.id=d.business_id
 where d.hostname=lower(btrim(p_hostname))
   and d.status='verified'
   and d.verified_at is not null
   and b.status='active'
 limit 1;
$$;
revoke all on function public.get_public_business_by_domain(text) from public;
grant execute on function public.get_public_business_by_domain(text) to anon,authenticated;
