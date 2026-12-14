# Telloya marketing legal notices — Issue #605 decision register

**Owner decisions:** APPROVED (14 December 2026, issue comment on #605).
**Implementation in this PR:** PENDING owner acceptance of the exact published wording.
**Not legal advice. Not solicitor certification. Not launch permission.**

These notices describe the Telloya **marketing website** only. They are not paid-service terms. `TELLOYA_LAUNCHED` and `TELLOYA_ENQUIRY_ENABLED` stay off. Indexing stays fail-closed while the blockers below remain true.

ICO references used while drafting: [privacy information](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/individual-rights/the-right-to-be-informed/what-privacy-information-should-we-provide/), [lawful basis](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/lawful-basis/a-guide-to-lawful-basis/), [contracts](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/lawful-basis/a-guide-to-lawful-basis/contract/), [PECR cookies](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guide-to-pecr/cookies-and-similar-technologies/).

Owner acceptance of these notices is **not solicitor certification** and is not independent legal clearance. That caveat belongs here, not in the customer-facing pages. Public copy positions the notices as applying to the **marketing website only** and as **not paid-service terms**.

## Exact owner acceptance text

Copy this into a comment on the PR only if the published pages match this register:

> I accept the marketing-site Privacy, Cookies and Website Terms in this PR as the current Telloya marketing notices, on the understanding that they are not solicitor certification; automatic 90-day deletion is not operating; this repository does not certify signed processor contracts or a completed international-transfer assessment; they are not paid-service terms; and this acceptance does not enable `TELLOYA_LAUNCHED` or `TELLOYA_ENQUIRY_ENABLED`, and does not authorise public indexing or DNS/env changes.

Independent qualified UK privacy/legal review is still recommended. Owner acceptance is not that review.

## Factual blockers that keep publication/indexing closed

| Item | Owner-directed decision | What this repository can prove | Public wording | Gate |
| --- | --- | --- | --- | --- |
| Article 6 — enquiry / demo request | Document a chosen basis; do not treat every B2B enquiry as 6(1)(b) | Enquiry form collects a contact person’s details for a business. ICO 6(1)(b) does not apply when processing one person’s details for a contract with someone else | **Sole trader / individual** taking steps toward a contract with them: 6(1)(b) if necessary. **Company or other organisation representative**, or a message that is not a step toward a contract with that person: 6(1)(f) legitimate interests in responding. A legitimate-interests balancing assessment is **still to be completed and recorded**. Not published. | Limitation stated. Not a launch-gate marker by itself. |
| Article 6 — abuse prevention | Same | `x-vercel-forwarded-for` may be hashed when a connecting address can be identified | Article 6(1)(f). A written legitimate-interests assessment is **not published** | Limitation stated. |
| Article 6 / PECR — analytics | Consent only | GA4 is off until `telloya:analytics-consent:v1` is accepted; withdrawal revokes runtime in other tabs without rewriting storage from that tab | Article 6(1)(a) and PECR consent after accept | Aligned with code. |
| Processor contracts | Do not assert signed DPAs | Names in code: Supabase, Resend, Vercel, Cloudflare Stream, Google (if analytics accepted), Retell (demo calls) | **This notice does not certify signed processor contracts or a completed international-transfer assessment** | Fail-closed until that sentence is no longer true. |
| International transfers | Do not assert UK-only processing | Providers may process in more than one country; no transfer tool is in this repository | Same marker as processors. No UK-only promise | Fail-closed with the processor marker. |
| 90-day marketing enquiry deletion | Approved to **implement later** under a separate deletion procedure | Destructive deletion is switched off; no scheduled job | **Automatic deletion after 90 days is not operating** | Fail-closed until that sentence is no longer true. No destructive deletion in this PR. |
| Retell demonstration setting | Keep demo distinct from paid calls | Marketing copy states Basic Attributes Only for the demonstration agent | Stated as the demonstration setting this website refers to; not a paid-customer call; not a live hosted check | Limitation stated. |
| Paid-service recording, transcripts, cancellation, refunds, governing law, liability | Belong only in a later accepted service agreement | No published agreement; identity module forbids inventing law/courts | Website terms say they are not set out and must not be inferred | Paid-service agreement is not published. |

The launch gate keys on those two **true** sentences (plus a safety net if “Draft for legal review” is reintroduced). Removing the strings without making the facts true would be a bypass and is not authorised.

## Processing map used for the notices

| Activity | Fields / artefacts | Systems |
| --- | --- | --- |
| Enquiry (gated; default off) | Business name, country, trade, contact name, email, phone, privacy acceptance; optional plan, Guard, voice/language, overage interest, demo intent, requirements | Supabase record with TY reference; Resend internal mail and optional acknowledgement |
| Hosting | Request metadata the host may log | Vercel |
| Illustrative film | Player load when the visitor presses play | Cloudflare Stream |
| Optional analytics | Page path after accept; one lead event with plan name and Guard interest only after a newly saved enquiry | Google Analytics 4, first-party cookies beginning `_ga` |
| Consent storage | `accepted` or `rejected` only | `telloya:analytics-consent:v1` in this browser |
| Demonstration call | Speech during a separately arranged call | Retell AI demonstration agent, Basic Attributes Only as described |

## Out of scope for this PR

- Enabling `TELLOYA_LAUNCHED` or `TELLOYA_ENQUIRY_ENABLED`
- DNS, HTTPS, canonical `telloya.com` / `www`, production portal binding
- Implementing or running 90-day destructive deletion
- Hosted queries of personal data
- Processor, payment, communications or Retell configuration changes
- Closing issue #605 (leave open until the accepted notices are actually published with accurate claims)
