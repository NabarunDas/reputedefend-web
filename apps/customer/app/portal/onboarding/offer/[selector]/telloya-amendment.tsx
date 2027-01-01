"use client"
import { useEffect, useState, type FormEvent } from "react"

export function TelloyaAmendmentRequest({ enabled, selector }: { enabled: boolean; selector?: string }) {
  const [message, setMessage] = useState("")
  const [status, setStatus] = useState("")
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!message.trim()) return
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", onBeforeUnload)
    return () => window.removeEventListener("beforeunload", onBeforeUnload)
  }, [message])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!enabled || !selector) return
    setStatus("")
    const response = await fetch("/api/portal/onboarding/offer/amendment", {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
      body: JSON.stringify({ selector, message }),
    })
    const result = await response.json() as { message?: string }
    setStatus(result.message ?? "Please try again.")
  }
  return (
    <section className="offer-amendment-panel" aria-labelledby="telloya-amendment-title">
      <h2 id="telloya-amendment-title">Request changes</h2>
      <p>
        If something on this offer should change, send a request. The team can issue a replacement.
        The original offer and its agreement stay as they are until that replacement is successfully issued.
        This does not take payment or start the service.
        This request is not saved until you send it. Refreshing this page clears the text.
        Extra-minute choices and confirmations are never stored here.
      </p>
      <form className="offer-amendment-form" onSubmit={submit}>
        <label htmlFor="telloya-amendment">What should change?</label>
        <textarea
          id="telloya-amendment"
          name="message"
          maxLength={1000}
          disabled={!enabled}
          value={message}
          onChange={event => setMessage(event.target.value)}
          rows={4}
        />
        <button className="portal-button secondary" type="submit" disabled={!enabled}>
          Request changes
        </button>
      </form>
      <p role="status">{status}</p>
    </section>
  )
}
