# Laverdure multi-business rollout

## Product decisions
- One shared application codebase and one Supabase project initially.
- Each business has its own name, logo, primary/accent colors, slug and optional custom domain.
- Business owners and managers administer their own tenant; platform operations remain centralized.
- Monthly and yearly subscription periods are supported. Each renewal is a separate one-time mobile-money collection; recurring wallet debits are not enabled.
- La Verdure remains the first tenant and its existing production data and workflows must be preserved.

## Implemented on the feature branch (isolated staging only)
- Business and membership foundation with La Verdure tenant backfill.
- Public tenant lookup and database-validated atomic customer order creation.
- Active business membership context and business switcher.
- Owner business creation, owner membership and trial setup.
- Business branding settings and branch/location directory.
- Team management scoped to the active business and tenant-aware invitations.
- Platform administration and tenant suspension controls gated by trusted app_metadata.platform_admin.
- Tenant RLS and composite tenant relationships for core business, menu, order, stock, membership and subscription records.
- Tenant-safe stock RPCs and storage policies.
- MTN MoMo and Airtel Money one-time subscription payment initiation, pending attempts, callback token checks, provider-side status re-query, amount/currency validation, idempotent processing and service-role-only activation.
- Platform-admin monthly/yearly RWF pricing controls. Plans are seeded disabled and must remain disabled until approved prices are configured.
- PWA manifest, service worker and PWA validation script.

## Release blockers — do not merge or onboard a second live business yet
1. **Complete staff workflow tenant audit.** Verify every read, write, RPC, storage operation, realtime subscription and report in every staff screen is scoped to the selected business. Confirm role changes update the correct membership record and cannot grant cross-tenant access.
2. **Complete branch attribution.** The branch directory exists, but orders, inventory movements, staff assignments and reports are not yet attributed to branches.
3. **Production RLS migration review.** Test the complete migration chain against a schema-only clone of production. Inventory and explicitly remove/replace legacy permissive policies. Review SECURITY DEFINER search paths, grants and all public RPC exposure.
4. **Private storage regression.** Verify existing staff photo and ID-card upload/read/update/delete paths remain private and tenant-safe. Review public-read business logo and menu image buckets and asset deletion lifecycle.
5. **Owner and invitation end-to-end tests.** Test signup, email verification, invite expiry, wrong-email rejection, acceptance, role assignment, disabled membership and business switching.
6. **Payment provider UAT.** Configure provider-issued MTN MoMo and Airtel Money sandbox credentials and callback host registration. Complete successful, failed, pending, replayed, mismatched-amount, wrong-currency and missed-callback tests. No provider credentials are committed to Git.
7. **Payment production readiness.** Obtain Rwanda merchant approval and production credentials, set Supabase Edge Function secrets, register production callback URLs and schedule the protected pending-payment reconciliation endpoint. Do not enable plans until approved RWF monthly and yearly prices are entered.
8. **Custom-domain activation.** Complete DNS verification automation, Vercel domain attachment, host-to-tenant routing and domain ownership/reassignment tests. The resolver alone does not complete domain onboarding.
9. **Full application regression.** Test La Verdure existing restaurant workflows plus two isolated test businesses in browser, desktop and mobile. Include order creation, stock deduction/restore, payments, receipts, accounts, team, reports, offline/PWA and tenant switching.
10. **Build and deployment evidence.** Run a fresh CI build and PWA check on the latest feature-branch commit. The previously observed Vercel preview was from an older commit; later preview attempts hit the deployment API daily quota.
11. **Backup and rollback rehearsal.** Take and verify a production backup, document migration order and rehearse rollback against staging before any production schema change.

## Subscription billing secrets
The subscription-payments Edge Function expects server-side secrets:
- MTN: MTN_BASE_URL, MTN_TARGET_ENVIRONMENT, MTN_COLLECTION_SUBSCRIPTION_KEY, MTN_API_USER, MTN_API_KEY, MTN_CALLBACK_TOKEN.
- Airtel: AIRTEL_BASE_URL, AIRTEL_CLIENT_ID, AIRTEL_CLIENT_SECRET, AIRTEL_COUNTRY, AIRTEL_CALLBACK_TOKEN.
- Shared: BILLING_RECONCILE_TOKEN and APP_ORIGIN.
- Supabase server credentials are injected by the platform.

Set secrets only in Supabase Edge Function Secrets. Never put credentials in source control, browser variables or client-side code. Use provider-issued UAT values for sandbox testing and approved production values only after merchant onboarding.

The reconciliation endpoint is:
POST /functions/v1/subscription-payments?action=reconcile
Authorization: Bearer BILLING_RECONCILE_TOKEN

Schedule this endpoint using a protected server-side scheduler. Callback notifications are signals only: the backend must re-query the provider and verify final success, expected amount and RWF currency before activation.

## Environment and release safety
- New DDL has only been applied to the isolated laverdure-multibusiness-test Supabase project.
- Production Supabase and production Vercel environment settings have not been changed.
- The feature branch and PR must remain unmerged until all release blockers are closed and evidence is attached.
- Never trust client-provided business_id, role, price, payment status or paid flag as authorization.
- Do not onboard another live business until tenant isolation, migration, provider UAT and rollback gates pass.

## Final sign-off evidence
Attach:
- Latest CI run and build output.
- Full browser regression results for La Verdure and two test tenants.
- Production-schema-clone migration and RLS review.
- Cross-tenant denial tests for reads, writes, RPCs, storage and realtime.
- MTN and Airtel UAT transaction/callback evidence.
- Domain verification and routing evidence.
- Verified backup and rollback rehearsal.
