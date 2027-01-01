"use client"

import { useEffect, useRef, useState } from "react"
import type { TelloyaEnquiryReviewStatus } from "@/lib/portal/telloya/types"

function authoritativeReviewStatus(
  payload: { reviewStatus?: string } | null,
): TelloyaEnquiryReviewStatus | null {
  return payload?.reviewStatus === "reviewed" || payload?.reviewStatus === "resolved"
    ? payload.reviewStatus
    : null
}

export function EnquiryReviewForm({
  selector,
  status,
  note,
  projectionKey,
  onFollowUpChange,
}: {
  selector: string
  status: TelloyaEnquiryReviewStatus
  note: string | null
  projectionKey?: string
  onFollowUpChange?: (
    selector: string,
    projectionKey: string,
    status: TelloyaEnquiryReviewStatus,
    note: string | null,
  ) => void
}) {
  const [message, setMessage] = useState<string | null>(note)
  const [current, setCurrent] = useState(status)
  const [pending, setPending] = useState<"reviewed" | "resolved" | null>(null)
  const key = useRef<string | null>(null)
  const liveKey = projectionKey ?? `${selector}:${status}:${note ?? ""}`
  const latest = useRef({ selector, projectionKey: liveKey })
  useEffect(() => {
    latest.current = { selector, projectionKey: liveKey }
  }, [selector, liveKey])

  async function save(next: "reviewed" | "resolved", form: HTMLFormElement) {
    if (pending) return
    const expectedSelector = selector
    const expectedKey = liveKey
    setPending(next)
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
      const payload = await response.json().catch(() => null) as { message?: string; reviewStatus?: string } | null
      if (response.ok) {
        const saved = authoritativeReviewStatus(payload)
        if (!saved) {
          setMessage("We couldn’t save that just now. Please try again shortly.")
          return
        }
        if (latest.current.selector !== expectedSelector || latest.current.projectionKey !== expectedKey) {
          return
        }
        key.current = null
        setCurrent(saved)
        onFollowUpChange?.(expectedSelector, expectedKey, saved, written.length > 0 ? written : null)
        setMessage(payload?.message ?? (saved === "resolved" ? "Marked resolved." : "Marked reviewed."))
        return
      }
      if (response.status < 500 && response.status !== 408 && response.status !== 429) key.current = null
      setMessage(payload?.message ?? "We couldn’t save that just now.")
    } catch {
      setMessage("We couldn’t save that just now. Please try again shortly.")
    } finally {
      setPending(null)
    }
  }

  const headingId = `telloya-review-heading-${selector}`
  const noteId = `enquiry-review-note-${selector}`
  return (
    <form className="telloya-panel-card" aria-labelledby={headingId} aria-busy={pending !== null || undefined} onSubmit={event => event.preventDefault()}>
      <h2 id={headingId}>Your follow-up</h2>
      <p>
        {current === "resolved"
          ? "You marked this enquiry resolved. You can still add a note."
          : current === "reviewed"
            ? "You marked this enquiry reviewed. Mark it resolved when the follow-up is finished."
            : "Mark this enquiry reviewed after you have looked at it, then resolved when your follow-up is finished. This does not book a visit or promise a call back."}
      </p>
      <label htmlFor={noteId}>Follow-up note, optional</label>
      <textarea id={noteId} name="note" maxLength={500} rows={3} defaultValue={note ?? ""} />
      <div className="telloya-review-actions">
        <button type="button" className="rx-secondary" disabled={pending !== null} aria-busy={pending === "reviewed" || undefined} onClick={event => save("reviewed", event.currentTarget.form!)}>
          {pending === "reviewed" ? "Saving reviewed…" : "Mark reviewed"}
        </button>
        <button type="button" className="rx-primary" disabled={pending !== null} aria-busy={pending === "resolved" || undefined} onClick={event => save("resolved", event.currentTarget.form!)}>
          {pending === "resolved" ? "Saving resolved…" : "Mark resolved"}
        </button>
      </div>
      {message ? <p role="status">{message}</p> : null}
    </form>
  )
}
