# Call Forwarding Help Centre

Public marketing pages in `apps/telloya` at `/call-forwarding` and `/call-forwarding/[provider]`.

This package is marketing-only. It does not change the enquiry form, add a mandatory compatibility gate, or edit the authenticated customer portal.

## Accuracy rules

- Codes and charges come from official provider pages checked on the `lastReviewed` date on each guide.
- Voicemail-destination examples are not treated as evidence that a tariff can forward to another number such as Telloya.
- Provider staff forum posts are labelled separately from official help and from community discussion. A staff-forum publication date is shown separately from the Telloya review date.
- Confirmation-required keypad examples are labelled and are not offered as copyable Telloya destination codes.
- An MVNO is not assumed to use its host network's codes.
- Where official instructions cannot be verified, the guide uses a confirmation-required state and leaves keypad fields empty rather than inventing them.
- Restricted tariffs are shown beside each copyable code as well as in the plans list.
- Handset settings are not presented as a workaround for a carrier restriction.
- Internal demonstration telephone numbers are not published. The labelled placeholder is `YOUR TELLOYA NUMBER`. Vodafone pay-monthly codes use `YOUR TELLOYA NUMBER WITHOUT LEADING 0` after `+44`.
- Pages never execute dial codes. Customers copy a code and dial it themselves.
- Customers must wait until Telloya confirms connection-test readiness before activating forwarding.
- Reverse only the condition that was set. `##002#` is an exceptional last resort because it can cancel every GSM divert. Restoring one voicemail code does not restore a previous mix of settings.

## Customer portal integration

Advisory Help Centre links live in the authenticated customer portal:

- Compact telephone-setup help on the Telloya dashboard and Setup Centre while telephone setup is outstanding.
- A permanent help card on Telephone Connection.
- `carrierName` maps to a published `/call-forwarding/[provider]` slug, or to the directory.
- Guides open in a new tab. Customers who cannot forward use `/portal/messages?product=telloya`, not a sales enquiry.
- The answering number stays off Setup Centre until the connection page. Live-activation safeguards are unchanged.

## Directory identity

- Official provider logos are used only where a copyright-clear source is recorded in `apps/telloya/public/call-forwarding/providers/SOURCES.md`.
- Marks are not recoloured or redrawn. Where permission is not documented, the directory shows a neutral name-card.
- Discontinued brands are hidden until the visitor chooses to include them.
- A trademark and independence disclaimer sits under the mosaic. The Android robot uses Google's CC BY 3.0 attribution.
