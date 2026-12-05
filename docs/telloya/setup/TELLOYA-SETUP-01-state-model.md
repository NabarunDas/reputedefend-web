# TELLOYA-SETUP-01 — Customer and Admin onboarding state model

## Separation of financial and operational activation

| Layer | Meaning |
| --- | --- |
| Financial verified | Initial settlement evidence confirmed. Does **not** mean the receptionist is live. |
| Operational not started | No setup provision advanced. Setup Centre welcome state. |
| Setup started | Admin begin-setup (or later customer questionnaire) has advanced provisions. |
| Awaiting verification | Configuration/testing complete enough for final checks. |
| Active | LIVE provisions after all safety gates. Setup Centre hides questionnaire intro and links to `/portal/telloya`. |

## Customer-facing journey states (SETUP-01 UI)

| Milestone | Complete when (evidence) | Current / waiting rules |
| --- | --- | --- |
| Payment confirmed | `financialStatus === verified` | Current while awaiting payment |
| Tell us about your business | Preference rows complete **or** future questionnaire submit; complete when operationally active | Current after paid when prefs still needed; no questionnaire CTA when active |
| Setup consultation | Dedicated consultation evidence (forthcoming) | Always upcoming in SETUP-01 — never invent for active customers |
| Preferences confirmed | `servicePreferences.state === complete`, or operationally active | Waiting for customer when partial during setup |
| Personalise your receptionist | AI configuration recorded, or operationally active | Waiting for Telloya after prefs confirmed; recorded config ≠ preview/approval |
| Preview and approve | Future customer approval evidence | Always upcoming until that evidence exists (including for active) |
| Connect your telephone | Operational activation (or future connection-verification evidence) | Shared forwarding instructions → waiting for Telloya only; not “connected” |
| Testing and activation | Activation complete (`operationalStatus === active` or checklist) | Conversation test passed ≠ telephone connection verification |

SETUP-01 never marks a step complete without backend evidence matching that step’s meaning.

## Assistance and consultation (target model)

| State | Owner | Notes |
| --- | --- | --- |
| Contact setup team | Customer | SETUP-01: existing ProfileRelaunch contact page; not a structured request |
| Assistance requested | Customer | SETUP-03+; preserve draft answers; no duplicate tasks |
| Consultation requested | Customer / Admin | Request ≠ confirmed booking |
| Consultation arranged | Admin | Explicit schedule evidence required before promising times |
| Consultation completed | Admin | Required before marking consultation complete in UI |
| Final preferences awaiting customer confirmation | Shared | SETUP-04 published snapshot; customer topic review |
| Final preferences confirmed | Customer attestation of a named review version | SETUP-04 confirmed snapshot; configuration input only |

## Admin journey (existing + target)

1. Verified payment exposes setup queue item (`admin_commercial_setup_queue_v1`) — already.
2. Begin setup → preference confirmation → AI configuration → number → forwarding → test → activation — already.
3. SETUP-02 adds visibility of questionnaire progress, drafts, assistance, and collaborative completion with authorship.

## Proposed data changes for SETUP-02 (not applied now)

- Customer-scoped draft store for questionnaire answers (server-side only), versioned, subscription/location keyed.
- Optional assistance_request / consultation_request records linked to commercial subscription with idempotent Admin work items.
- Controlled extension of preference confirmation `source` to allow portal attestation with equivalent evidence strength.
- Read RPC projecting draft + consultation status into Setup Centre milestones.
- Optional: include authoritative `plan` on the customer handover projection (offer read already supplies tier in SETUP-01).

Do not introduce a parallel subscription, preference, or provisioning system.
