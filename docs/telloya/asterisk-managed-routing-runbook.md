# Managed Business Number — Asterisk DEV install, verify, rollback

Source-only. This file does not authorise live AWS, VoIPline, Retell, Stripe, or production changes. Do not apply hosted migrations from this pull request. Do not merge until independent review. Do not overwrite the existing working PoC configuration.

Existing server: Asterisk 20.6.0 with working inbound/outbound VoIPline endpoints, Retell SIP, `register-retell.py`, 15-second mobile ringing, 8-second press-1, and `/var/lib/asterisk/sounds/telloya-rd/accept`. Preserve those. Do not rebuild the telephony host.

Package: `infra/asterisk/telloya-managed-routing/`.

Working dial strings on this host:

```
PJSIP/<mobile>@voipline-outbound
PJSIP/<Retell call ID>@retell-rd
```

## What this package changes

- Before any mobile Dial, AGI calls authenticated `POST /api/telloya/managed-routing/decision` with caller identity. The admit RPC refuses ordinary Twilio numbers such as ABC Plumbing.
- Dialplan uses the working PJSIP syntax above. Process environment is not treated as Asterisk channel variables; the decision AGI SET VARIABLEs validated endpoints.
- DID aliases are an explicit presented-DID map. There is no global assigned-number override.
- Press-1 uses `Playback` of `telloya-rd/accept`, 15-second ringing, 8-second acceptance.
- Mobile metering is hangup-handler enqueue onto a flocked local spool. The systemd timer drains it. HTTP 409 quarantines; it does not delete.
- Customer allowance remains accepted press-1 seconds. Carrier B-leg ANSWEREDTIME is stored separately for VoIPline reconcile. Voicemail and unaccepted answered legs are not assumed to cost zero at the carrier; whether they later count against the 1,000-minute allowance is commercially unresolved.
- AI registration supplies `direction=inbound` and validates the returned call ID. SIP connect timeout is 20 seconds. Connected conversation cap is `L(600000)` milliseconds.
- Failures play `ss-noservice` and hang up. The PoC diagnostic echo path is not used.

Asterisk CDR and CEL stay disabled. Human conversations are never recorded.

## Credentials

Copy `infra/asterisk/telloya-managed-routing/config/telloya-routing.env.example` to `/etc/asterisk/telloya-routing.env` on the DEV host. Fill DEV-only values. Mode `0600`, owner `asterisk:asterisk`. Do not put secrets in Git, dialplan, AGI logs, or journald.

Required:

- `TELLOYA_MANAGED_ROUTING_INGEST_ENABLED=true`
- `TELLOYA_MANAGED_ROUTING_INGEST_SECRET` (≥32 characters, same value as Admin DEV)
- `TELLOYA_ROUTING_API_BASE` (`https://` Admin DEV origin)
- `TELLOYA_VOIPLINE_ENDPOINT=voipline-outbound`
- `TELLOYA_RETELL_ENDPOINT=retell-rd`
- `TELLOYA_DID_ALIASES` JSON map of this inbound context only
- `TELLOYA_RETELL_DEV_API_KEY`

`TELLOYA_ROUTING_PURPOSE=operational` for customer calls. Use `controlled_setup` only on a dedicated setup context. That purpose does not authorise callers; the named DIRECT_REACHABILITY test session does.

Admin DEV also requires:

- `TELLOYA_MANAGED_ROUTING_INGEST_ENABLED=true`
- `TELLOYA_MANAGED_ROUTING_INGEST_SECRET` matching the PBX
- `TELLOYA_INBOUND_ADMISSION_ENABLED=true` for operational calls
- `VERCEL_ENV=development` or `preview` so the provider lane is `dev`
- `public.telloya_managed_routing_admit_v1` applied on the DEV database before first live use. Do not apply it from this pull request.

## Exact install (after review, DEV only)

Replace `APPROVED_SHA256` with the reviewed git tree SHA of `infra/asterisk/telloya-managed-routing` after independent approval. Do not install an unreviewed tree.

```bash
set -eu
HOST=asterisk-dev
PKG=infra/asterisk/telloya-managed-routing
SHA=$(git -C /path/to/reputedefend-web rev-parse HEAD)
tar -C /path/to/reputedefend-web -czf /tmp/telloya-managed-routing.tgz "$PKG"
echo "$SHA  telloya-managed-routing.tgz" > /tmp/telloya-managed-routing.sha
# Deliver over an approved scp/sftp path. Verify on the host:
#   sha256sum -c telloya-managed-routing.sha
```

On the Asterisk 20.6.0 host, as root:

