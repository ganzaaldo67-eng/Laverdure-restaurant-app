-- Close legacy helper RPCs and make billing event access service-only.
begin;
revoke all on function public.is_business_active(uuid) from public,anon,authenticated;
revoke all on function public.is_active_business_member(uuid) from public,anon,authenticated;
drop policy if exists billing_events_service_role_all on public.billing_events;
create policy billing_events_service_role_all on public.billing_events
for all to service_role using(true) with check(true);
commit;
