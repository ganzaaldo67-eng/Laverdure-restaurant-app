# Laverdure multi-business rollout

## Product decisions
- One shared codebase and Supabase project initially.
- Each business gets its own name, logo, primary/accent colors, slug and optional custom domain.
- Business owners/managers administer their own tenant; platform operations are centralized.
- Monthly and yearly billing intervals are supported as subscription metadata.
- Existing La Verdure is the original tenant and must remain operational.

## Implementation status

### Implemented on feature branch / isolated staging
- Business and membership foundation with La Verdure backfill.
- Public tenant lookup and atomic customer order RPC.
- Active business membership context and business switcher UI.
- Owner business creation RPC with owner membership and 14-day trial.
- Business branding update RPC and settings UI.
- Business branch/location directory with tenant RLS, owner/manager CRUD UI, and active/inactive controls.
- Team administration reloads on business switch and scopes profile reads and updates to the active business.
- Custom-domain request and DNS verification token generation; domain activation/routing is not yet enabled.
- Platform administration overview and tenant suspension controls, gated by trusted app_metadata.platform_admin.
- Subscription history, billing event idempotency and audit log tables.
- Tenant RLS for profiles, menu, orders, order items, stock movements, memberships, business records, domains and subscription data.
- Composite tenant foreign keys for order/menu/stock child records.
- Legacy staff insert compatibility triggers that attach the active business selected through the membership-checked switch RPC.
- Customer public ordering remains slug-scoped and uses a database-validated atomic order RPC.

### Still required before production onboarding
- Migrate every staff workflow and verify all reads, writes, RPCs and realtime feeds against the selected tenant.
- Tenant-aware staff invitations and owner signup flow; existing staff signup remains separate.
- Review business logo storage visibility and complete a safe asset lifecycle; current business-assets bucket is public-read for public logos.
- Subscription provider integration and signed webhook deployment. No payment provider credentials or provider choice are assumed.
- Domain DNS verification automation, Vercel domain attachment and host-to-tenant routing.
- Branch-level order, inventory, staff assignment and reporting attribution (the current branch directory is administrative only).
- Reports/exports and end-to-end proof that all report queries are tenant scoped.
- Full browser regression, Android PWA install/offline tests, load/concurrency checks and rollback rehearsal.
- Production RLS migration review against a schema-only clone and security advisor review.

## Test and release safety
- All new DDL is applied only to the isolated `laverdure-multibusiness-test` Supabase project.
- Production Supabase and production Vercel environment settings remain unchanged.
- The feature branch must not be merged and a second live business must not be onboarded until the remaining gates above pass.
- Never accept a client-provided paid flag or client-provided business_id as proof of access. Membership is validated by RLS and server-side RPCs.
- Public SECURITY DEFINER RPCs are deliberately limited to tenant lookup and customer ordering; owner operations require an authenticated UID and membership checks.
