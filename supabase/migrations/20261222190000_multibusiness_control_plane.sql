-- Multi-business control plane and tenant security
-- This migration was tested only on laverdure-multibusiness-test.
-- Do not apply to production until every staff write sends business_id.

begin;
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

alter table public.businesses
  add column if not exists custom_domain_verified_at timestamptz,
  add column if not exists trial_ends_at timestamptz,
  add column if not exists billing_provider text,
  add column if not exists billing_customer_id text,
  add column if not exists billing_subscription_id text,
  add column if not exists settings jsonb not null default '{}'::jsonb;

create table if not exists public.business_domains (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  hostname text not null unique,
  verification_token text not null default encode(gen_random_bytes(24), 'hex'),
  status text not null default 'pending' check (status in ('pending','verified','disabled')),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (business_id, hostname)
);
create table if not exists public.business_subscriptions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  plan text not null check (plan in ('starter','professional','premium')),
  billing_interval text not null check (billing_interval in ('monthly','yearly')),
  status text not null check (status in ('trial','active','past_due','cancelled','expired')),
  provider text, provider_subscription_id text, amount_minor bigint,
  currency text not null default 'RWF',
  current_period_start timestamptz, current_period_end timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists business_subscriptions_provider_ref_idx
  on public.business_subscriptions(provider, provider_subscription_id)
  where provider_subscription_id is not null;
