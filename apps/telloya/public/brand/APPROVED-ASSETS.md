# FINAL Tello​ya brand — approved 2 November 2026

## Canonical visual (no reinterpretations)

The **user-selected exact 3D Connected T** is the final Telloya brand.
The letter itself is sculpted emerald-green glass and champagne-gold glass with two
golden connection points and a short golden voicewave above the joined arms.
The original white, rounded Telloya wordmark from the source image is also final.
The **original natural golden light/reflection under the T** is extracted from the approved\nsource image and embedded into the transparent lockup, not simulated with CSS.

**Do not redraw a new T, change the letter shape, substitute a generic font,
reintroduce a headset/chat icon, or place the T inside a glass-square button.**

The approved original source is retained in the delivered brand archive
`Telloya_Final_Logo_Assets.zip`; it is a raster design, **not a vector master**.

## Current website assets

- `telloya-connected-t-lockup.webp` — transparent, exact approved wordmark and emblem **with original source-extracted golden reflection beneath the T**; active website header/footer, dark backgrounds
- `telloya-connected-t-lockup-email.png` — email-compatible PNG derived from the approved lockup without redesign (measured source 1416×695; asset 360×177; display 180×88). Public URL: `https://telloya.com/brand/telloya-connected-t-lockup-email.png`
- `telloya-connected-t-lockup-dark.webp` — same exact contours with dark text for light backgrounds
- `telloya-connected-t-icon.webp` — transparent standalone 3D T, extracted without redrawing
- `telloya-icon-16.png`, `telloya-icon-32.png` — dark-emerald favicon derivatives
- `telloya-favicon.ico` — multi-size legacy browser favicon
- `telloya-icon-180.png` — Apple touch icon
- `telloya-icon-192.png`, `telloya-icon-512.png` — application icons
- `telloya-social-share.webp` — social sharing card from the exact approved original background
- Existing `telloya-cinematic-console*.webp` — approved cinematic scenery shared with the customer brand set. Byte-for-byte parity with `apps/customer/public/brand/` is required. Do not replace these files with marketing-only illustrations.
- `telloya-hero-illustration.webp` and `telloya-hero-illustration-mobile.webp` — Telloya-marketing-only homepage hero. Issue #603 uses a fictional UK number (`020 7946 0123`) and “Capture details” in place of the US `+1 (555)` / “Create follow-up” display. The HTML caption labels the display as illustrative.
- `telloya-film-poster.webp` uses the UK illustrative console for the demo film poster.

## Branding and environment boundaries

- Operator: **ProfileRelaunch Ltd**; use legal disclosure in marketing and email.
- Use the current approved assets in marketing, future Telloya-specific emails, and the Telloya product surface.
- Do not change ProfileRelaunch logos, emails, sender verification, customer/admin apps, Supabase, pricing or enquiries.
- Do not embed protected Vercel Preview URLs in outgoing email image tags; use a public domain asset only after verified availability, otherwise use safe text fallback.
- At 16px the favicon is a legibility-optimised resize of the same source T, not a redesigned symbol.

## Superseded reference assets (may remain in /brand)

Previous emerald-orbit and amber-headset logo files are **historical only**.
Do not use them as active Telloya identity.

## Natural reflection approved after visual comparison

The owner approved the natural reflection image preview on 2026-11-02. The active
lockup is 1416×695 including the vertical lighting fade, with the sculpted T
and wordmark contours unmodified. The header container reserves the original
60px logo height; the transparent glow is allowed to extend below that visual
baseline. Do **not** add CSS pseudo-element glows or yellow ovals, and do not
crop the bottom of the image. The previous 3D emblem-only/favicon files are
unchanged.

## Email asset deployment order

No hosted database writes. Publish the static PNG with the Telloya marketing app before approving the V2 offer template for new queues:

1. Merge this repository change (PNG under `apps/telloya/public/brand/`).
2. Deploy Telloya marketing so `https://telloya.com/brand/telloya-connected-t-lockup-email.png` is served.
3. Verify with an HTTPS GET: status 200, `Content-Type: image/png`, body length matches the committed file (37858 bytes for the current asset).
4. Only then approve the V2 `TELLOYA_OFFER` DRAFT catalogue row and enable new offer mail.
5. Do not embed Vercel Preview URLs. Until step 3 succeeds, the email keeps the text/alt “Telloya” fallback when the image is unavailable or blocked.
