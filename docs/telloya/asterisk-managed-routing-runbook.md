# Managed Business Number — Asterisk DEV install, verify, rollback

Source-only. This file does not authorise live AWS, VoIPline, Retell, Stripe, or production changes. Do not apply hosted migrations from this pull request. Do not merge until independent review. Do not overwrite the existing working PoC configuration.

Existing server: Asterisk 20.6.0 with working inbound/outbound VoIPline endpoints, Retell SIP, `register-retell.py`, 15-second mobile ringing, 8-second press-1, and `/var/lib/asterisk/sounds/telloya-rd/accept`. Preserve those. Do not rebuild the telephony host.

Package: `infra/asterisk/telloya-managed-routing/`.

Working dial strings on this host (do not change):

```
PJSIP/<UK national mobile>@voipline-outbound
PJSIP/<Retell call ID>@retell-rd
```

The mobile user part is UK national digits, as evidenced by the existing dialplan, for example `PJSIP/07700900444@voipline-outbound`. Do not dial `PJSIP/+447…@voipline-outbound` on this trunk. The Retell endpoint is `retell-rd`.

## What this package changes

- Before any mobile Dial, AGI calls authenticated `POST /api/telloya/managed-routing/decision` with a normalised UK caller identity. The admit RPC refuses ordinary Twilio numbers such as ABC Plumbing.
- There is no global `TELLOYA_ROUTING_PURPOSE` switch. An Admin-opened DIRECT_REACHABILITY session for this DID and approved caller is auto-detected. Controlled tests never consume customer routing minutes or operational AI allowance.
- Dialplan uses the working PJSIP syntax above. Process environment is not treated as Asterisk channel variables; the decision AGI SET VARIABLEs validated endpoints.
- DID aliases are an explicit presented-DID map for `[voipline-inbound-test]`. There is no global assigned-number override. An `include` of `telloya-mbn-inbound` does not replace the existing matching canonical extension.
- Press-1 uses `Playback` of `telloya-rd/accept`, 15-second ringing, 8-second acceptance.
- Mobile metering is hangup-handler enqueue onto a flocked local spool. Drain snapshots under the lock, posts without holding it, then locks again to unlink or quarantine. HTTP 409 quarantines; it does not delete.
- Customer allowance remains accepted press-1 seconds. Carrier B-leg ANSWEREDTIME is stored separately for VoIPline reconcile. Voicemail and unaccepted answered legs are not assumed to cost zero at the carrier; whether they later count against the 1,000-minute allowance is commercially unresolved. There is no automatic overage charging.
- AI registration supplies `direction=inbound` and validates the returned call ID. SIP connect timeout is 20 seconds. Connected conversation cap is `L(600000)` milliseconds. AI SIP failure plays `ss-noservice` and hangs up.
- Failures play `ss-noservice` and hang up. The PoC diagnostic echo path is not used.

Asterisk CDR and CEL stay disabled. Human conversations are never recorded.

## Credentials

Copy `infra/asterisk/telloya-managed-routing/config/telloya-routing.env.example` to `/etc/asterisk/telloya-routing.env` on the DEV host. Fill DEV-only values. Mode `0600`, owner `asterisk:asterisk`. Do not put secrets in Git, dialplan, AGI logs, journald, or the Session Manager transcript.

Required:

- `TELLOYA_MANAGED_ROUTING_INGEST_ENABLED=true`
- `TELLOYA_MANAGED_ROUTING_INGEST_SECRET` (≥32 characters, same value as Admin DEV)
- `TELLOYA_ROUTING_API_BASE=https://dev-hooks.profilerelaunch.com` (existing DEV-only signed machine ingress; do not use the Vercel-authenticated Admin preview URL)
- `TELLOYA_VOIPLINE_ENDPOINT=voipline-outbound`
- `TELLOYA_RETELL_ENDPOINT=retell-rd`
- `TELLOYA_DID_ALIASES` JSON map of this inbound context only, including the existing Birmingham DID (see below)
- `TELLOYA_RETELL_DEV_API_KEY`

Do not set `TELLOYA_ROUTING_PURPOSE`.

Admin DEV also requires:

- `TELLOYA_MANAGED_ROUTING_INGEST_ENABLED=true`
- `TELLOYA_MANAGED_ROUTING_INGEST_SECRET` matching the PBX
- `TELLOYA_INBOUND_ADMISSION_ENABLED=true` for operational calls and for AI fallback during a controlled test
- `VERCEL_ENV=development` or `preview` so the provider lane is `dev`
- `public.telloya_managed_routing_admit_v1` and `public.telloya_managed_routing_ingest_event_v1` applied on the DEV database before first live use. Do not apply them from this pull request.

