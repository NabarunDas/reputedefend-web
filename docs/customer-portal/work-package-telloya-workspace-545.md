# Work Package — Telloya active customer workspace (#545)

Depends on the approved premium portal / offer acceptance programme (#537 through #544) on `develop`. Does not redesign commercial offer, acceptance, My Products cinema, or Telloya setup chrome.

## Goal

Ship the remaining Telloya operational workspace as one substantial package: dashboard, calls, enquiries, usage, settings, product-aware navigation, and shared billing/messages/documents/account links. Cursor owns source and local proof. ChatGPT owns hosted migration review, DEV activation, and lifecycle verification.

## Routes

| Path | Loader | Notes |
| --- | --- | --- |
| `/portal/telloya` | `loadTelloyaOverview` | Compact cinematic identity + metrics + recent enquiries |
| `/portal/telloya/calls` | `loadTelloyaCalls` | Chronological permitted calls only |
| `/portal/telloya/enquiries` | `loadTelloyaEnquiries` | Structured captured fields |
| `/portal/telloya/enquiries/[selector]` | `loadTelloyaEnquiryDetail` | Opaque `te-` selector |
| `/portal/telloya/usage` | `loadTelloyaUsage` | Period allowance / used / remaining / overage consent |
| `/portal/telloya/settings` | `loadTelloyaSettings` | Read-only plan/locations/forwarding; shared billing/support |
| `/portal/telloya/visual` | fixtures | Dev-only; hard-404 in production |

Flag: `CUSTOMER_TELLOYA_WORKSPACE_ENABLED` (exactly `true`). Default off. Hub must also be on.

## Source → field map

| Customer field | Source | Gate |
| --- | --- | --- |
| Status / next action / plan | `product_entitlements` + `service_provisions` + `commercial_subscriptions` via `customer_portal_telloya_location_status_v1` | Verified membership |
| Calls list | `admin_private.commercial_usage_events` (`customer_phone`) + latest correction | Subscription + location ownership |
| Enquiry fields | `public.telloya_voice_leads` safe columns | Usage event **or** admitted/bound admission on `(environment, provider_call_ref, subscription, business, location)` |
| Usage minutes | `commercial_offer_acceptances.included_minutes` + `commercial_usage_customer_seconds_v1` | Open reservations excluded from final used |
| Settings / forwarding | Existing provision timestamps + fixed capability copy | No provider writes |

Never exposed: `provider_call_ref`, receipts, bindings, recordings, transcripts, Stripe ids, raw UUIDs, redacted leads (`summary = 'redacted'`), active legal holds, `admin_web_qa`.

## Migration

Source only: `supabase/migrations/20261201220000_customer_portal_telloya_workspace_reads_v1.sql`

- Additive read RPCs only. `containsDataChange` false.
- Public wrappers: `search_path = ''`, `REVOKE` from `PUBLIC/anon/authenticated`, `GRANT EXECUTE` to `service_role` only.
- **Do not apply to hosted DEV or Production from this package.**

## Implemented vs deferred

### Implemented (local)

- Flag-gated workspace routes + Telloya subnav
- My Products / product switch `open_workspace` only for active/pilot + flag
- Fixtures for active / empty / pending / suspended / multi
- Route inventory, proxy visual allowlist, environment contract entry
- Unit / inventory / presenter / view tests

### Deferred / outstanding

- Hosted migration apply + RPC smoke on DEV (ChatGPT)
- Enabling `CUSTOMER_TELLOYA_WORKSPACE_ENABLED` on any hosted environment
- Authenticated DEV browser lifecycle with real customer data
- LIVE provider activation (existing LIVE gate remains closed)
- Follow-up CRM / enquiry workflow mutations
- Self-service cancel / upgrade / plan change
- Bulk export of enquiries or call history
- Audio, transcripts, or raw provider diagnostics

## Local QA

```bash
npm run test:customer -- lib/portal/telloya lib/portal/products/present.test lib/portal/products/switch.test lib/portal/route-inventory app/portal/portal-shell.test app/portal/telloya proxy.test
npm run test --workspace=@profilerelaunch/admin -- lib/release/environment.test.ts
npm run typecheck --workspace=@profilerelaunch/customer

# Visual fixtures (development only)
npm run dev:customer
# http://localhost:3002/portal/telloya/visual
# http://localhost:3002/portal/telloya/visual?surface=calls&state=active
# http://localhost:3002/portal/telloya/visual?surface=enquiries&state=active
# http://localhost:3002/portal/telloya/visual?surface=enquiry&selector=enq-1001
# http://localhost:3002/portal/telloya/visual?surface=usage&state=active
# http://localhost:3002/portal/telloya/visual?surface=settings&state=multi
# Also: state=empty|pending|suspended
```

Widths: 320 / 390 / 768 / 1024 / 1440. Prefer keyboard focus on Telloya nav and enquiry links.

## Integration readiness corrections (2 December 2026)

Applied in the same PR before merge/apply of `20261201220000`:

- Subscription ownership (`subscription.customer_id`) and fail-closed multi-subscription locations
- Trusted `p_environment` lane on all six RPCs (`VERCEL_ENV` → `telloyaProviderLane`)
- Environment-scoped usage seconds; dashboard counts remain location-scoped
- 90-day read cutoff + finalised + hold + redacted filters
- Enquiry detail uses the same active/pilot lifecycle gate as lists
- Non-active lists return `unavailable` / `service_not_active` (not ready empty)
- Bounded pagination (`total` / `limit` / `offset` / `hasMore`) with location retained in nav
- Strict allowlisted RPC parsers; safe `tel:` callback links
- Local DB security harness: `apps/admin/lib/customer-portal/telloya-workspace-reads.database.test.ts`
- Migration applied on canonical DEV as of 25 December 2026 (`appliedToDev: true`). Do not replay. See `docs/admin/telloya-canonical-dev-ledger.md`. Historical PR instruction: source-only at authoring.