create table if not exists public.billing_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null, provider_event_id text not null, event_type text not null,
  business_id uuid references public.businesses(id) on delete set null,
  payload jsonb not null default '{}'::jsonb, processed_at timestamptz,
  processing_error text, created_at timestamptz not null default now(),
  unique (provider, provider_event_id)
);
create table if not exists public.business_audit_logs (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null, entity_type text, entity_id text,
  metadata jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
create index if not exists business_domains_business_idx on public.business_domains(business_id);
create index if not exists business_subscriptions_business_idx on public.business_subscriptions(business_id, created_at desc);
create index if not exists billing_events_business_idx on public.billing_events(business_id, created_at desc);
create index if not exists business_audit_logs_business_idx on public.business_audit_logs(business_id, created_at desc);

create or replace function private.is_platform_admin()
returns boolean language sql stable security definer set search_path = pg_catalog
as $$ select coalesce((auth.jwt() -> 'app_metadata' ->> 'platform_admin') = 'true', false); $$;
create or replace function private.is_active_business_member(p_business_id uuid)
returns boolean language sql stable security definer set search_path = pg_catalog, public
as $$ select exists (select 1 from public.business_memberships bm where bm.business_id=p_business_id and bm.user_id=(select auth.uid()) and bm.status='active'); $$;
create or replace function private.is_business_manager(p_business_id uuid)
returns boolean language sql stable security definer set search_path = pg_catalog, public
as $$ select private.is_platform_admin() or exists (select 1 from public.business_memberships bm where bm.business_id=p_business_id and bm.user_id=(select auth.uid()) and bm.status='active' and bm.role in ('owner','manager')); $$;
revoke all on function private.is_platform_admin() from public;
revoke all on function private.is_active_business_member(uuid) from public, anon;
revoke all on function private.is_business_manager(uuid) from public, anon;
grant execute on function private.is_platform_admin() to authenticated;
grant execute on function private.is_active_business_member(uuid) to authenticated;
grant execute on function private.is_business_manager(uuid) to authenticated;

create or replace function public.create_business_for_current_user(p_name text,p_slug text,p_contact_email text default null,p_contact_phone text default null,p_billing_interval text default 'monthly')
returns uuid language plpgsql security definer set search_path = pg_catalog, public
as $$
declare v_user_id uuid := auth.uid(); v_business_id uuid; v_name text := btrim(p_name); v_slug text := lower(btrim(p_slug));
begin
 if v_user_id is null then raise exception 'Authentication required'; end if;
 if v_name is null or length(v_name) not between 2 and 100 then raise exception 'Business name must be between 2 and 100 characters'; end if;
 if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(v_slug)>48 then raise exception 'Choose a URL slug using lowercase letters, numbers and hyphens'; end if;
 if p_billing_interval not in ('monthly','yearly') then raise exception 'Billing interval must be monthly or yearly'; end if;
 insert into public.businesses(name,slug,contact_email,contact_phone,status,subscription_plan,billing_interval,subscription_status,subscription_started_at,trial_ends_at)
 values(v_name,v_slug,nullif(btrim(p_contact_email),''),nullif(btrim(p_contact_phone),''),'active','starter',p_billing_interval,'trial',now(),now()+interval '14 days')
 returning id into v_business_id;
 insert into public.business_memberships(business_id,user_id,role,status) values(v_business_id,v_user_id,'owner','active');
 insert into public.business_subscriptions(business_id,plan,billing_interval,status,amount_minor,currency,current_period_start,current_period_end)
 values(v_business_id,'starter',p_billing_interval,'trial',0,'RWF',now(),now()+interval '14 days');
 insert into public.business_audit_logs(business_id,actor_user_id,action,entity_type,metadata)
 values(v_business_id,v_user_id,'business.created','business',jsonb_build_object('slug',v_slug,'billing_interval',p_billing_interval));
 return v_business_id;
end; $$;
revoke all on function public.create_business_for_current_user(text,text,text,text,text) from public, anon;
grant execute on function public.create_business_for_current_user(text,text,text,text,text) to authenticated;

create or replace function public.update_business_branding(p_business_id uuid,p_name text,p_logo_url text,p_primary_color text,p_accent_color text)
returns void language plpgsql security definer set search_path = pg_catalog, public, private
as $$
begin
 if auth.uid() is null or not private.is_business_manager(p_business_id) then raise exception 'Business owner or manager permission required'; end if;
 if p_name is null or length(btrim(p_name)) not between 2 and 100 then raise exception 'Business name must be between 2 and 100 characters'; end if;
 if p_primary_color !~ '^#[0-9A-Fa-f]{6}$' or p_accent_color !~ '^#[0-9A-Fa-f]{6}$' then raise exception 'Brand colors must be six-digit hexadecimal colors'; end if;
 update public.businesses set name=btrim(p_name),logo_url=nullif(btrim(p_logo_url),''),primary_color=p_primary_color,accent_color=p_accent_color,updated_at=now() where id=p_business_id;
 insert into public.business_audit_logs(business_id,actor_user_id,action,entity_type,entity_id) values(p_business_id,auth.uid(),'business.branding.updated','business',p_business_id::text);
end; $$;
revoke all on function public.update_business_branding(uuid,text,text,text,text) from public, anon;
grant execute on function public.update_business_branding(uuid,text,text,text,text) to authenticated;

create or replace function public.request_business_domain(p_business_id uuid,p_hostname text)
returns text language plpgsql security definer set search_path = pg_catalog, public, private
as $$
declare v_host text := lower(btrim(p_hostname)); v_token text;
begin
 if auth.uid() is null or not private.is_business_manager(p_business_id) then raise exception 'Business owner or manager permission required'; end if;
 if v_host !~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$' or length(v_host)>253 then raise exception 'Enter a valid domain name without protocol or path'; end if;
 insert into public.business_domains(business_id,hostname) values(p_business_id,v_host)
 on conflict(hostname) do update set verification_token=encode(gen_random_bytes(24),'hex'),status='pending',verified_at=null
 where public.business_domains.business_id=excluded.business_id
 returning verification_token into v_token;
 if v_token is null then raise exception 'This domain is already registered to another business'; end if;
 return v_token;
end; $$;
revoke all on function public.request_business_domain(uuid,text) from public, anon;
grant execute on function public.request_business_domain(uuid,text) to authenticated;

do $$ declare r record; begin
 for r in select schemaname,tablename,policyname from pg_policies where schemaname='public' and tablename in ('businesses','business_memberships','business_domains','business_subscriptions','billing_events','business_audit_logs','profiles','menu_items','orders','order_items','stock_movements')
 loop execute format('drop policy if exists %I on %I.%I',r.policyname,r.schemaname,r.tablename); end loop;
end $$;

alter table public.businesses enable row level security;
alter table public.business_memberships enable row level security;
alter table public.business_domains enable row level security;
alter table public.business_subscriptions enable row level security;
alter table public.billing_events enable row level security;
alter table public.business_audit_logs enable row level security;
alter table public.profiles enable row level security;
alter table public.menu_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.stock_movements enable row level security;

create policy businesses_read_member on public.businesses for select to authenticated using(private.is_active_business_member(id) or private.is_platform_admin());
create policy memberships_read_self_or_manager on public.business_memberships for select to authenticated using(user_id=(select auth.uid()) or private.is_business_manager(business_id));
create policy domains_read_manager on public.business_domains for select to authenticated using(private.is_business_manager(business_id));
create policy subscriptions_read_manager on public.business_subscriptions for select to authenticated using(private.is_business_manager(business_id));
create policy audit_read_manager on public.business_audit_logs for select to authenticated using(private.is_business_manager(business_id));
create policy profiles_read_same_business on public.profiles for select to authenticated using(id=(select auth.uid()) or private.is_active_business_member(business_id) or private.is_platform_admin());
create policy profiles_update_self_or_manager on public.profiles for update to authenticated using(id=(select auth.uid()) or private.is_business_manager(business_id)) with check(id=(select auth.uid()) or private.is_business_manager(business_id));
create policy menu_public_active_business_read on public.menu_items for select using(exists(select 1 from public.businesses b where b.id=business_id and b.status='active'));
create policy menu_manager_insert on public.menu_items for insert to authenticated with check(private.is_business_manager(business_id));
create policy menu_manager_update on public.menu_items for update to authenticated using(private.is_business_manager(business_id)) with check(private.is_business_manager(business_id));
create policy menu_manager_delete on public.menu_items for delete to authenticated using(private.is_business_manager(business_id));
create policy orders_member_read on public.orders for select to authenticated using(private.is_active_business_member(business_id) or private.is_platform_admin());
create policy orders_member_insert on public.orders for insert to authenticated with check(private.is_active_business_member(business_id));
create policy orders_member_update on public.orders for update to authenticated using(private.is_active_business_member(business_id)) with check(private.is_active_business_member(business_id));
create policy orders_manager_delete on public.orders for delete to authenticated using(private.is_business_manager(business_id));
create policy order_items_member_read on public.order_items for select to authenticated using(private.is_active_business_member(business_id) or private.is_platform_admin());
create policy order_items_member_insert on public.order_items for insert to authenticated with check(private.is_active_business_member(business_id));
create policy order_items_manager_update on public.order_items for update to authenticated using(private.is_business_manager(business_id)) with check(private.is_business_manager(business_id));
create policy order_items_manager_delete on public.order_items for delete to authenticated using(private.is_business_manager(business_id));
create policy stock_member_read on public.stock_movements for select to authenticated using(private.is_active_business_member(business_id) or private.is_platform_admin());
create policy stock_manager_insert on public.stock_movements for insert to authenticated with check(private.is_business_manager(business_id));
create policy domains_platform_admin_update on public.business_domains for update to authenticated using(private.is_platform_admin()) with check(private.is_platform_admin());
create policy businesses_platform_admin_all on public.businesses for all to authenticated using(private.is_platform_admin()) with check(private.is_platform_admin());
commit;