```bash
set -eu
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
BACKUP=/var/backups/telloya-asterisk-$STAMP
mkdir -p "$BACKUP"

# No-active-call safety. Abort if any channel is up.
asterisk -rx "core show channels concise" | tee "$BACKUP/channels-before.txt"
if asterisk -rx "core show channels concise" | grep -q .; then
  echo "active channels present; refuse install" >&2
  exit 1
fi

cp -a /etc/asterisk "$BACKUP/etc-asterisk"
cp -a /var/lib/asterisk/agi-bin "$BACKUP/agi-bin" || true
cp -a /etc/asterisk/extensions.conf "$BACKUP/extensions.conf"
systemctl cat asterisk > "$BACKUP/asterisk.service.txt" || true

# Required modules and audio.
asterisk -rx "module show like res_agi" | grep -q res_agi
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

# Do not overwrite working PoC PJSIP, register-retell.py, or inbound context.
install -d -o asterisk -g asterisk -m 0755 /var/lib/asterisk/agi-bin /var/lib/asterisk/agi-bin/telloya_routing
install -d -o asterisk -g asterisk -m 0700 /var/spool/asterisk/telloya-routing /var/spool/asterisk/telloya-routing/conflict
install -m 0644 telloya_routing/*.py /var/lib/asterisk/agi-bin/telloya_routing/
install -m 0755 agi/*.py /var/lib/asterisk/agi-bin/
install -m 0644 dialplan/extensions_telloya_mbn.conf /etc/asterisk/extensions_telloya_mbn.conf
install -m 0644 systemd/telloya-routing-drain.service /etc/systemd/system/
install -m 0644 systemd/telloya-routing-drain.timer /etc/systemd/system/
install -m 0644 systemd/telloya-routing-drain-alert.service /etc/systemd/system/

# Secrets: copy the reviewed env file if it does not already exist.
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

# Include the new context from the EXISTING inbound mapping. Do not replace it.
# The live include must keep the current DID aliases. Example only:
#   [from-voipline]
#   include => telloya-mbn-inbound
grep -n "telloya-mbn-inbound\|from-voipline\|\[from-" /etc/asterisk/extensions.conf | tee "$BACKUP/inbound-map.txt"

systemctl daemon-reload
systemctl restart asterisk
asterisk -rx "core show version" | grep "20.6.0"
asterisk -rx "dialplan show telloya-mbn-inbound"
asterisk -rx "dialplan show telloya-mbn-confirm"
asterisk -rx "pjsip show endpoint voipline-outbound"
asterisk -rx "pjsip show endpoint retell-rd"
systemctl enable --now telloya-routing-drain.timer
systemctl list-timers telloya-routing-drain.timer
```

Dialplan reload is not enough after adding the systemd EnvironmentFile drop-in. Restart Asterisk only after the no-active-call check. A later copy-only change to `extensions_telloya_mbn.conf` may use `asterisk -rx "dialplan reload"` without restarting.

## Verification

From the approved DEV caller on the named operational grant, or from the named DIRECT_REACHABILITY test session for controlled setup:

1. Decision with remaining allowance: mobile rings for 15 seconds with `telloya-rd/accept`. Press 1. Human conversation continues. After hangup, spool event `evt_<callId>_mobile` with non-zero `billableSeconds`. Customer dashboard routing minutes increase; AI minutes do not.
2. No answer, busy, voicemail, missing/invalid DTMF: enqueue the same event id, then authorised AI. Original caller ID is preserved. Withheld numbers stay anonymous. Do not start AI after an accepted press-1.
3. Exhausted routing allowance: skip mobile, admit AI, no routing overage.
4. Concurrent second call: new reservation or `connected_call_continues`. Never tear down the first human call.
5. Duplicate ingest of the same `eventId` returns `duplicate: true`. A conflicting payload returns 409 and is quarantined under `/var/spool/asterisk/telloya-routing/conflict/`.
6. Unauthorised caller, suspended location, expired DEV grant, unknown number: `ss-noservice`, no mobile Dial, no AI.
7. Controlled setup on a configured-but-not-verified destination: ring without consuming allowance and without operational enquiry mail. Do not pre-mark `test_result=passed`.
8. ABC Plumbing Twilio inbound still uses `POST /api/webhooks/retell`. The managed-routing admit endpoint returns `not_managed_number`.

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
# Restore previous AGI directory if this package added files.
# Do not delete register-retell.py, VoIPline, or Retell PJSIP objects.
systemctl restart asterisk
asterisk -rx "dialplan reload"
# Leave /var/spool/asterisk/telloya-routing until remaining JSON has been inspected.
```

The Admin HMAC routes can stay deployed; they fail closed when `TELLOYA_MANAGED_ROUTING_INGEST_ENABLED` is not exactly `true`.

## SIP timeout versus conversation cap

`Dial(...,20,L(600000))` is a 20-second SIP connection timeout and a 600,000-millisecond connected conversation cap. It is not a 20-second or 600-second wall-clock from Dial start for a connected call. Do not change the live PoC 180-second bridge until review.
