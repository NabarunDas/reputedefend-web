# TELLOYA-SETUP-01 — Customer and Admin onboarding state model

## Separation of financial and operational activation

| Layer | Meaning |
| --- | --- |
| Financial verified | Initial settlement evidence confirmed. Does **not** mean the receptionist is live. |
| Operational not started | No setup provision advanced. Setup Centre welcome state. |
| Setup started | Admin begin-setup (or later customer questionnaire) has advanced provisions. |
| Awaiting verification | Configuration/testing complete enough for final checks. |
| Active | LIVE provisions after all safety gates. |

## Customer-facing journey states (SETUP-01 UI)

| Milestone | Complete when (evidence) | Current / waiting rules |
| --- | --- | --- |
| Payment confirmed | `financialStatus === verified` | Current while awaiting payment |
| Tell us about your business | Preference rows complete **or** future questionnaire submit | Current after paid when prefs still needed |
| Setup consultation | Prefs complete (interim); dedicated consultation evidence in SETUP-02 | Upcoming until then; help via messages |
| Preferences confirmed | `servicePreferences.state === complete` | Waiting for customer when partial |
| Personalise your receptionist | AI configuration recorded | Waiting for Telloya after prefs confirmed |
| Preview and approve | Future customer approval evidence | Waiting for Telloya once configured (honest) |
| Connect your telephone | Forwarding shared for required locations | Waiting for Telloya while allocating |
| Testing and activation | Test passed + activation complete | Waiting for Telloya until LIVE |

SETUP-01 never marks a step complete without backend evidence.

## Assistance and consultation (target model)

| State | Owner | Notes |
| --- | --- | --- |
| Assistance requested | Customer | Preserve draft answers; no duplicate tasks |
| Consultation requested | Customer / Admin | Request ≠ confirmed booking |
| Consultation arranged | Admin | Explicit schedule evidence required before promising times |
| Consultation completed | Admin | |
| Final preferences awaiting customer confirmation | Shared | Material Admin edits visible to customer |
| Final preferences confirmed | Customer attestation via controlled source | Feeds configuration |

## Admin journey (existing + target)

1. Verified payment exposes setup queue item (`admin_commercial_setup_queue_v1`) — already.
2. Begin setup → preference confirmation → AI configuration → number → forwarding → test → activation — already.
3. SETUP-02 adds visibility of questionnaire progress, drafts, assistance, and collaborative completion with authorship.

## Proposed data changes for SETUP-02 (not applied now)

- Customer-scoped draft store for questionnaire answers (server-side only), versioned, subscription/location keyed.
- Optional assistance_request / consultation_request records linked to commercial subscription with idempotent Admin work items.
- Controlled extension of preference confirmation `source` to allow portal attestation with equivalent evidence strength.
- Read RPC projecting draft + consultation status into Setup Centre milestones.

Do not introduce a parallel subscription, preference, or provisioning system.
