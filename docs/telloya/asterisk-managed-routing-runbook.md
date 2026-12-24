# Managed Business Number — Asterisk DEV install, verify, rollback

Source-only. This file does not authorise live AWS, VoIPline, Retell, Stripe, or production changes. Do not apply hosted migrations from this pull request. Do not merge until independent review.

Existing server: Asterisk 20.6.0 with working inbound/outbound VoIPline endpoints, Retell SIP, `register-retell.py`, 15-second mobile ringing, and 8-second press-1. Preserve those. Do not rebuild the telephony host.

Package: `infra/asterisk/telloya-managed-routing/`.

## What this package changes

- Before any mobile Dial, AGI calls authenticated `POST /api/telloya/managed-routing/decision`.
- The PBX uses the verified destination from that response. Customer mobiles and operational agent ids are not hard-coded.
- Accepted press-1 mobile legs report billable seconds through HMAC ingest. Unanswered, rejected, voicemail, and unaccepted answered legs settle at zero.
- Exhausted routing allowance skips the mobile and continues only after authorised AI admission.
- Custom SIP Retell registration uses the agent and `admission_id` from `POST /api/telloya/managed-routing/admit-ai`. It cannot invent an agent.
- Failures play `ss-noservice` and hang up. The PoC `Echo()` path is not used.
- Proposed AI Dial timeout is 600 seconds, matching Telloya's authorised receptionist cap. The live PoC 180-second bridge must not be changed until review.

Asterisk CDR and CEL stay disabled. Metering uses `ANSWEREDTIME` after Dial and a JSON spool. Human conversations are never recorded.

## Credentials

Copy `infra/asterisk/telloya-managed-routing/config/telloya-routing.env.example` to `/etc/asterisk/telloya-routing.env` on the DEV host. Fill DEV-only values. Mode `0600`, owner `asterisk`. Do not put secrets in Git, dialplan, AGI logs, or journald.

Required:

- `TELLOYA_MANAGED_ROUTING_INGEST_ENABLED=true`
- `TELLOYA_MANAGED_ROUTING_INGEST_SECRET` (≥32 characters, same value as Admin DEV)
- `TELLOYA_ROUTING_API_BASE` (`https://` Admin DEV origin)
- `TELLOYA_ASSIGNED_NUMBER`
- `TELLOYA_VOIPLINE_ENDPOINT` and `TELLOYA_RETELL_ENDPOINT` as existing PJSIP endpoint names
- `TELLOYA_RETELL_DEV_API_KEY`

`TELLOYA_ROUTING_PURPOSE=operational` for customer calls. Use `controlled_setup` only on a dedicated setup context. Controlled setup must not consume customer allowances or send operational enquiry mail.

Load the file from the Asterisk systemd unit `EnvironmentFile=`. Reload the unit after install. Do not export the file into shell history.

## Install (after review, DEV only)

1. Snapshot the current `extensions.conf` include, AGI directory, and systemd unit.
2. Copy `telloya_routing/` and `agi/*.py` to `/var/lib/asterisk/agi-bin/`, `chmod 0755` on the AGI wrappers, `chmod 0644` on the library.
3. Copy `dialplan/extensions_telloya_mbn.conf` next to the existing includes. `#include` it from the inbound context that currently receives the managed number. Do not replace the working VoIPline or Retell PJSIP objects.
4. `mkdir -p /var/spool/asterisk/telloya-routing && chown asterisk:asterisk` that directory. Mode `0700`.
5. Install `agi/telloya_drain_spool.py` as a one-minute systemd timer under the same EnvironmentFile.
6. `asterisk -rx "dialplan reload"`. Do not enable CDR or CEL.

Existing `register-retell.py` stays in place for the PoC path until this context is verified. The new `telloya_register_retell.py` is the operational wrapper and refuses a missing authorised agent.

## Verification

From a DEV caller that is already on the named operational grant:

1. Decision with remaining allowance: mobile rings for 15 seconds. Press 1. Human conversation continues. After hangup, ingest event `evt_<callId>_accepted` with non-zero `billableSeconds`. Customer dashboard routing minutes increase; AI minutes do not.
2. No answer, busy, voicemail, or missing/invalid DTMF: ingest zero seconds, then authorised AI. Original caller ID is preserved. Withheld numbers stay anonymous.
3. Exhausted routing allowance: skip mobile, admit AI, no routing overage.
4. Concurrent second call: new reservation or `connected_call_continues`. Never tear down the first human call.
5. Duplicate ingest of the same `eventId` returns `duplicate: true`. A conflicting payload returns 409 and the spool keeps the first event.
6. Unauthorised caller, suspended location, expired DEV grant, unknown number: `ss-noservice`, no AI.
7. Controlled setup on an unreleased verified destination: ring without consuming allowance and without operational enquiry mail.
8. ABC Plumbing Twilio inbound still uses `POST /api/webhooks/retell`. Do not point that number at this Asterisk context.

Reconcile accepted legs against a VoIPline CDR export with `tools/reconcile_voipline_cdr.py`. The script prints truncated identifiers only.

## Rollback

1. Remove the `#include` for `extensions_telloya_mbn.conf` and restore the previous inbound include.
2. `asterisk -rx "dialplan reload"`.
3. Stop the spool timer. Leave the spool directory until remaining JSON files have been inspected.
4. Restore the previous systemd EnvironmentFile if it changed.
5. Do not delete VoIPline, Retell SIP, or `register-retell.py`.

The Admin HMAC routes can stay deployed; they fail closed when `TELLOYA_MANAGED_ROUTING_INGEST_ENABLED` is not exactly `true`.

## 180-second AI bridge

The live PoC Dial timeout of 180 seconds is shorter than Telloya's 600-second authorised receptionist cap used by controlled tests. The proposed dialplan uses 600. Do not change the live server until review. After a connected human call is up, allowance exhaustion must not hang it up.
