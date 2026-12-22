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

## Test evidence — 22 December 2026
- Created an isolated Supabase project, `laverdure-multibusiness-test`, in EU Central. No production rows or credentials were copied.
- Applied the multi-business foundation migration successfully to a disposable fixture schema.
- Compared the five target production table schemas and confirmed the migration's referenced columns and relationships exist in production: profiles.id, profiles.role/status, menu_items.id, orders.id, order_items.order_id, stock_movements.menu_item_id/order_id.
- Seeded one synthetic auth user and one synthetic record in each operational table in the isolated project; ran the backfill.
- Verified one La Verdure tenant, one active owner membership, and business_id populated on all five fixture tables.
- Verified order-item and stock-to-menu tenant references had zero mismatches.
- Re-applied the complete migration as an idempotency check; it succeeded without duplicate La Verdure tenant or owner membership rows.
- Tested the new businesses/memberships SELECT policies with simulated authenticated JWT subjects: the active owner saw one business and one membership; an unassigned user saw zero of either.
- The isolation test covers only the new business identity tables. It does not establish isolation for operational tables or the frontend.
- Production project was not migrated or modified.

## Production RLS audit — read-only finding
- The existing production policies are not tenant-scoped. In particular, orders and order_items currently have permissive public SELECT/INSERT/UPDATE/DELETE policies with unconditional predicates; menu_items has public read and anonymous stock-update policies; stock_movements policies allow authenticated reads/inserts without a business membership predicate.
- Existing profile authorization policies rely on role helper functions that inspect profiles rather than tenant memberships. The production helper functions get_user_role() and is_admin_or_manager() are SECURITY DEFINER; their execute grants and search_path behavior must be reviewed and restricted as part of the security migration.
- These policies predate this multi-business branch. They are documented as a blocker, not modified here. Replacing them safely requires a tested public-ordering design (customers must not be able to read or change other customers' orders) and tenant-aware stock RPCs.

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
- The app still needs tenant-aware auth, public ordering/business resolution, business_id on all inserts/updates, and tenant-safe stock RPCs.
- The current test schema is a controlled fixture; perform a broader staging run against a schema-only clone before production rollout.
