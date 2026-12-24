# Telloya Managed Business Number — Asterisk package

Source-only helpers for the existing AWS Asterisk 20.6.0 DEV host. Do not apply from this pull request.

Install, verify, and rollback: `docs/telloya/asterisk-managed-routing-runbook.md`.

Application contract: `docs/telloya/managed-business-number-telephony.md`.

Credentials live in `/etc/asterisk/telloya-routing.env` on the host. Never commit `telloya-routing.env`.

Working dial strings: `PJSIP/<UK national mobile>@voipline-outbound` (for example `PJSIP/07700900444@voipline-outbound`) and `PJSIP/<Retell call ID>@retell-rd`. Inbound context is `[voipline-inbound-test]`. Press-1 audio is `telloya-rd/accept`. Hangup metering is `systemd/telloya-routing-drain.timer`.
