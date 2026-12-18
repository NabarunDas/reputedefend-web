"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"
import { Notice } from "../ui"

const OPTIONS = [
  { value: "unknown", label: "Not yet agreed" },
  { value: "existing_forwarding", label: "Existing number — customer-managed forwarding" },
  { value: "managed_business_number", label: "Managed Business Number — Telloya-managed routing" },
] as const

export function TelloyaConnectionDiscussion({
  enquiryId,
  version,
  current,
}: {
  enquiryId: string
  version: number
  current?: string
}) {
  const router = useRouter()
  const [method, setMethod] = useState(current === "existing_forwarding" || current === "managed_business_number" ? current : "unknown")
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [tone, setTone] = useState<"success" | "warning" | "danger">("warning")
  const [key, setKey] = useState(() => crypto.randomUUID())

  async function save() {
    setPending(true)
    setMessage(null)
    try {
      const response = await fetch("/api/enquiries/telloya-connection-discussion", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify({ enquiryId, version, agreedConnectionMethod: method }),
      })
      const body = await response.json().catch(() => null) as { message?: string } | null
      setMessage(typeof body?.message === "string" ? body.message : "The discussion record could not be saved.")
      if (response.ok) {
        setTone("success")
        setKey(crypto.randomUUID())
        router.refresh()
      } else {
        setTone("danger")
        if (response.status < 500) setKey(crypto.randomUUID())
      }
    } catch {
      setTone("danger")
      setMessage("The discussion record could not be saved.")
    } finally {
      setPending(false)
    }
  }

  return (
    <form
      onSubmit={event => {
        event.preventDefault()
        void save()
      }}
    >
      <h3>Agreed connection method</h3>
      <p className="muted">Record what was discussed. This is not the commercial offer selection and it does not add a charge. The paid add-on is selected only in the offer composer.</p>
      <fieldset>
        <legend className="sr-only">Agreed connection method</legend>
        {OPTIONS.map(option => (
          <label key={option.value} className="checkbox">
            <input
              type="radio"
              name="agreed-connection"
              checked={method === option.value}
              onChange={() => setMethod(option.value)}
            />
            {option.label}
          </label>
        ))}
      </fieldset>
      {message ? <Notice tone={tone}><span role="status">{message}</span></Notice> : null}
      <button type="submit" disabled={pending}>{pending ? "Saving…" : "Save discussion record"}</button>
    </form>
  )
}
