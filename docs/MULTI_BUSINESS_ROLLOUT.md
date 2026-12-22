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
- Seeded synthetic auth users and records in the isolated project; ran the backfill.
- Verified one La Verdure tenant, one active owner membership, and business_id populated on all five fixture tables.
- Verified order-item and stock-to-menu tenant references had zero mismatches.
- Re-applied the complete migration as an idempotency check; it succeeded without duplicate La Verdure tenant or owner membership rows.
- Applied the RLS prototype from `supabase/tests/multi_business_rls_prototype.sql` to the isolated fixture only.
- Under simulated authenticated JWTs, the active La Verdure member saw only La Verdure orders, order items and stock movements; an unassigned user saw zero of those operational rows.
- Active-business menus remain publicly readable by design; anonymous users saw menu rows but zero orders, order items or stock movements.
- An anonymous direct order INSERT was rejected by RLS. An authenticated La Verdure owner attempting to insert an order for the Isolation Canary business was also rejected by RLS.
- The membership helper's EXECUTE grant was restricted to authenticated users; the active-business boolean helper is exposed to anon/authenticated for public menu visibility.
- These are controlled-fixture tests, not full production schema/policy compatibility tests. The public ordering client currently uses direct anonymous order reads/updates/inserts and must be migrated to a trusted atomic RPC or Edge Function before such restrictions can be applied to production.
- Production project was not migrated or modified.

## Production RLS audit — read-only finding
- The existing production policies are not tenant-scoped. In particular, orders and order_items currently have permissive public SELECT/INSERT/UPDATE/DELETE policies with unconditional predicates; menu_items has public read and anonymous stock-update policies; stock_movements policies allow authenticated reads/inserts without a business membership predicate.
- Existing profile authorization policies rely on role helper functions that inspect profiles rather than tenant memberships. The production helper functions get_user_role() and is_admin_or_manager() are SECURITY DEFINER; their execute grants and search_path behavior must be reviewed and restricted as part of the security migration.
- These policies predate this multi-business branch. They are documented as a blocker, not modified here. Replacing them safely requires a tested public-ordering design (customers must not be able to read or change other customers' orders) and tenant-aware stock RPCs.
- The public menu prototype intentionally allows menu reads for all active businesses. The app must resolve the business from its URL/host and filter menu queries to that business; a public menu is not private staff data.

## Safety gates
- The migration in supabase/migrations is additive and is not applied to production by this branch.
- `supabase/tests/multi_business_rls_prototype.sql` is a test artifact only, not a production migration.
- Do not onboard another business until every operational table, storage object path, RPC, report and realtime subscription is tenant-scoped.
- Do not expose service-role keys in the browser.
- Provision owners/memberships through trusted server-side logic; never trust signup metadata for business_id, role or subscription state.
- Custom domains require verified domain ownership and host-to-business resolution before they are enabled.
- Billing status must be verified server-side with the payment provider; never accept a client-provided "paid" flag.

## Known remaining work
- Existing frontend pages still assume one restaurant and do not yet select a business context.
- Existing customer ordering performs direct anonymous order reads/updates/inserts; implement an atomic trusted order-placement endpoint that validates business, menu item ownership, prices and quantities before production RLS is tightened.
- Existing operational tables have nullable business_id during the transition. This is intentional for compatibility, not the final security posture.
- Existing RLS policies on operational tables must be replaced in a carefully staged production migration, preserving customer ordering through the trusted endpoint.
- The app still needs tenant-aware auth, public ordering/business resolution, business_id on all inserts/updates, tenant-safe stock RPCs, and storage/realtime/report isolation.
- The current test schema is a controlled fixture; perform a broader staging run against a schema-only clone before production rollout.