## Existing Birmingham number → new routing context

Verified server configuration (do not invent a different inbound context):

| Item | Value |
| --- | --- |
| Inbound context | `voipline-inbound-test` |
| Canonical extension | `441216306954` |
| Existing aliases | `+441216306954`, `01216306954`, `T750067` |
| Outbound endpoint | `voipline-outbound` |
| Mobile dial format | UK national digits (`07700…`, not `+447…`) |
| Retell endpoint | `retell-rd` |

The canonical extension already matches in `[voipline-inbound-test]`. **An `include => telloya-mbn-inbound` alone will not replace that matching extension.** Asterisk prefers the existing extension in the current context over any included context. Preserve the aliases and the existing PoC body in the backup so the change is reversible.

After independent review, connect it as follows.

1. On the Asterisk host, record the live matching extensions before any edit:

   ```bash
   asterisk -rx "dialplan show voipline-inbound-test" | tee "$BACKUP/voipline-inbound-test-before.txt"
   asterisk -rx "dialplan show 441216306954@voipline-inbound-test"
   asterisk -rx "pjsip show endpoint voipline-outbound"
   asterisk -rx "pjsip show endpoint retell-rd"
   ```

2. The assigned E.164 in Admin (`telloya_managed_number_setup.assigned_number_e164`) must be `+441216306954`.
3. Put every presented form in `TELLOYA_DID_ALIASES`:

   ```json
   {
     "441216306954": "+441216306954",
     "+441216306954": "+441216306954",
     "01216306954": "+441216306954",
     "T750067": "+441216306954"
   }
   ```

4. Load the new context, then **rewrite the existing matching extensions** to Goto it **only after** `tools/preflight_modules.py` exits 0 on the restarted host. That check covers every required dialplan application and function, including `app_exec`, `func_callerid`, `func_channel`, `func_logic`, `app_dial`, `app_read`, `app_stack`, `app_playback`, and `res_agi`. Persist those modules with `config/modules-telloya-mbn.conf` included from `/etc/asterisk/modules.conf`. Do not replace working `modules.conf`, PJSIP, security, RTP, or inbound routing. Comment out the previous PoC bodies in place; do not delete them. `#include` the new file from `extensions.conf` if it is not already included:

   ```
   #include "extensions_telloya_mbn.conf"
   ```

   In `[voipline-inbound-test]`, replace the complete previous canonical extension body with priority 1 below. Keep the existing aliases pointing to the numeric canonical extension in the original context, because the new context matches numeric extensions. Do not rely on `include => telloya-mbn-inbound`.

   ```
   [voipline-inbound-test]
   ; PREVIOUS PoC body for 441216306954 is preserved in $BACKUP/extensions.conf
   ; include => telloya-mbn-inbound   ; insufficient: existing match wins
   exten => 441216306954,1,Goto(telloya-mbn-inbound,441216306954,1)
   exten => +441216306954,1,Goto(441216306954,1)
   exten => 01216306954,1,Goto(441216306954,1)
   exten => T750067,1,Goto(441216306954,1)
   ```

5. Confirm `pjsip show endpoint voipline-outbound` and `pjsip show endpoint retell-rd` and the current transport/NAT objects are unchanged.

Rollback restores `$BACKUP/extensions.conf`, which returns the PoC bodies and aliases.

A missing alias fails closed (`ss-noservice`). A global assigned-number override is forbidden. Failed Retell SIP (`DIALSTATUS` other than `ANSWER` after `Dial(...,20,L(600000))`) plays `ss-noservice` then Hangup.

## Generate the archive from the approved Git commit

Run this on a trusted checkout after independent approval of the Git commit. Do not install an unreviewed tree. Record the SHA-256 in the review notes for PR #641; the checksum is of the archive, not of this markdown file.

```bash
set -eu
COMMIT=APPROVED_GIT_SHA
CHECKOUT=/path/to/reputedefend-web
OUT=/tmp/telloya-managed-routing-${COMMIT}.tgz
git -C "$CHECKOUT" rev-parse --verify "${COMMIT}^{commit}"
git -C "$CHECKOUT" archive --format=tar.gz --prefix=telloya-managed-routing/ \
  "${COMMIT}:infra/asterisk/telloya-managed-routing" > "$OUT"
sha256sum "$OUT"
# Example recorded line (replace with the actual checksum printed above):
#   <ACTUAL_SHA256>  telloya-managed-routing-<COMMIT>.tgz
```

