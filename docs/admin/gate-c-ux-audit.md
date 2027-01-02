# Gate C — UX, UI and functionality audit

**Date:** 29 December 2026  
**Branch:** `cursor/gate-c-caseflow-managed-review-8c12`  
**Base:** `develop`  
**Status:** `ACTION_REQUIRED`

This is the Gate C findings register for ProfileRelaunch Admin, the Customer
Portal, and Telloya marketing. It is not a Production sign-off. It does not
authorise hosted SQL, a replay, a Production apply, Stripe Live, public
enquiry enablement, legal publication, or live answering.

Issue #672 Gate A is merged to `develop` on PR #674 and remains
`ACTION_REQUIRED`. Gate B is merged on PR #675 and remains
`ACTION_REQUIRED`. Gate C source remediations continue after #676. This batch
does not mark those gates passed.

The machine-readable row is `ux.journey-audit` in
`apps/admin/lib/release/readiness.ts`. Code inspection alone is not Gate C
sign-off.

## Method

- Source inventory of Admin, Customer and Telloya routes, navigation models,
  visual fixtures, feature flags and empty/error/disabled copy.
- Accessibility tree tests already in the repository (Admin
  `apps/admin/lib/accessibility.test.ts`, Customer
  `apps/customer/lib/portal/accessibility.test.ts`, Telloya header/enquire/demo
  keyboard tests). No signed-in browser or assistive-technology pass.
- Journey walkthrough against CaseFlow, portal hub flags, Telloya setup and
  marketing launch gates.
- Safe remediations in this PR are copy, navigation labels, CTA destinations
  and fail-closed UI gating. No production infrastructure, migrations or
  provider activation.

## Verdict

The products are internally consistent and fail closed where live capabilities
are off. Highest remaining launch blockers are **owner gates**, not missing
screens: public enquiry off, legal publication markers, Stripe live, and
signed-in browser acceptance.

This PR remediates the misleading operator/customer UX that would have shipped
as if those gates were already open.

## Remediated in this PR

| ID | Severity | Change |
| --- | --- | --- |
| G-C-A1 | high | Guard overview KPIs no longer show the word “Open” as if it were a count. Queue hints say due counts are listed on the queue pages. |
| G-C-A2 | high | Money issue actions hide when `paymentsEnabled()` is false; a blocked notice explains why. Success-fee approval stays a recorded decision. |
| G-C-A3 | high | UX-5 marked superseded; live Admin IA is `admin-nav-model.ts`. |
| G-C-A5 | medium | Guard checks, Privacy, Complaints and Incidents back-links match Administration. Sidebar “Help” is labelled Administration. |
| G-C-A8 | medium | Telloya “Active for DEV testing” KPI is production-lane aware. |
| G-C-A12 | low | Header search placeholder names cases, clients and businesses. |
| G-C-A4 (partial) | medium | `/operations/telloya` back-link is “Back to Telloya”. Dual URL remains a residual. |
| G-C-C1 | high | Offer/settings “Request changes” and Telloya support CTAs email `contact@profilerelaunch.com` instead of a read-only inbox. Settings labels the inbox “View messages”. Messages stays an inbox. |
| G-C-C2 | medium | Portal/invite unavailable copy no longer reuses Action-lane “Secure action”. |
| G-C-C3 | medium | Setup questionnaire Field hints/examples are associated with controls via `aria-describedby`. |
| G-C-C4 / G-C-C6 | medium | Documents/Permissions unavailable and Action dashboard links use `/portal` (hub-aware home). |
| G-C-C5 | low | Login success copy says “customer portal”. |
| G-C-T3 | high | Compact header CTA visible text is “Request demo”, matching its accessible name and enquire destination. |
| G-C-T6 | medium | Enquire aside describes email contact when online submission is off. |
| G-C-T8 | medium | Enquiry retry fingerprint includes Managed Business Number fields. |
| G-C-A9 | high | Progress case stays collapsed unless CaseFlow’s primary action is a `PROGRESSION` performed in `#case-progress`. The section quotes the CaseFlow label, description and blockers. `TransitionForm` remains; `case_stage_ready_v1` still refuses unmet moves. |
| G-C-T4 | high | Control renamed to “Transcript status”. Status remains `pending-verified-source`; no verified film transcript is in the repository. |

## 1 January 2027 — hosted DEV G-C-02 continuation (PARTIAL)

Independent hosted evidence, not entire Gate C and not a Production sign-off.

