# Laverdure multi-business implementation

## Product decisions
- One shared codebase and Supabase project initially.
- Each business receives its own branded experience (logo, colors, business name).
- Owners/managers administer their own business; Laverdure platform operations remain centralized.
- Monthly and yearly billing intervals are supported.
- Custom domains are supported as a business setting, but DNS/SSL/domain routing is a later deployment step.

## Compatibility-first rollout
1. Add tenant identity and membership schema without changing the live database.
2. Backfill all existing La Verdure profiles, menu items, orders, order items and stock movements to the original La Verdure tenant.
3. Update authentication to resolve the active business membership.
4. Add business-aware public ordering routes and branded configuration loading.
5. Add tenant filters and business_id on every read/write path, including stock RPCs.
6. Replace permissive legacy RLS policies with tenant-scoped policies and verify anonymous public ordering.
7. Add trusted owner onboarding, platform administration and subscription billing.
8. Only then make business_id NOT NULL and onboard another live business.

## Safety gates
- The migration in supabase/migrations is additive and is not applied to production by this branch.
- Do not onboard another business until every operational table, storage object path, RPC, report and realtime subscription is tenant-scoped.
- Do not expose service-role keys in the browser.
- Provision owners/memberships through trusted server-side logic; never trust signup metadata for business_id, role or subscription state.
- Custom domains require verified domain ownership and host-to-business resolution before they are enabled.
- Billing status must be verified server-side with the payment provider; never accept a client-provided "paid" flag.

## Known remaining work
- Existing frontend pages still assume one restaurant and do not yet select a business context.
- Existing operational tables have nullable business_id during the transition. This is intentional for compatibility, not the final security posture.
- Existing RLS policies on operational tables must be reviewed and replaced before second-tenant production use.
- Supabase database branching is unavailable on the current plan; test this migration in a separate disposable Supabase project or after plan upgrade before production application.