Upload `$OUT` to an approved DEV S3 prefix the instance profile can read. Do not use scp or SSH.

## Exact install (after review, DEV only) — AWS Systems Manager Session Manager

Replace `INSTANCE_ID`, `REGION`, `COMMIT`, `BUCKET`, and `ACTUAL_SHA256` with the reviewed values. Do not paste secrets into the session.

```bash
set -eu
INSTANCE_ID=i-xxxxxxxxxxxxxxxxx
REGION=eu-west-2
COMMIT=APPROVED_GIT_SHA
BUCKET=approved-dev-bucket
KEY=telloya-managed-routing/${COMMIT}.tgz
ACTUAL_SHA256=REPLACE_WITH_SHA256_FROM_git_archive

# Operator workstation: start Session Manager (no SSH).
aws ssm start-session --target "$INSTANCE_ID" --region "$REGION"
```

On the Asterisk 20.6.0 host, as a privileged user in that session:

```bash
set -eu
COMMIT=APPROVED_GIT_SHA
BUCKET=approved-dev-bucket
KEY=telloya-managed-routing/${COMMIT}.tgz
ACTUAL_SHA256=REPLACE_WITH_SHA256_FROM_git_archive
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
BACKUP=/var/backups/telloya-asterisk-$STAMP
STAGE=/var/tmp/telloya-managed-routing-$STAMP
mkdir -p "$BACKUP" "$STAGE"
chmod 700 "$BACKUP" "$STAGE"

# No-active-call safety. Abort if any channel is up.
asterisk -rx "core show channels concise" | tee "$BACKUP/channels-before.txt"
if asterisk -rx "core show channels concise" | grep -q .; then
  echo "active channels present; refuse install" >&2
  exit 1
fi

# Backup working configuration. Do not copy secrets into the session log.
cp -a /etc/asterisk "$BACKUP/etc-asterisk"
cp -a /var/lib/asterisk/agi-bin "$BACKUP/agi-bin" || true
cp -a /etc/asterisk/extensions.conf "$BACKUP/extensions.conf"
test -f /etc/asterisk/telloya-routing.env && cp -a /etc/asterisk/telloya-routing.env "$BACKUP/telloya-routing.env"
chmod 700 "$BACKUP/etc-asterisk" "$BACKUP/telloya-routing.env" 2>/dev/null || true
systemctl cat asterisk > "$BACKUP/asterisk.service.txt" || true
asterisk -rx "pjsip show endpoint voipline-outbound" | tee "$BACKUP/voipline-outbound.txt"
asterisk -rx "pjsip show endpoint retell-rd" | tee "$BACKUP/retell-rd.txt"
asterisk -rx "pjsip show transports" | tee "$BACKUP/pjsip-transports.txt"
asterisk -rx "dialplan show voipline-inbound-test" | tee "$BACKUP/voipline-inbound-test.txt"

# Working PJSIP and audio must already be present on this host.
asterisk -rx "module show like res_pjsip" | grep -q res_pjsip
test -e /var/lib/asterisk/sounds/telloya-rd/accept.wav \
  -o -e /var/lib/asterisk/sounds/telloya-rd/accept.gsm \
  -o -e /var/lib/asterisk/sounds/telloya-rd/accept.ulaw \
  -o -e /var/lib/asterisk/sounds/telloya-rd/accept.sln
test -e /var/lib/asterisk/sounds/ss-noservice.ulaw \
  -o -e /var/lib/asterisk/sounds/en/ss-noservice.ulaw \
  -o -e /var/lib/asterisk/sounds/ss-noservice.gsm \
  -o -e /var/lib/asterisk/sounds/en/ss-noservice.gsm \
  -o -e /var/lib/asterisk/sounds/ss-noservice.wav

# Fetch and verify the reviewed archive. Do not scp.
aws s3 cp "s3://${BUCKET}/${KEY}" "$STAGE/telloya-managed-routing.tgz"
echo "${ACTUAL_SHA256}  $STAGE/telloya-managed-routing.tgz" | sha256sum -c
tar -C "$STAGE" -xzf "$STAGE/telloya-managed-routing.tgz"
cd "$STAGE/telloya-managed-routing"

# Do not overwrite working PoC PJSIP, register-retell.py, or inbound context.
install -d -o asterisk -g asterisk -m 0755 /var/lib/asterisk/agi-bin /var/lib/asterisk/agi-bin/telloya_routing
install -d -o asterisk -g asterisk -m 0700 /var/spool/asterisk/telloya-routing /var/spool/asterisk/telloya-routing/conflict
install -m 0644 telloya_routing/*.py /var/lib/asterisk/agi-bin/telloya_routing/
install -m 0755 agi/*.py /var/lib/asterisk/agi-bin/
install -m 0644 dialplan/extensions_telloya_mbn.conf /etc/asterisk/extensions_telloya_mbn.conf
install -m 0644 config/modules-telloya-mbn.conf /etc/asterisk/modules-telloya-mbn.conf
if ! grep -q 'modules-telloya-mbn.conf' /etc/asterisk/modules.conf; then
  printf '\n#include "modules-telloya-mbn.conf"\n' >> /etc/asterisk/modules.conf
fi
install -m 0644 systemd/telloya-routing-drain.service /etc/systemd/system/
install -m 0644 systemd/telloya-routing-drain.timer /etc/systemd/system/
install -m 0644 systemd/telloya-routing-drain-alert.service /etc/systemd/system/

# Secrets: copy the reviewed env file if it does not already exist. Never cat it.
if [ ! -f /etc/asterisk/telloya-routing.env ]; then
  install -m 0600 -o asterisk -g asterisk config/telloya-routing.env.example /etc/asterisk/telloya-routing.env
  echo "fill /etc/asterisk/telloya-routing.env then re-run" >&2
  exit 1
fi
chown asterisk:asterisk /etc/asterisk/telloya-routing.env
chmod 0600 /etc/asterisk/telloya-routing.env

install -d /etc/systemd/system/asterisk.service.d
cat >/etc/systemd/system/asterisk.service.d/telloya-routing.conf <<'EOF'
[Service]
EnvironmentFile=-/etc/asterisk/telloya-routing.env
EOF

# Load the new context, then Goto the existing matching canonical extension.
# An include alone will not replace 441216306954 in [voipline-inbound-test].
grep -n "telloya-mbn-inbound\|voipline-inbound-test\|441216306954\|T750067" /etc/asterisk/extensions.conf | tee "$BACKUP/inbound-map.txt"

systemctl daemon-reload
systemctl restart asterisk
asterisk -rx "core show version" | grep "20.6.0"
# After restart, required applications and functions must be present before
# inbound Goto cutover. Missing app_exec, func_callerid, func_channel, or
# func_logic previously failed the first live controlled call.
python3 "$STAGE/telloya-managed-routing/tools/preflight_modules.py"
asterisk -rx "dialplan show telloya-mbn-inbound"
asterisk -rx "dialplan show telloya-mbn-confirm"
asterisk -rx "dialplan show 441216306954@voipline-inbound-test"
asterisk -rx "dialplan show 441216306954@telloya-mbn-inbound"
asterisk -rx "dialplan show voipline-inbound-test"
asterisk -rx "pjsip show endpoint voipline-outbound"
asterisk -rx "pjsip show endpoint retell-rd"
# Do not rewrite [voipline-inbound-test] to Goto telloya-mbn-inbound unless
# the preflight above exited 0. Preserve existing PJSIP, security, RTP, and
# routing configuration.
systemctl enable --now telloya-routing-drain.timer
systemctl list-timers telloya-routing-drain.timer
shred -u "$STAGE/telloya-managed-routing.tgz" || rm -f "$STAGE/telloya-managed-routing.tgz"
```