- Historical enquiry review regression **PASS** on the authorised ABC Plumbing DEV fixture (service suspended). Dashboard started with two Not reviewed historical enquiries. Older 24 Dec 02:19 enquiry: one Mark reviewed save with note `DEV QA only — no callback made. Historical review retest.`; unique review history row reviewed 2027-01-01 00:46:28 UTC; original denial receipt 2026-12-31 18:19:32 intact. `raw_status=suspended`, `service_status=suspended`, `historical_access=ready`. Dashboard Awaiting follow-up 2 can be correct if Reviewed is not Resolved.
- Setup Centre history and submitted questionnaire were accessible as read-only history. Source follow-up in this batch: same-page enquiry reviewStatus projection; Setup Centre page loads questionnaire summaries for financially verified suspended subscriptions so submitted history can reach the CTA; unavailable/draft/none stay support-routed without fresh setup; telephone help uses verified email plus View messages; one Help me set up control is accessible at each questionnaire viewport.
- `#706` metadata-only reconciliation: canonical `20261231230000` applied once to DEV (`appliedToDev: true`, `pendingMigrations()=[]`, hosted 203 = 202 canonical + DEV-only `20261223232003`). All seven new catalogue templates were approved in DEV; 13 earlier rows unchanged. Production candidate remains withheld.

G-C-02, G-C-03 and G-C-04 stay `ACTION_REQUIRED`. `ux.journey-audit` stays `ACTION_REQUIRED`. This does not pass Gate C.

## 1 January 2027 — pending UX copy consolidation (PARTIAL)

Source remediations after #707. Independent hosted walk still required. This does not pass Gate C and does not authorise a Production candidate.

- Setup Centre intro cards use typed questionnaire/preference/review states (`introKind`) instead of matching action-label strings. Confirmed/preparing copy: “We're preparing your receptionist using your confirmed details. It won't answer live calls until activation.” CTA remains “View confirmed preferences”. Draft/not-started keeps inviting copy. Pending `unavailable` questionnaire reads get retry/support copy, not a draft start. Suspended submitted history stays read-only. Assistance on confirmed/review/preparing/history/unavailable is verified support email, not restart consultation.
- When only configuration is recorded, group and child labels are “Receptionist configuration recorded”. Preview/approval/test stay separate. Do not infer current acceptance from historic rows.
- Commercial billing ACTIVE cancellation and PAST_DUE/PAUSED support email `contact@profilerelaunch.com`. ACTIVE CTA is “Email us to request cancellation”; email is a request only and clicking does not confirm cancellation. PAST_DUE wording is payment support, not a cancellation request. Receptionist live-answering language is Telloya-only. Complete stays product-neutral billing copy. Already-requested cancellation keeps read-only Messages. Missing contact fails closed (no CTA and no email prompt). The lifecycle runbook does not claim that email appears in the Admin inbox.
- Additional AI minutes: `overageOptIn` false is unauthorised for this subscription whether or not a rate is present. A missing rate does not prove plan exclusion. Routing minutes stay separate. Pending usage stays “Not recorded yet”.
- Enquiry review late callbacks are ignored when the selector or authoritative projection key changed. #707 immediate projection is preserved.

Prior ABC Plumbing suspended hosted evidence (comment 8270685649 / historical enquiry review PASS above) remains valid read-only. G-C-02 stays `ACTION_REQUIRED` / PARTIAL: suspended and pending read paths are source-verified; draft/save/restore/expiry, live active/overage, and remaining hosted UX walks stay open.

### Isolated reviewer cases (do not seed SQL)

Reuse existing DEV fixtures. Do not alter the reserved recovery fixture, payment, telephony, provider, legal acceptance, or activation. Local visual pages are `NODE_ENV=development` only and are not hosted evidence.

| Case | Fixture | Expect |
| --- | --- | --- |
| Pending confirmed preferences | Willowbrook Plumbing `VC-26-F6HQ9S` | Setup in progress; confirmed copy + View confirmed preferences; support mailto; “Receptionist configuration recorded”; no inviting draft copy; billing ACTIVE is not live answering |
| Suspended history | ABC Plumbing (authorised DEV) | Submitted answers read-only; Contact Telloya support mailto; no Help me set up; no fresh questionnaire |
| Billing postures | Same accounts + unit coverage | ACTIVE “Email us to request cancellation” mailto + request-only boundary; PAST_DUE payment support (not cancellation); PAUSED email support; already-requested View messages; confirmed/ended no CTA; missing contact no CTA |
| Usage additional minutes | Pending/unauthorised vs missing rate | Unauthorised opt-in wording even when the rate is missing; do not infer “not accepted on this plan”; AI vs routing distinct; pending “Not recorded yet” |
| Pending unavailable questionnaire | Willowbrook / unstarted paid setup | Retry + support; no Start personalising / Help me set up; does not infer questionnaire absence |
| Enquiry projection | ABC historical enquiry | Late save after selector/projection change does not overwrite the visible enquiry |
| Draft invite | Unstarted paid setup | “Personalise your AI receptionist” / save progress remains |
| Approval requested | Local visual `?state=approval` only | Meet your new receptionist; not hosted evidence |

