"use client"

import { useRef, useState, type FormEvent } from "react"

const CLEAN_DEV_PROJECT_REF = "zxrpyhqjlkkyjphctiam"
const VERSION = "TELLOYA-REVIEW-2026-11-28-B"
const CONTENT_HASH = "3594efd8dea748f4dd311daccd294c3040ee98d468eb6681353173a3e4b9dfd4"

export function CleanDevCatalogueRestoreForm() {
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const [done, setDone] = useState(false)
  const key = useRef<string | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !confirmed || done) return
    key.current ||= crypto.randomUUID()
    setBusy(true)
    setMessage("")
    try {
      const response = await fetch("/api/operations/clean-dev-catalogue-restore", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key.current },
        body: JSON.stringify({ confirm: true, targetProjectRef: CLEAN_DEV_PROJECT_REF }),
      })
      const data = await response.json() as {
        message?: string
        status?: string
        contentHash?: string
        versionRef?: string
      }
      if (
        response.ok
        && data.contentHash === CONTENT_HASH
        && data.versionRef === VERSION
        && ["restored", "already_restored", "replay"].includes(data.status || "")
      ) {
        setDone(true)
        setMessage(data.message || "Catalogue restore completed.")
      } else {
        setMessage(data.message || "Could not restore the approved catalogue.")
        key.current = null
      }
    } catch {
      setMessage("Could not reach the restore command. Check Admin status before trying again.")
      key.current = null
    } finally {
      setBusy(false)
    }
  }

  return <form onSubmit={submit}>
    <p><strong>Target:</strong> <code>{CLEAN_DEV_PROJECT_REF}</code> (profilerelaunch-clean-dev)</p>
    <p><strong>Telloya version:</strong> {VERSION}</p>
    <p><strong>Content hash:</strong> <code>{CONTENT_HASH}</code></p>
    <p className="muted">
      This one-time restore installs the approved Telloya catalogue and records new-environment
      attribution for already-approved shared agreements. It does not invent solicitor approval,
      enable Stripe/Resend/Retell, or change Production.
    </p>
    <label className="checkbox">
      <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} disabled={done} />
      I confirm this Admin Preview is bound to clean DEV and I want to restore the approved catalogue once.
    </label>
    <button type="submit" disabled={!confirmed || busy || done}>
      {done ? "Restore recorded" : busy ? "Restoring…" : "Restore approved catalogue"}
    </button>
    {message && <p role="status">{message}</p>}
  </form>
}
