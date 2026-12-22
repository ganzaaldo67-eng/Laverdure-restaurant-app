-- Laverdure multi-business foundation (additive / compatibility-first).
-- This migration is intentionally NOT applied to production by this change.
-- Stage 1 preserves the existing single-restaurant app while introducing
-- business identity, membership, branding, domains and subscription metadata.
-- Tenant RLS and application routing must be completed and tested before
-- onboarding a second business or enforcing NOT NULL on business_id.

begin;

create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  legal_name text,
  contact_email text,
  contact_phone text,
  address text,
  logo_url text,
  primary_color text not null default '#0B3D2E',
  accent_color text not null default '#E0B12B',
  custom_domain text unique,
  status text not null default 'active'
    check (status in ('pending','active','suspended','archived')),
  subscription_plan text not null default 'starter'
    check (subscription_plan in ('starter','professional','premium')),
  billing_interval text
    check (billing_interval in ('monthly','yearly')),
  subscription_status text not null default 'trial'
    check (subscription_status in ('trial','active','past_due','cancelled','expired')),
  subscription_started_at timestamptz,
  subscription_ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.business_memberships (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','manager','staff')),
  status text not null default 'active'
    check (status in ('invited','active','suspended')),
  created_at timestamptz not null default now(),
  unique (business_id, user_id)
);

create index if not exists business_memberships_user_idx
  on public.business_memberships(user_id);
create index if not exists business_memberships_business_idx
  on public.business_memberships(business_id);

-- Nullable during the compatibility phase so the currently deployed frontend
-- continues to work until all routes and inserts pass an explicit business ID.
alter table public.profiles
  add column if not exists business_id uuid references public.businesses(id);

alter table public.menu_items
  add column if not exists business_id uuid references public.businesses(id);

alter table public.orders
  add column if not exists business_id uuid references public.businesses(id);

alter table public.order_items
  add column if not exists business_id uuid references public.businesses(id);

alter table public.stock_movements
  add column if not exists business_id uuid references public.businesses(id);

-- Create the original restaurant tenant exactly once and preserve existing rows.
insert into public.businesses (name, slug, status)
values ('La Verdure', 'la-verdure', 'active')
on conflict (slug) do nothing;

-- Existing data belongs to the original restaurant. Only fill missing values.
update public.profiles
set business_id = (select id from public.businesses where slug = 'la-verdure')
where business_id is null;

update public.menu_items
set business_id = (select id from public.businesses where slug = 'la-verdure')
where business_id is null;

update public.orders
set business_id = (select id from public.businesses where slug = 'la-verdure')
where business_id is null;

update public.order_items oi
set business_id = o.business_id
from public.orders o
where oi.order_id = o.id
  and oi.business_id is null;

update public.stock_movements sm
set business_id = coalesce(
  (select mi.business_id from public.menu_items mi where mi.id = sm.menu_item_id),
  (select o.business_id from public.orders o where o.id = sm.order_id),
  (select id from public.businesses where slug = 'la-verdure')
)
where sm.business_id is null;

-- Migrate current staff into the original restaurant membership model.
-- Existing admin becomes owner; manager-like roles become managers; all others
-- remain staff. Existing profile role/status values are not modified.
insert into public.business_memberships (business_id, user_id, role, status)
select
  p.business_id,
  p.id,
  case
    when p.role = 'admin' then 'owner'
    when p.role in ('manager','operations_manager','room_manager') then 'manager'
    else 'staff'
  end,
  case when p.status = 'active' then 'active' else 'suspended' end
from public.profiles p
where p.business_id is not null
on conflict (business_id, user_id) do nothing;

alter table public.businesses enable row level security;
alter table public.business_memberships enable row level security;

-- Members can read their own business profile; platform admin policies are
-- deliberately deferred until a trusted platform-admin identity is defined.
drop policy if exists "Members read their businesses" on public.businesses;
create policy "Members read their businesses"
on public.businesses for select to authenticated
using (
  exists (
    select 1 from public.business_memberships bm
    where bm.business_id = businesses.id
      and bm.user_id = (select auth.uid())
      and bm.status = 'active'
  )
);

drop policy if exists "Users read their own business memberships" on public.business_memberships;
create policy "Users read their own business memberships"
on public.business_memberships for select to authenticated
using (user_id = (select auth.uid()));

-- No client-side INSERT/UPDATE/DELETE policies are added for tenant or
-- membership records. Provisioning must be done by trusted server-side logic.

commit;