AT, device, offline and slow-network remain separately evidenced. Production candidate withheld.

## 1 January 2027 — account menu keyboard + submitted questionnaire copy (PARTIAL)

Independent hosted desktop keyboard walk on merged #708 (`develop` `0dbedefe77fdcc5521165abe500bd70eda0496ed`), existing Willowbrook `VC-26-F6HQ9S` session, read-only. Comment `8279553525`. This does not pass Gate C and does not authorise a Production candidate.

### Hosted evidence (unchanged from the independent walk)

- Real 1363×936 CSS viewport (DPR 1, document scrollWidth 1348): Setup Centre heading hierarchy H1 then H2s; progressbar labelled Setup progress 0/3/6; no horizontal overflow.
- Keyboard Tab lands on visible Skip to content (solid 3px focus outline); Enter moves actual focus to `MAIN#main-content` (`tabIndex` -1); next Tab lands on Setup Centre with visible 3px outline.
- Header Tab order: skip, home, product switch, account. Product switcher Enter opens; initially announces Checking your services, then genuine entitled/pending/available choices; moves focus to a menuitem; Up arrow selects preceding menuitem; Escape closes and restores focus to trigger; Tab goes to Account. **PASS** for skip-to-content and product switch.
- **Account menu defect (hosted):** Enter expands but focus stays on trigger; Down does not focus a menuitem; Tab reaches Account; Escape closes and `document.activeElement` becomes `BODY`. Source follow-up in this batch; not re-walked hosted.
- Existing signed-in transition previously showed Checking your session then content.
- Submitted questionnaire in the same session: 6 disabled section buttons, 0 visible editable inputs, 1 Request an amendment and 1 Help me set up; document fits. No change, amendment or assistance pressed. No new provider/payment/email/DB write.
- Browser Ctrl+= did not alter viewport or DPR. Device/200% zoom, true network throttle and real screen reader remain **unverified, not failed**.
- Existing paid controlled fixtures all submitted and none active. Reserved Recovery fixture untouched. Local visual routes remain production-404.
- Existing questionnaire form unit tests already simulate 401 + reauth preserving edits and idempotent retry, late saves, 400/500 validation/recovery, 409 conflict; those are source tests, not hosted draft proof.
- Prior #708 hosted PASS and #707 historical verification remain valid. G-C-02 and G-C-03 stay `ACTION_REQUIRED` / PARTIAL.

### Source remediations in this batch

