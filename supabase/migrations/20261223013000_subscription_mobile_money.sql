-- Subscription payment processing for MTN MoMo and Airtel Money.
-- Pricing is intentionally disabled until platform owners configure approved RWF amounts.
create table if not exists public.business_subscription_plans (
  plan text primary key check (plan in ('starter','professional','premium')),
  monthly_amount_minor bigint,
  yearly_amount_minor bigint,
  currency text not null default 'RWF' check (currency = 'RWF'),
  enabled boolean not null default false,
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (monthly_amount_minor is null or monthly_amount_minor > 0),
  check (yearly_amount_minor is null or yearly_amount_minor > 0)
);
insert into public.business_subscription_plans(plan) values
 ('starter'),('professional'),('premium')
on conflict (plan) do nothing;

create table if not exists public.subscription_payment_attempts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  created_by uuid not null references auth.users(id),
  plan text not null references public.business_subscription_plans(plan),
  billing_interval text not null check (billing_interval in ('monthly','yearly')),
  provider text not null check (provider in ('mtn_momo','airtel_money')),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null default 'RWF' check (currency = 'RWF'),
  payer_msisdn text not null,
  provider_reference_id text not null,
  provider_transaction_id text,
  status text not null default 'pending' check (status in ('pending','paid','failed','expired')),
  provider_status text,
  failure_reason text,
  paid_at timestamptz,
  expires_at timestamptz not null default (now() + interval '30 minutes'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(provider, provider_reference_id)
);
create index if not exists subscription_payment_attempts_business_created_idx
  on public.subscription_payment_attempts(business_id, created_at desc);
create index if not exists subscription_payment_attempts_pending_expiry_idx
  on public.subscription_payment_attempts(status, expires_at)
  where status = 'pending';

alter table public.business_subscription_plans enable row level security;
alter table public.subscription_payment_attempts enable row level security;

drop policy if exists "Platform admins manage subscription plans" on public.business_subscription_plans;
create policy "Platform admins manage subscription plans"
  on public.business_subscription_plans for all to authenticated
  using (private.is_platform_admin())
  with check (private.is_platform_admin());

drop policy if exists "Business users view enabled subscription plans" on public.business_subscription_plans;
create policy "Business users view enabled subscription plans"
  on public.business_subscription_plans for select to authenticated
  using (enabled = true);

drop policy if exists "Business managers read own payment attempts" on public.subscription_payment_attempts;
create policy "Business managers read own payment attempts"
  on public.subscription_payment_attempts for select to authenticated
  using (private.is_business_manager(business_id) or private.is_platform_admin());

revoke all on public.business_subscription_plans from anon, authenticated;
grant select on public.business_subscription_plans to authenticated;
grant insert, update, delete on public.business_subscription_plans to authenticated;
revoke all on public.subscription_payment_attempts from anon, authenticated;
grant select on public.subscription_payment_attempts to authenticated;

create or replace function private.complete_verified_subscription_payment(
  p_payment_id uuid,
  p_provider_transaction_id text,
  p_provider_status text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.subscription_payment_attempts%rowtype;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_existing_id uuid;
  v_existing_period_end timestamptz;
begin
  if p_provider_status not in ('SUCCESSFUL','TS') then
    raise exception 'Provider status is not a verified success';
  end if;

  select * into v_payment
  from public.subscription_payment_attempts
  where id = p_payment_id
  for update;

  if not found then
    raise exception 'Payment attempt not found';
  end if;

  if v_payment.status = 'paid' then
    return true;
  end if;
  if v_payment.status <> 'pending' or v_payment.expires_at < now() then
    return false;
  end if;

  select id, current_period_end into v_existing_id, v_existing_period_end
  from public.business_subscriptions
  where business_id = v_payment.business_id
  order by created_at desc
  limit 1
  for update;

  v_period_start := greatest(now(), coalesce(v_existing_period_end, now()));
  v_period_end := case when v_payment.billing_interval = 'yearly'
    then v_period_start + interval '1 year'
    else v_period_start + interval '1 month' end;

  update public.subscription_payment_attempts
  set status = 'paid',
      provider_transaction_id = p_provider_transaction_id,
      provider_status = p_provider_status,
      paid_at = now(),
      updated_at = now()
  where id = p_payment_id and status = 'pending';

  if v_existing_id is null then
    insert into public.business_subscriptions(
      business_id, plan, billing_interval, status, provider,
      provider_subscription_id, amount_minor, currency,
      current_period_start, current_period_end
    ) values (
      v_payment.business_id, v_payment.plan, v_payment.billing_interval,
      'active', v_payment.provider, p_provider_transaction_id,
      v_payment.amount_minor, v_payment.currency, v_period_start, v_period_end
    );
  else
    update public.business_subscriptions
    set plan = v_payment.plan,
        billing_interval = v_payment.billing_interval,
        status = 'active',
        provider = v_payment.provider,
        provider_subscription_id = p_provider_transaction_id,
        amount_minor = v_payment.amount_minor,
        currency = v_payment.currency,
        current_period_start = v_period_start,
        current_period_end = v_period_end,
        updated_at = now()
    where id = v_existing_id;
  end if;

  update public.businesses
  set subscription_plan = v_payment.plan,
      billing_interval = v_payment.billing_interval,
      subscription_status = 'active',
      subscription_started_at = v_period_start,
      subscription_ends_at = v_period_end,
      billing_provider = v_payment.provider,
      billing_subscription_id = p_provider_transaction_id,
      updated_at = now()
  where id = v_payment.business_id;

  return true;
end;
$$;

revoke all on function private.complete_verified_subscription_payment(uuid,text,text) from public, anon, authenticated;
grant execute on function private.complete_verified_subscription_payment(uuid,text,text) to service_role;
