# Issue #605 — before/after legal text (marketing site)

Source compared: `develop` at `8546848b` versus this PR. Only the reader-facing changes that matter for sign-off.

## Privacy (`/privacy`)

| Before | After |
| --- | --- |
| Review date **11 November 2026** | Review date **14 December 2026** (owner approval date) |
| Banner: “Draft for legal review… not a completed legal assessment” | Banner: marketing website notice as at 14 December 2026; **marketing website only**; not a paid-service agreement. Solicitor-certification caveat stays in the owner decision register. |
| Lawful basis: “a proposed basis for review, which is not a completed legal assessment” | **Sole trader / individual**: 6(1)(b) if necessary for steps toward a contract with that person. **Company representative or non-contract step**: 6(1)(f); LIA still to be completed and recorded. Analytics 6(1)(a) + PECR. |
| “does not set out a signed processor contract” / “does not describe a completed international-transfer arrangement. That remains for legal review.” | **This notice does not certify signed processor contracts or a completed international-transfer assessment.** No UK-only promise. |
| 90-day deletion: “Automatic deletion after 90 days is not operating.” | Unchanged — still **not operating** |
| Retell Basic Attributes Only for demonstration agent | Same claim, plus: not a paid customer call; not a live hosted check |
| Section “Decisions still required” / “this notice remains a draft” | “What this notice does not cover” — paid-service items and non-operating deletion, without calling the marketing notice a draft |

## Cookies (`/cookies`)

| Before | After |
| --- | --- |
| Called Privacy a draft | Privacy describes marketing-site processing; marketing website only; not a paid-service agreement |
| Voice terms “awaiting approval and will be published before public launch” | Recording, transcripts, cancellation and refunds belong in a **paid-service agreement, which is not published**. Automatic deletion of marketing enquiries is not operating. |
| Withdrawal described | Plain language: **Your choice also updates in other open tabs of this website.** Cookie settings is described as appearing only when analytics is configured on a production site. Cross-tab revoke without rewriting storage stays in code/tests. |

## Website terms (`/terms`)

| Before | After |
| --- | --- |
| Draft banner and 11 November 2026 | Same marketing-notice banner and **14 December 2026** |
| “Governing law… remain for legal review” | Governing law, jurisdiction, liability and service credits **are not set out and must not be inferred** |
| “This page remains a draft.” | “What these terms do not cover” — still not paid-service terms; 90-day deletion not operating |

## Footer

| Before | After |
| --- | --- |
| “They are drafts for legal review… still await approval and will be published before public launch.” | Marketing-site notices; **not Telloya service terms**; paid-service agreement **not published**; **Automatic deletion after 90 days is not operating.** |

## Launch gate

| Before | After |
| --- | --- |
| Fail-closed on “Draft for legal review” **or** non-operating 90-day deletion | Fail-closed on non-operating 90-day deletion **or** uncertified processor/transfer **or** reintroduced draft marker |
| Removing the draft sentence alone could have been enough, with deletion still required | Removing “Draft…” does **not** open indexing. The two factual blockers above must stop being true. |