- Shared portal account menu matches product-switch keyboard: named Account menu; Enter/Space/ArrowDown open and focus the first enabled item; ArrowUp opens on the last; arrows/Home/End cycle Account, Help and Sign out; Escape closes and restores the trigger; Tab/Shift+Tab close without trapping or stealing destination focus; outside click and path change close without focusing the trigger. Sign out is a menuitem; the existing POST handler is unchanged. Tests do not POST sign-out.
- Submitted locked questionnaire uses “Your submitted setup details” / “Review the answers you submitted. Request an amendment if something needs to change.” Privacy aside is H2. `saveBeforeAssistance` does not persist when locked. Consultation `completed` uses verified support mailto (as #708 Setup Centre). Pre-consultation submitted keeps Help me set up with honest submitted copy. Draft/amendment keeps inviting copy. Amendment path unchanged.
- Local DEV fixtures: `/portal/onboarding/setup/questionnaire/visual?status=submitted` and `?status=submitted&consultation=completed` (`NODE_ENV=development` only). Not hosted evidence.

### Local QA (this PR, not hosted)

Follow-up to comment `8280791176` on PR #709, on top of `299292c0426d1e1009be7f5f8e32a8f5663ab086`. Isolated local Next `NODE_ENV=development` on `localhost:3040` (no hosted writes, no real payment/call/email). Chrome headless via puppeteer-core against `google-chrome`. Access via `localhost` not `127.0.0.1` (Next 16 blocks `127.0.0.1` as a cross-origin HMR host). Exact evidence head is the commit that lands this paragraph (PR #709).

The earlier 51/51 Chrome pass is **synthetic local layout/read-only** against `NODE_ENV=development` visual routes. It is not hosted draft save/restore/expiry, not live ACTIVE answering, and not a saved overage transaction. Do not treat it as 100% of G-C-02.

Commands:

```
npm run test --workspace=@profilerelaunch/customer -- components/portal-account-menu.test.tsx app/portal/onboarding/setup/[reference]/questionnaire/questionnaire-form.test.tsx
# 2 files, 32 tests PASS (jsdom Tab/Shift+Tab land on Setup Centre then Skip, not BODY; submitted already-open help opens with no questionnaire save; missing mailto does not prompt email)
npm run typecheck --workspace=@profilerelaunch/customer
# PASS
npm run test --workspace=@profilerelaunch/admin -- lib/release/gate-register.test.ts
# 1 file, 3 tests PASS
```

Quoted existing unit paths (not duplicated here; source tests, not hosted draft proof): 401 + same-page reauth retaining edits and idempotent retry (`questionnaire-form.test.tsx` “keeps answers available after session expiry…”); 400 validation retry (`does not indefinitely retry a definitive validation failure…`); 409 conflict pause (`pauses saving on a version conflict…`); usage no-extra vs cap and missing-metrics copy (`usage-allowance.test.ts` `additionalAiMinutesCopy`). PGlite questionnaire persist remains `questionnaire.database.test.ts`.

Local visual pages (synthetic, not customer records; production-404). Usage routes below prove layout/copy only — they are **not** evidence of a saved ACTIVE or overage billing transaction:

| Route | Result | Class |
| --- | --- | --- |
| `/portal/onboarding/setup/questionnaire/visual` | PASS inviting H1 “Personalise your receptionist”, draft help copy | synthetic draft presentation |
| `/portal/onboarding/setup/questionnaire/visual?status=submitted` | PASS locked H1 “Your submitted setup details”; tab title “Your setup details”; lead as specified; 1 Help me set up; 1 Request an amendment; no persist POST on view/open; privacy H2 before later H2s | synthetic submitted read-only |
| `/portal/onboarding/setup/questionnaire/visual?status=submitted&assistance=open` | PASS collapsed “update your contact preferences or ask about the answers you submitted”; expanded “Update your contact preferences if anything has changed…”; Update preferences; no questionnaire POST on open | synthetic already-open help |
| `/portal/onboarding/setup/questionnaire/visual?status=submitted&consultation=completed` | PASS Contact Telloya support mailto; 0 Help me set up; no persist POST | synthetic consulted support |
| `/portal/telloya/visual?surface=usage` | PASS no overflow, no mutating requests | synthetic usage layout — not a saved allowance row |
| `/portal/telloya/visual?surface=usage&meter=exhausted` | PASS unauthorised extra-minutes copy; no mutating requests | synthetic copy — not an overage charge |
| `/portal/telloya/visual?surface=usage&state=pending` | PASS pending/not-recorded metrics; no mutating requests | synthetic pending copy — not live metering |

Keyboard (submitted visual, 1440×1100, DPR 1, follow-up after comment `8280791176`): Tab reaches Account menu; Enter opens named Account menu and focuses Account; ArrowDown Help then Sign out; Home/End; Escape restores trigger. **Forward Tab from the focused Account menuitem** closes the menu and moves actual focus to visible **Setup Centre** (`A`, href `/portal/onboarding/setup/visual`) — not BODY, not the Account trigger. **Shift+Tab** closes the menu and moves actual focus to visible **Switch product** (`BUTTON`) — not BODY, not the Account trigger. ArrowUp opens last item (Sign out); outside pointerdown closes; mutating request log `[]` (no sign-out POST). **PASS** for this local synthetic header.

Privacy aside computed style (same submitted visual): `.setup-q-privacy h2` “Your business. Your information.”; no `h3` in the aside; `font-family: Georgia, "Times New Roman", serif`; `font-size: 16.8px` (1.05rem); `font-weight: 700`; `margin: 0px`; `line-height: 21px`; `color: rgb(11, 61, 52)`. **PASS**.

Viewports 320/390/768/1024/1440 CSS: no horizontal overflow (`scrollWidth === clientWidth`), locked copy intact. **PASS** (synthetic layout). Actual `html { font-size: 200% }` (not screenshot scaling): H1 remains, no overflow. **PASS** (CSS text scaling, not a hosted device zoom pass). `prefers-reduced-motion: reduce` loads. **PASS**.

Network: Chrome CDP `Network.emulateNetworkConditions` offline then cellular2g **was invoked** on the draft visual. That only proves the CDP call ran. It does **not** prove an offline notice was announced or cleared, and it does **not** prove a slow pending state displayed then recovered. Persist/401/409 remain unit-covered (`questionnaire-form.test.tsx`), not a hosted draft save. Visual fixture save is not proof of hosted restore. Hosted/device network scenarios stay `ACTION_REQUIRED`.

VoiceOver/NVDA **not executed**. Device/true browser zoom beyond CSS viewports **not** a hosted pass. Hosted draft/active/overage walks still missing a safe fixture on this PR; smallest blocker is a designated hosted paid draft (save/restore/expiry) plus an ACTIVE/overage usage record — propose separately, do not invent fixtures here.

G-C-02 stays `ACTION_REQUIRED` / PARTIAL. G-C-03 stays `ACTION_REQUIRED` / PARTIAL (AT unrun; signed-in device pass outstanding). Production withheld.

## 1 January 2027 — questionnaire save-state, session recovery, login, receipts and unsaved amendments (PARTIAL)

Source remediations after independent #672 comments `8281886211` and `8281974251`. This does **not** pass Gate C, does not authorise a Production candidate, and does not add an agent, migration, telephony or production change.

### Independently verified hosted financial/draft proof (not entire G-C-02)

Hawthorn Electrical, enquiry `TY-27-M94RBB`, offer `VC-27-J6X4VW`:

- Stripe sandbox `acct_1UGQgBBq7gpSHBmB` only, `livemode=false`. Invoice paid GBP 4900. No live charge.
- Canonical DEV billing ACTIVE (financial only). Agreement `TELLOYA-REVIEW-2026-12-20-C` at 13:11:28 UTC, 120 included minutes, no Guard / Managed Business Number / overage.
- Questionnaire DRAFT v3 saved 13:14:02 UTC. Zero live activation.
- This is sandbox payment plus saved-draft proof. It is **not** a hosted 401/conflict/active-state walk, not AT/device evidence, and not entire G-C-02.

### Source remediations in this batch

- Questionnaire save-status copy shows only the current state. Leftover “Saved.” is not concatenated onto a later dirty or saving state. Failed / stale / reauth instructions stay on `aria-live`. Historical 1 January note: persist 401 opened same-page reauth (`window.open("/login","telloya-setup-reauth")`) and kept answers in memory. Superseded 2 January 2027 by the last-saved-only fail-closed fallback below. No `localStorage` / `sessionStorage` drafts.
- Global idle/security teardown still replaces the document to `/login?ended=security`. Historical 1 January login copy said unsaved open-page answers are not kept. 2 January 2027 copy on that path: previously saved answers remain; unsaved answers need entering again. Explicit sign-out and fail-closed authorisation are unchanged.
- Ordinary login adds a first-time invitation/offer hint without saying whether an account exists. Invited login says the page opens a secure sign-in and does not take payment. Shared Auth OTP copy stays ProfileRelaunch. Offer email composer / SQL fingerprint is unchanged.
- Portal offer headings use “offer” instead of “proposal”. Legally approved terms are unchanged.
- Telloya receipts (HTML and PDF) use “Telloya is operated by ProfileRelaunch Ltd” instead of “Trading as ProfileRelaunch”. Seller legal name, recorded sums, Recovery receipts, past receipts and tax treatment are unchanged.
- Unsent offer amendment text and extra-minute / consent choices warn on refresh/`beforeunload` and are not stored in the browser. Consent and spending-cap authorisation are never reapplied automatically.

G-C-02 stays `ACTION_REQUIRED` / PARTIAL. Remaining signed-in walks still outstanding: genuine controlled 401/conflict/active-state, AT, device and slow-network. Production withheld.

## 1 January 2027 — receipt contrast, 0800 copy, silent redirect, setup eyebrow (PARTIAL)

Source remediations after independent #672 comments `8283384455` and `8283511766`, on `develop` `cb5f5460`. This does **not** pass Gate C, does not authorise a Production candidate, and does not add an agent, migration, telephony, payment, enquiry or production change. Exact evidence head is the commit that lands this paragraph.

Independent hosted Hawthorn draft restore/conflict on `VC-27-J6X4VW` (comment `8283511766`) remains valid hosted save/restore/conflict evidence. It is **not** a hosted 401, network, device or AT pass.

### Source remediations in this batch

- Telloya HTML receipts use `/brand/telloya-connected-t-lockup-dark.webp`. Generated PDFs embed `telloya-connected-t-lockup-dark.png` (same approved lockup, PNG for the PDF encoder). Operator line, seller legal name, tax notes, recorded sums and Recovery branding are unchanged. No reissue, invoice, payment or migrate. Representative A4 PDF is one page. The PDF catalog has no `/StructTreeRoot` or `/MarkInfo`; record as an accessibility residual (no new tagging dependency).
- Public 0800 copy is request-only: “Interested in an 0800 Freephone number? Ask us to check availability and prepare a separate quote. Freephone numbers are not included in the £9.99 Managed Business Number add-on. Availability, call charges and routing are confirmed separately.” No promised availability, no £9.99 inclusion, no automatic provisioning. Approved legal notices unchanged.
- Receptionist and telephone-connection destinations that are missing or unauthorised show the same dismissible notice: “This page isn’t available for your account. You can return to your setup or contact support.” Return-to-setup is `/portal/onboarding/setup` with no query. Unauthenticated still redirects to `/login`. Own ready records still render. No other-account disclosure and no record references in query params.
- Admin setup stage eyebrow is `Earlier step` only when the selected stage is before the current action, `Upcoming step` when after, `Current step` when equal. Current-action and prerequisites are unchanged.

### Evidence class (local injected vs genuine hosted)

| Check | Class | Result |
| --- | --- | --- |
| Hawthorn draft restore + 409-style conflict (comment `8283511766`) | genuine hosted | PASS for save/restore/conflict only |
| Questionnaire persist 401, same-page reauth, retry, answers kept in memory, no localStorage/sessionStorage | local injected (`questionnaire-form.test.tsx`) | PASS |
| Delayed persist shows Saving… then Saved, not a frozen spinner | local injected (`questionnaire-form.test.tsx`) | PASS |
| Offline banner announces then clears on reconnect; mounted in customer portal chrome | local injected (`lib/connectivity-notice.test.tsx`) | PASS |
| Hosted true 401 / live network throttle / device / NVDA / VoiceOver | not run | outstanding; do not claim PASS |
| Telloya HTML + PDF receipt contrast, operator line, untagged PDF | local generated A4 + HTML visual | HTML/PDF contrast PASS; PDF untagged residual |
| Layouts 320/390/768/1024/1440, CSS `html { font-size: 200% }`, `prefers-reduced-motion: reduce` | synthetic local visual routes | recorded below; not a hosted device pass |

### Local QA (this PR, not hosted)

Isolated local Next `NODE_ENV=development`: Customer `localhost:3040`, Admin `localhost:3001`, Telloya `localhost:3003`. Chrome headless via puppeteer-core against `google-chrome`. Access via `localhost` not `127.0.0.1`. No hosted writes, no real payment/call/email. Exact evidence head is the commit that lands this paragraph.

| Route | Result | Class |
| --- | --- | --- |
| `/portal/payments/commercial-receipt/visual` 320/390/768/1024/1440 | overflow 0; dark lockup `telloya-connected-t-lockup-dark.webp`; operator line and £49.00 intact; print media still dark | synthetic receipt layout |
| Generated A4 PDF (150 dpi raster) | 1 page; operator line; £49.00; VAT not charged; 819 dark pixels in the lockup region; catalog has no `/StructTreeRoot` or `/MarkInfo` | local generated PDF; untagged residual |
| `/portal/onboarding/setup/questionnaire/visual` 320/390/768/1024/1440 | overflow 0; inviting H1 | synthetic draft presentation |
| same + `html { font-size: 200% }` | H1 remains; overflow 0 | CSS text scaling, not hosted device zoom |
| same + `prefers-reduced-motion: reduce` | `matchMedia` true | synthetic |
| same + Chrome `setOfflineMode` | status “You’re offline. Check your connection and try again.” then clears on reconnect | local injected; not hosted network |
| `/portal/onboarding/setup/receptionist/visual?state=unavailable` 320/390/768/1024/1440 | overflow 0; dismissible unavailable copy; Return to your setup; no query params | synthetic unavailable |
| `/workspace/preview/telloya/setup?stage=preferences` 320/390/768/1024/1440 | overflow 0; CSS-uppercase `UPCOMING STEP` while Payment verification is current and Customer business preferences is selected; Current action Begin setup | synthetic admin journey |
| `/pricing` 320/390/768/1024/1440 | overflow 0; 0800 request-only copy present | synthetic marketing; enquiry form shows the same copy after Managed is selected |

VoiceOver/NVDA **not executed**. Device/true browser zoom beyond CSS viewports **not** a hosted pass. Hosted true 401 and live network throttle **not** run.

G-C-02 stays `ACTION_REQUIRED` / PARTIAL. G-C-03 stays `ACTION_REQUIRED` / PARTIAL (AT unrun; signed-in device pass outstanding). Gate counts stay 12 PASS / 12 ACTION_REQUIRED / 4 BLOCKED. Production withheld.

## 2 January 2027 — questionnaire last-saved fallback (source-only)

Owner hosted walk on Hawthorn Electrical `VC-27-J6X4VW` after #723 (`64ef6dac`) confirmed a genuine dirty autosave 401, then `PortalIdleGuard` hard-navigated to `/login?ended=security` on activity/visibility while a same-page reauth popup was open. An in-memory resume of unsaved answers was attempted and then withdrawn: overlapping queue, session-check, and identity state was too much interacting machinery for this narrow expiry UX.

Deliberate fallback (explicitly permitted in #672): a genuine questionnaire auth rejection fail-closes immediately to `/login?ended=security`. Private content is concealed with the existing idle-guard security mechanism before teardown. There is no popup Retry, no in-memory held draft, no identity-binding authority route, and no promise that unsaved answers survive. Ordinary autosave, server draft restore after a successful save, accurate saved/unsaved/failed indicators, and stale 409 protection remain. After sign-in the customer continues from the last saved draft; anything not saved needs to be entered again. This is not a hosted PASS.

Supported: last saved server draft; fail-closed security login; no persistent client storage of answers.

Not supported: resuming unsaved in-document answers across expiry; same-page reauth; queued writes after 401.

G-C-02 stays `ACTION_REQUIRED`. G-C-03 stays `ACTION_REQUIRED`. Gate counts stay 12 PASS / 12 ACTION_REQUIRED / 4 BLOCKED. Production withheld.

## Isolated DEV Managed Review simulation

A designated-fixture remaining-journey catalogue (`apps/admin/lib/dev-qa/managed-review-simulation.ts`) covers manager-access prerequisite, case preparation, simulated submission, successful `REMOVED` and unsuccessful `NOT_REMOVED` outcomes, success-fee eligibility, Stripe sandbox `invoice.paid` (`livemode: false`), customer receipt and case closure. It writes INTERNAL rehearsal notes only. It does not submit to Google, write a `VERIFIED` `location_manager_access` row, or collect a live charge. Meadow stays preserved. Command-level Managed Review success already lives in `managed-acceptance-walk.database.test.ts` on PGlite.

## Remaining findings

### Critical — intentional launch gates (not defects to open from this PR)

#### G-C-T1 — Public enquiry submission is fail-closed
- **area:** functional-gap
- **evidence:** `apps/telloya/lib/enquiry-contract.ts`; API returns 503 when `TELLOYA_ENQUIRY_ENABLED` is not exactly `true`.
- **impact:** Visitors cannot submit online; the page tells them to email.
- **remediation:** Owner enablement after DEV delivery tests. Keep fail-closed until then.
- **intentional:** Yes.

#### G-C-T2 — Legal publication markers still block indexing
- **area:** functional-gap
- **evidence:** `apps/telloya/lib/legal-publication-gate.mjs`; `isSitePublic` requires production + `TELLOYA_LAUNCHED` + legal-ready text.
- **impact:** Site stays `noindex` until owner/legal resolve deletion and processor/transfer statements.
- **remediation:** Legal sign-off, then a production rebuild with the launch flag. Do not flip from this PR.
- **intentional:** Yes.

### High — still outstanding after this PR

Owner launch gates in the Critical section remain the high blockers. G-C-A9 and G-C-T4 are remediations above. A verified word-for-word film transcript is still not in the repository; the honest “Transcript status” control is the residual.

The expanded isolated Managed Review remaining-journey fixture is `RV-26-MRVWQ2` (`docs/admin/dev-qa-managed-review-fixture-02.md`). QATEST, Harbour QA Two and Meadow history stay preserved. Google simulation stays QATEST-only. This does not pass Gate C.

### Medium

| ID | Title | Notes |
| --- | --- | --- |
| G-C-A4 residual | Duplicate Telloya call-ops URLs | `/telloya/calls` and `/operations/telloya` still both render. Prefer a later redirect. |
| G-C-A6 | Inbox draft reply without closed-case awareness | Documented UX-9 limitation. Case communications already hide reply when closed. |
| G-C-A7 | Contact-recovery task always offered | Documented UX-9 limitation. |
| G-C-A10 | Finance sidebar has no distinct Money link | Money still owns mutations at `/money`; Finance overview links through. |
| G-C-A11 | “Continue to Step 7” jargon | Journey-internal; CaseFlow labels remain the next-action authority. |
| G-C-A13 | No route-level `loading.tsx` | Source `apps/admin/app/loading.tsx` added in the Premium UI + Core UI States batch (issue #672). Hosted/device confirmation and Gate C sign-off remain outstanding; this is not PASS. |
| G-C-C9 | Multi-flag Telloya journey | Calm closed UI when flags mismatch; ops must enable a coherent set. |
| G-C-T5 | Older marketing docs contradict live copy | Historical M-01/M-04A still say “Never Misses a Call”; live headline does not. Treat `launch-claims` tests as source of truth. |
| G-C-T7 | Call Forwarding Help is footer-only | Substantial help centre; discoverability is a polish item. |
| G-C-T9 | Homepage hero density | Audience + compatibility compete with CTAs. |
| G-C-T10 | No recorded AT pass | Automated a11y exists; VoiceOver/NVDA unrun. |
| G-C-T18 | Turnstile must pair with enquiry enablement | Server verifies even if the widget is omitted. Launch checklist item. |

### Residual / accepted for launch posture

| ID | Title | Why accepted |
| --- | --- | --- |
| G-C-A14 | Mail, Guard automation, Stripe live, Google API, privacy deletion fail closed | `READY_DISABLED`. Operator-facing disabled copy is honest. |
| G-C-A15 / G-C-C11 / G-C-T15 / G-C-T20 | Mobile layout | CSS + tests exist; signed-in device pass is outstanding. |
| G-C-A16 | Static a11y suite | Catches regressions; not runtime AT coverage. |
| G-C-C7 | Messages and Account are read-only | Launch safety. CTAs that implied compose were the defect (G-C-C1). |
| G-C-C8 | Telloya receptionist settings do not persist edits | Copy says “not edited here”. |
| G-C-C10 | Multi-brand chrome | Intentional hub/product context. |
| G-C-T11 | Instagram pending | Footer renders verified profiles only. |
| G-C-T12 | Paid Telloya service agreement unpublished | Marketing notices disclose this. |
| G-C-T13 | Usage exhaustion / markets owner-confirmed | Copy stays hedged. |
| G-C-T17 | Cookie banner only when GA is configured | `/cookies` always present. |
| G-C-T4 residual | Verified film transcript still absent | Control is “Transcript status”; `pending-verified-source` is honest until the owner supplies a verified source. |

## What PASSES

**Admin.** Login/OTP, CaseFlow as next-action authority on the cockpit, evidence/commercial/communications workspaces, Guard manual vs automation-off copy, jobs/privacy fail-closed, visual/preview routes `notFound()` in production, skip link and nav `aria-current`, danger actions labelled specifically.

**Customer.** Visual fixtures production-404, login/OTP and invite login, action links, hub-on My Products vs hub-off Recovery, payments honesty (invoice vs payment, checkout does not mark paid), offer stale/withdrawn banners, Setup Centre “does not activate / book / verify forwarding”, Telloya workspace overview/calls/enquiries/usage, idle session concealment.

**Telloya marketing.** Hedged commercial copy, `/demo` as illustration not a live call, legal pages present, MBN fail-closed, call-forwarding help centre, robots/sitemap closed until launch, compact/mobile nav with focus trap, verified social profiles only.

## Independent review still required

1. Signed-in Admin walk: OTP, Business overview, enquiry, case cockpit, Money with payments off, Guard overview KPIs, Telloya overview on a production-lane Preview if available.
2. Signed-in Customer walk: login, Recovery, Telloya setup/offer, Messages inbox, Account email CTA.
3. Telloya marketing: compact “Request demo”, enquire prelaunch aside, `/demo` Transcript status control.
4. Device pass at ≤480px and ≤900px for Admin shell, Customer setup questionnaire, Telloya pricing table.
5. Do not enable enquiry, legal publication, Stripe live or live answering from this review.

## Out of scope

- Production infrastructure, migrations, credential rotation.
- Opening `TELLOYA_ENQUIRY_ENABLED`, `TELLOYA_LAUNCHED`, `STRIPE_LIVE_ACTIVATION` or Guard automation.
- Adding a customer compose surface or self-serve account editor.
