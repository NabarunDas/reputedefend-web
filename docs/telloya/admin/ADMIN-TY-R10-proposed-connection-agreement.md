# Telloya connection agreement — owner-approved, source-only

Current verified state (25 December 2026): `20261220210000` is applied on canonical DEV `profilerelaunch-clean-dev` (`zxrpyhqjlkkyjphctiam`). `pendingMigrations()` is empty. See `docs/admin/telloya-canonical-dev-ledger.md`. Do not replay this file. Do not apply it to Production. The historical PR instruction below is provenance from before that apply.

Status: **APPROVED** as `TELLOYA-REVIEW-2026-12-20-C`. Historical PR instruction: source-only until applied. Do not replay `20261220210000_telloya_connection_agreement_v1.sql` on DEV or apply it to Production from this change. Do not change `TELLOYA-REVIEW-2026-11-28-B`. Do not alter already issued or accepted offers.

Historic customers continue to accept the hosted 28 November 2026 agreement, including the exact `forwarding_duty` confirmation. Connection-specific consent (`connection_duty`) is used only after this file is applied **and** a **new** issued offer is bound to `-C`.

## Baseline

Authoritative source: hosted DEV `public.commercial_agreement_versions` row `TELLOYA-REVIEW-2026-11-28-B` on profilerelaunch-dev (`rmzozuiamjcclvtgutgd`), captured 2026-12-20.

| Field | Hosted value |
| --- | --- |
| `version_ref` | `TELLOYA-REVIEW-2026-11-28-B` |
| `title` | Telloya — Paid Service Agreement |
| `status` | `APPROVED` |
| `content_hash` | `3594efd8dea748f4dd311daccd294c3040ee98d468eb6681353173a3e4b9dfd4` |
| `body_sha256` | `9e6df517277bd030ff61f557d2778654ab2cfc6ebc59b7205db0980944c4fb26` |

In-repo snapshot: `lib/commercial/telloya-hosted-approved-agreement.ts`. This is **not** the structural render fixture in `telloya-approved-agreement-fixture.ts`.

## Approved version

- `version_ref`: `TELLOYA-REVIEW-2026-12-20-C`
- One agreement covering both connection methods named on an offer:
  - customer's existing number using call forwarding
  - Telloya Managed Business Number at £9.99/month, including 1,000 mobile routing minutes
- Amended sections only: **2, 3, 4, 5 and 8**
- Unchanged: formation (1), cancellation and refunds (6), availability (7), privacy (9), confidentiality (10), liability (11), law (12)
- Wording: `lib/commercial/telloya-proposed-connection-agreement.ts`
- Migration: `supabase/migrations/20261220210000_telloya_connection_agreement_v1.sql` (`containsDataChange: true`, `appliedToDev: true`; do not replay)

Approved confirmation keys: `business_authority`, `recurring_payment`, `connection_duty`. Live `-B` keys stay `business_authority`, `recurring_payment`, `forwarding_duty`.

## What the migration does when applied later

1. Widens confirmation labels to 10–280 characters so `connection_duty` can be stored.
2. Inserts `-C` as `APPROVED` if that `version_ref` is missing.
3. Closes currently effective Telloya plans that still name `-B` and clones them onto `-C`.
4. Leaves issued subscriptions on their snapshotted `terms_ref` and `plan_version_id`.
5. Does not rewrite Complete/Recovery plans.

New Telloya offers created after a later apply bind to `-C` because live catalogue plans name that `terms_ref`. Acceptance posts `connection_duty` from that exact label. Historic `-B` offers still post `forwarding_duty` from that exact label.

## Exact old-versus-new wording

Each pair is a single replacement in the hosted body.

### 2.1

**Old**

> 2.1 Telloya is an AI receptionist configured for the named business. The standard Basic, Growth or Pro plan covers one operating location and one associated receptionist telephone number, subject to setup and number availability. A separately approved Custom quote may describe a different configuration.

**New**

> 2.1 Telloya is an AI receptionist configured for the named business. The standard Basic, Growth or Pro plan covers one operating location and one associated receptionist telephone number, subject to setup and number availability. A separately approved Custom quote may describe a different configuration. The accepted offer names the telephone connection method: either your existing number using call forwarding, or a Telloya Managed Business Number.

### 2.3

**Old**

> 2.3 A phone number reservation, a successful payment, or saved forwarding instructions do not make the receptionist live. We will communicate the setup steps and confirm readiness. You are responsible for enabling or disabling call forwarding through your own telephone provider when instructed.

**New**

