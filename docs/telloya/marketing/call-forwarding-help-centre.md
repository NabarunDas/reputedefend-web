# Call Forwarding Help Centre

Public marketing pages in `apps/telloya` at `/call-forwarding` and `/call-forwarding/[provider]`.

This package is marketing-only. It does not change the enquiry form, add a mandatory compatibility gate, or edit the authenticated customer portal.

## Accuracy rules

- Codes and charges come from official provider pages checked on the `lastReviewed` date on each guide.
- An MVNO is not assumed to use its host network's codes.
- Where official instructions cannot be verified, the guide uses a confirmation-required state and leaves keypad fields empty rather than inventing them.
- Handset settings are not presented as a workaround for a carrier restriction.
- Internal demonstration telephone numbers are not published. The labelled placeholder is `YOUR TELLOYA NUMBER`.
- Pages never execute dial codes. Customers copy a code and dial it themselves.
- Customers must wait until Telloya confirms connection-test readiness before activating forwarding.

## Future setup-centre integration

Do not implement this in the marketing PR.

When a later package is allowed to change the customer portal, the hook is the existing telephone setup card in:

`apps/customer/app/portal/onboarding/setup/handover-view.tsx` (`ForwardingSection`)

That section already shows the allocated number, an optional carrier name, and the notice not to enable forwarding until Telloya says the connection is ready. A later change can add an optional link to `/call-forwarding/[provider]` when `carrierName` maps to a published slug. The link must stay advisory. It must not become a required compatibility gate, must not auto-dial codes, and must not replace the existing live-activation safeguards.
