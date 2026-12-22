# Laverdure multi-business implementation

## Product decisions
- One shared codebase and Supabase project initially.
- Each business receives its own branded experience (name, logo, primary/accent colors).
- Owners/managers administer their own business; Laverdure platform operations remain centralized.
- Monthly and yearly billing intervals are represented in the tenant model.
- Custom domains are recorded as tenant settings; DNS/SSL verification and host routing remain later rollout work.

## Compatibility-first rollout
1. Add tenant identity and membership schema.
2. Backfill existing La Verdure operational data and staff memberships.
3. Resolve the active business for staff authentication and all staff operations.
4. Resolve public business branding and menu by slug/host.
5. Scope every read/write, stock RPC, storage object, realtime subscription and report by tenant.
6. Replace legacy permissive RLS policies with tenant-scoped policies.
7. Add trusted owner onboarding, platform administration and server-verified subscription billing.
8. Only then enforce NOT NULL tenant keys and onboard another live business.

## Test evidence — 22 December 2026
- Created an isolated Supabase project, `laverdure-multibusiness-test`, in EU Central. No production rows or credentials were copied.
- Applied the multi-business foundation migration to a controlled fixture schema and verified idempotent re-application.
- Backfilled synthetic legacy rows across profiles, menu_items, orders, order_items and stock_movements; verified an active La Verdure owner membership and no cross-tenant order-item/stock relationships.
- Applied the tenant RLS prototype to the isolated fixture only. Assigned members saw only their own operational rows; unassigned users saw none; anonymous users saw no orders, order items or stock movements.
- Anonymous direct order insertion and authenticated cross-business order insertion were rejected by the RLS prototype.
- Added `get_public_business(slug)` and `place_customer_order(...)` as an additive migration. The RPC resolves only active businesses, validates item ownership/availability/quantities, derives prices from menu rows, locks tracked stock, and creates the order, order items and stock ledger in one transaction.
- Isolated RPC tests succeeded for a La Verdure order (server-calculated total RWF 2,500, two units deducted from stock and a -2 stock movement recorded). Cross-tenant menu item and insufficient-stock submissions were rejected.
- Updated the public customer-order page to resolve the business using `?business=<slug>` (defaults to `la-verdure`), filter the public menu by business_id, display the business name, and submit through the atomic RPC rather than selecting/updating existing public orders or trusting client prices.
- Added preview-only Vercel environment variables for the feature branch, pointing to the isolated test Supabase project. Production environment variables were not changed.
- Latest feature preview deployment was READY: https://laverdure-restaurant-o0sp52n2f-ganza4.vercel.app
- These tests use a controlled fixture, not a full production schema clone. Production was not migrated or modified.

## Production RLS audit — read-only findings
- Existing production policies are not tenant-scoped. Orders and order_items have permissive public SELECT/INSERT/UPDATE/DELETE policies; menu_items has public read and anonymous stock-update policies; stock_movements policies allow authenticated reads/inserts without a membership predicate.
- Existing profile authorization policies rely on role helper functions that inspect profiles rather than tenant memberships. SECURITY DEFINER grants and search_path behavior require a reviewed production security migration.
- Public menus are intended to be readable. The client now resolves a public business slug and filters menu rows by that tenant; the database RPC independently validates the business and every menu item before creating an order.

## Safety gates
- No migration or RLS policy change from this feature branch has been applied to the production Supabase project.
- `supabase/tests/multi_business_rls_prototype.sql` remains a test artifact, not a production migration.
- Do not onboard another live business until every operational table, storage path, RPC, report and realtime subscription is tenant-scoped.
- Never expose service-role credentials in the browser.
- Provision owners/memberships through trusted server-side logic; never trust signup metadata for business_id, role or subscription state.
- Custom domains require verified ownership and host-to-business resolution.
- Billing status must be verified server-side with the payment provider; never accept a client-provided paid flag.

## Remaining production work
- Tenant-aware staff authentication and business switching.
- Business_id scoping on all staff reads/writes, including orders, menu, stock, receipts, accounts, reports and team management.
- Review and harden stock RPCs for tenant membership and prevent cross-tenant item/order references.
- Tenant isolation for storage objects and realtime subscriptions.
- Replace all legacy permissive production RLS policies only after the full application regression passes.
- Trusted business owner onboarding, platform administration, billing webhooks and subscription enforcement.
- Logo/color application across all pages; custom-domain verification and host routing.
- Broader staging validation against a schema-only clone, including every staff workflow and PWA installation/offline behavior.
- Manual end-to-end browser test of the preview and real-device smoke test are still required.
