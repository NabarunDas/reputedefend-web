# ADMIN-TY-R9-08 — operator checklist (after R9-07 artefacts approved)

**Status:** checklist only. Not authorisation. Do not execute from this document alone.

Minimal steps once owner/legal approve the **final customer-visible** Telloya SA text and authorise DEV catalogue staging:

1. Confirm DEV ledger still head `20261128140000`, 127 applied, pending empty; Production untouched.
2. Seed DRAFT agreement from the locked body → verify `commercial_agreement_hash_v1` → APPROVE once.
3. Seed DRAFT Basic/Growth/Pro + Guard conditions with `NOT_APPLICABLE` → APPROVE one tier at a time.
4. Disposable/DEV offer rehearsal with verified GB establishment; Confirm international Checkout still fail-closed.
5. Stop. Separate tickets for: privacy publication, mail allowlist/send, D10 Preview key, Stripe TEST, Retell.
6. Record security-adviser owners separately (do not conflate with catalogue seed):
   - `public.rls_auto_enable()` SECURITY DEFINER executable by anon/authenticated
   - `public.set_case_public_ref` mutable `search_path`
   - Auth leaked-password protection disabled
   - INFO `rls_enabled_no_policy` on private deny-by-default tables (expected closed)

Never: Production seed, LIVE Stripe, open mail, Retell live routing, merge without review.