Dialplan reload is not enough after adding the systemd EnvironmentFile drop-in. Restart Asterisk only after the no-active-call check. After every restart, run `python3 tools/preflight_modules.py` before inbound Goto cutover or before placing a controlled call. A later copy-only change to `extensions_telloya_mbn.conf` may use `asterisk -rx "dialplan reload"` without restarting, then re-run the same preflight.

## Verification

Automated tests in this pull request cover decision, AGI payload shape, hangup enqueue, spool drain without holding the global lock, UK E.164, SIP privacy, Admin open-test RPC, admit auto-detect, ingest evidence versus allowance, duplicate events, and lock order. They do **not** place a live call.

The following require actual Asterisk, VoIPline, and Retell connectivity after review. They are not run from CI.

From the Admin-authorised DIRECT_REACHABILITY caller on a configured-but-not-activated number, or from the named operational grant after activation:

1. Decision with remaining allowance: mobile rings for 15 seconds with `telloya-rd/accept`. Press 1. Human conversation continues. After hangup, spool event `evt_<callId>_mobile` with non-zero `billableSeconds` only when this is **not** a controlled test. Customer dashboard routing minutes increase for operational accepted press-1 only; AI minutes do not. Controlled tests write `telloya_managed_routing_leg_events` with `allowance_seconds=0` and separate `carrier_seconds`.
2. No answer, busy, voicemail, missing/invalid DTMF: enqueue the same event id with zero allowance and non-zero carrier seconds when the B-leg answered, then authorised AI. Original caller ID is preserved. Withheld numbers and SIP `Privacy: id` / `CALLERID(pres)=prohibited` stay anonymous. Do not start AI after an accepted press-1.
3. Exhausted routing allowance: skip mobile, admit AI **once** through `POST /api/telloya/managed-routing/admit-ai` (stable call identity). Decision/admit does not reserve AI minutes. No routing overage.
4. Concurrent second call: new reservation or `connected_call_continues`. Never tear down the first human call.
5. Duplicate ingest of the same `eventId` returns `duplicate: true`. A conflicting payload returns 409 and is quarantined under `/var/spool/asterisk/telloya-routing/conflict/`.
6. Unauthorised caller, expired or revoked test, suspended location, expired DEV grant, unknown number: `ss-noservice`, no mobile Dial, no AI.
7. Controlled setup on a configured-but-not-verified destination: open the 30-minute window from Admin Managed Business Number setup. Ring without consuming allowance and without operational enquiry mail. Do not pre-mark `test_result=passed`. Live answering stays off.
8. ABC Plumbing Twilio inbound still uses `POST /api/webhooks/retell`. The managed-routing admit endpoint returns `not_managed_number`.
9. Failed AI SIP (`Dial(...,20)` timeout or register failure): `Playback(ss-noservice)` then Hangup.

