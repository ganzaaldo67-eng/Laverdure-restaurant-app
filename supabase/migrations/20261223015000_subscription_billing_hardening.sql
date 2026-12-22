-- Billing hardening: expose enabled plan catalogue to signed-in tenants,
-- grant backend table privileges, and serialize paid-period updates per business.
drop policy if exists "Business users view enabled subscription plans" on public.business_subscription_plans;
create policy "Business users view enabled subscription plans"
  on public.business_subscription_plans for select to authenticated
  using (enabled = true);

grant all on public.business_subscription_plans to service_role;
grant all on public.subscription_payment_attempts to service_role;
grant all on public.billing_events to service_role;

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

  -- Serialize all activations for this tenant, including first subscription creation.
  perform 1 from public.businesses where id = v_payment.business_id for update;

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
