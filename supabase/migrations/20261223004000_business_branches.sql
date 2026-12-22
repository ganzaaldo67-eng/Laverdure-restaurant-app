-- Business branch/location directory. Operational tables remain business-scoped;
-- branch-level order/inventory attribution is a separate rollout gate.
begin;
create table if not exists public.business_branches (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 100),
  code text,
  address text,
  phone text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint business_branches_code_unique unique (business_id, code)
);
create index if not exists business_branches_business_idx
  on public.business_branches (business_id, is_active, name);
alter table public.business_branches enable row level security;
drop policy if exists business_branches_member_read on public.business_branches;
create policy business_branches_member_read on public.business_branches
  for select to authenticated
  using (private.is_active_business_member(business_id) or private.is_platform_admin());
drop policy if exists business_branches_manager_insert on public.business_branches;
create policy business_branches_manager_insert on public.business_branches
  for insert to authenticated
  with check (private.is_business_manager(business_id));
drop policy if exists business_branches_manager_update on public.business_branches;
create policy business_branches_manager_update on public.business_branches
  for update to authenticated
  using (private.is_business_manager(business_id))
  with check (private.is_business_manager(business_id));
drop policy if exists business_branches_manager_delete on public.business_branches;
create policy business_branches_manager_delete on public.business_branches
  for delete to authenticated
  using (private.is_business_manager(business_id));
create or replace function private.touch_business_branch_updated_at()
returns trigger language plpgsql set search_path=pg_catalog as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists touch_business_branch_updated_at on public.business_branches;
create trigger touch_business_branch_updated_at before update on public.business_branches
for each row execute function private.touch_business_branch_updated_at();
commit;