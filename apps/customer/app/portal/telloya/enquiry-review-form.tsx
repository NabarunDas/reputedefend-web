"use client"

import { useRef, useState } from "react"
import type { TelloyaEnquiryReviewStatus } from "@/lib/portal/telloya/types"

export function EnquiryReviewForm({
  selector,
  status,
  note,
}: {
  selector: string
  status: TelloyaEnquiryReviewStatus
  note: string | null
}) {
  const [message, setMessage] = useState<string | null>(note)
  const [pending, setPending] = useState(false)
  const key = useRef<string | null>(null)

  async function save(next: "reviewed" | "resolved", form: HTMLFormElement) {
    if (pending) return
    setPending(true)
    setMessage(null)
    if (!key.current) key.current = crypto.randomUUID()
    const body = new FormData(form)
    const written = String(body.get("note") ?? "").trim()
    try {
      const response = await fetch("/api/portal/telloya/enquiries/review", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key.current },
        body: JSON.stringify({ selector, status: next, note: written }),
      })
      const payload = await response.json().catch(() => null) as { message?: string } | null
      if (response.ok) {
        key.current = null
        setMessage(payload?.message ?? "Saved.")
        return
      }
      if (response.status < 500 && response.status !== 408 && response.status !== 429) key.current = null
      setMessage(payload?.message ?? "We couldn’t save that just now.")
    } catch {
      setMessage("We couldn’t save that just now. Please try again shortly.")
    } finally {
      setPending(false)
    }
  }

  const headingId = `telloya-review-heading-${selector}`
  const noteId = `enquiry-review-note-${selector}`
  return (
    <form className="telloya-panel-card" aria-labelledby={headingId} onSubmit={event => event.preventDefault()}>
      <h2 id={headingId}>Your follow-up</h2>
      <p>
        {status === "resolved"
          ? "You marked this enquiry resolved."
          : status === "reviewed"
            ? "You marked this enquiry reviewed."
            : "Mark this enquiry once you have looked at it. This does not book a visit or promise a call back."}
      </p>
      <label htmlFor={noteId}>Follow-up note, optional</label>
      <textarea id={noteId} name="note" maxLength={500} rows={3} defaultValue={note ?? ""} />
      <div className="telloya-review-actions">
        <button type="button" className="rx-secondary" disabled={pending} onClick={event => save("reviewed", event.currentTarget.form!)}>
          Mark reviewed
        </button>
        <button type="button" className="rx-primary" disabled={pending} onClick={event => save("resolved", event.currentTarget.form!)}>
          Mark resolved
        </button>
      </div>
      {message ? <p role="status">{message}</p> : null}
    </form>
  )
}
