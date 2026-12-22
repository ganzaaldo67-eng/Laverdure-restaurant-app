-- Consolidate SELECT policy to avoid multiple permissive policy evaluation.
drop policy if exists "Platform admins manage subscription plans" on public.business_subscription_plans;
drop policy if exists "Business users view enabled subscription plans" on public.business_subscription_plans;

create policy "View enabled plans or manage plans as platform admin"
  on public.business_subscription_plans for select to authenticated
  using (enabled = true or private.is_platform_admin());

create policy "Platform admins insert subscription plans"
  on public.business_subscription_plans for insert to authenticated
  with check (private.is_platform_admin());

create policy "Platform admins update subscription plans"
  on public.business_subscription_plans for update to authenticated
  using (private.is_platform_admin())
  with check (private.is_platform_admin());

create policy "Platform admins delete subscription plans"
  on public.business_subscription_plans for delete to authenticated
  using (private.is_platform_admin());