> 2.3 A phone number reservation, a successful payment, or saved forwarding or routing instructions do not make the receptionist live. We will communicate the setup steps and confirm readiness. If the accepted offer keeps your existing number, you are responsible for enabling or disabling call forwarding through your own telephone provider when instructed. If the accepted offer includes Managed Business Number, we arrange a dedicated UK business number connected to the mobile you already use, and you do not configure call forwarding with your telephone provider for that connection method. When Managed Business Number is included, calls to the dedicated business number ring your existing mobile first. If you cannot answer, Telloya answers, subject to the AI receptionist minutes named on the offer. Once the mobile routing allowance is exhausted, calls route directly to the AI receptionist, subject to that same AI receptionist allowance.

### 3.1

**Old**

> 3.1 The monthly subscription price is the GBP amount displayed in your accepted offer. The standard published base prices are Basic £49 (120 minutes), Growth £79 (300 minutes) and Pro £120 (500 minutes) per monthly billing period. Custom prices and minutes exist only where agreed in a separate approved quotation.

**New**

> 3.1 The monthly subscription price is the GBP amount displayed in your accepted offer. The standard published base prices are Basic £49 (120 AI receptionist minutes), Growth £79 (300 AI receptionist minutes) and Pro £120 (500 AI receptionist minutes) per monthly billing period. Custom prices and AI receptionist minutes exist only where agreed in a separate approved quotation. AI receptionist minutes are not mobile routing minutes.

### 3.2

**Old**

> 3.2 Optional Relaunch Guard is charged at £9.99 each month for each confirmed Guard location listed in your accepted offer. A Guard-only location does not receive a Telloya receptionist or its own receptionist telephone number.

**New**

> 3.2 Optional Relaunch Guard is charged at £9.99 each month for each confirmed Guard location listed in your accepted offer. A Guard-only location does not receive a Telloya receptionist or its own receptionist telephone number. Optional Managed Business Number is charged at £9.99 each month when named on the accepted offer. It includes 1,000 mobile routing minutes in each monthly billing period. Those mobile routing minutes are a separate allowance from the AI receptionist minutes in clause 3.1. Unused mobile routing minutes expire at the end of the period and do not roll over. Additional AI receptionist minutes do not increase the mobile routing allowance.

### 3.3

**Old**

> 3.3 The accepted offer identifies your plan, location coverage, any Guard quantity and the total. Enquiry selections or expressions of interest do not constitute a purchase. Minutes left unused at the end of the period expire and do not roll over.

**New**

> 3.3 The accepted offer identifies your plan, location coverage, any Guard quantity, whether Managed Business Number is included, and the total. Enquiry selections or expressions of interest do not constitute a purchase. Unused AI receptionist minutes expire at the end of the period and do not roll over.

### 4.1

**Old**

> 4.1 Additional minutes are priced at £0.25 per minute, but we may charge for them only if you expressly opt in and accept a hard monetary spending cap for the relevant billing period. The cap is a maximum amount you authorise, not an amount automatically charged.

**New**

> 4.1 Additional AI receptionist minutes are priced at £0.25 per minute, but we may charge for them only if you expressly opt in and accept a hard monetary spending cap for the relevant billing period. The cap is a maximum amount you authorise, not an amount automatically charged. Optional extra AI receptionist minutes do not purchase additional mobile routing minutes and do not increase the mobile routing allowance.

### 5.2

**Old**

> 5.2 The subscription renews monthly until cancelled in accordance with section 6. We will not silently increase an accepted subscription amount or add Guard locations without the necessary accepted change.

**New**

> 5.2 The subscription renews monthly until cancelled in accordance with section 6. We will not silently increase an accepted subscription amount, add Guard locations, or add or remove Managed Business Number without the necessary accepted change.

### 8.1

**Old**

> 8.1 The person accepting confirms they are authorised to bind the business. You will provide accurate business information, confirm that your use and forwarding arrangements are lawful, and inform us promptly of material changes.

**New**

> 8.1 The person accepting confirms they are authorised to bind the business. You will provide accurate business information, confirm that your use and telephone connection arrangements are lawful, and inform us promptly of material changes.

### 8.2

**Old**

> 8.2 You are responsible for your own carrier subscription, outgoing call charges and decisions following a lead summary. Do not ask the receptionist to make misleading claims or collect unnecessary sensitive personal information.

**New**

> 8.2 You are responsible for your own carrier subscription, outgoing call charges and decisions following a lead summary. If the accepted offer keeps your existing number, you remain responsible for that telephone service and for switching forwarding on or off at that provider when instructed. If the accepted offer includes Managed Business Number, you remain responsible for the mobile that rings first and you do not configure call forwarding for the dedicated business number. Do not ask the receptionist to make misleading claims or collect unnecessary sensitive personal information.

## Unchanged (not re-asked)

Cancellation and refunds (section 6), privacy (section 9), liability (section 11), law and remaining terms (section 12), formation (section 1), availability (section 7), confidentiality (section 10), and the hosted confirmation keys on live `-B` offers.

This package does not apply the migration. It does not change Production, issued offers, or the live `-B` row.
