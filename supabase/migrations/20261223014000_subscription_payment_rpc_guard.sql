-- PostgREST exposes public RPCs only. This wrapper is locked to service_role.
create or replace function public.complete_verified_subscription_payment(
  p_payment_id uuid,
  p_provider_transaction_id text,
  p_provider_status text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'service_role required';
  end if;
  return private.complete_verified_subscription_payment(
    p_payment_id, p_provider_transaction_id, p_provider_status
  );
end;
$$;
revoke all on function public.complete_verified_subscription_payment(uuid,text,text) from public, anon, authenticated;
grant execute on function public.complete_verified_subscription_payment(uuid,text,text) to service_role;
