create unique index if not exists subscription_payment_one_pending_per_business
  on public.subscription_payment_attempts(business_id)
  where status = 'pending';