Reconcile carrier seconds against a VoIPline CDR export with `tools/reconcile_voipline_cdr.py`. The script prints truncated identifiers only.

## Exact rollback

```bash
set -eu
BACKUP=/var/backups/telloya-asterisk-STAMP   # the stamp taken at install
asterisk -rx "core show channels concise"
if asterisk -rx "core show channels concise" | grep -q .; then
  echo "active channels present; refuse rollback" >&2
  exit 1
fi
systemctl disable --now telloya-routing-drain.timer || true
rm -f /etc/systemd/system/telloya-routing-drain.service \
      /etc/systemd/system/telloya-routing-drain.timer \
      /etc/systemd/system/telloya-routing-drain-alert.service \
      /etc/systemd/system/asterisk.service.d/telloya-routing.conf
systemctl daemon-reload
cp -a "$BACKUP/extensions.conf" /etc/asterisk/extensions.conf
rm -f /etc/asterisk/extensions_telloya_mbn.conf
# Restore previous AGI directory from the backup. Do not delete register-retell.py.
if [ -d "$BACKUP/agi-bin" ]; then
  cp -a "$BACKUP/agi-bin/." /var/lib/asterisk/agi-bin/
fi
# Restore PJSIP/NAT/inbound only if this install changed them. Prefer the backup.
# Do not delete VoIPline or Retell PJSIP objects.
# Leave /etc/asterisk/telloya-routing.env in place (mode 0600) unless this install created it.
systemctl restart asterisk
asterisk -rx "pjsip show endpoint voipline-outbound"
asterisk -rx "pjsip show endpoint retell-rd"
asterisk -rx "dialplan show voipline-inbound-test"
asterisk -rx "dialplan show 441216306954@voipline-inbound-test"
# Leave /var/spool/asterisk/telloya-routing until remaining JSON has been inspected.
```

The Admin HMAC routes can stay deployed; they fail closed when `TELLOYA_MANAGED_ROUTING_INGEST_ENABLED` is not exactly `true`.

## SIP timeout versus conversation cap

`Dial(...,20,L(600000))` is a 20-second SIP connection timeout and a 600,000-millisecond connected conversation cap. It is not a 20-second or 600-second wall-clock from Dial start for a connected call. Do not change the live PoC 180-second bridge until review. If the AI SIP connection fails, play `ss-noservice` and hang up.
