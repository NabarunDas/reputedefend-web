"use client"
import { useEffect, useState, useRef, type FormEvent, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { recordPath, type Entity, type Membership, type RecordItem } from "@/lib/records/model"
import { ADMIN_RECENT_SIGN_IN_MESSAGE } from "@/lib/admin/reauth-copy"
export function CommandForm({ endpoint, payload, children, destination, actionUrl, submitLabel = "Save", submitName, submitClass, resetKey, advanceOnSuccess = false }: { endpoint: string; payload: (form: FormData) => unknown; children?: ReactNode; destination?: (id: string) => string; actionUrl?: string; submitLabel?: string; submitName?: string; submitClass?: string; resetKey?: string | number; advanceOnSuccess?: boolean }) {
  const [busy, setBusy] = useState(false), [message, setMessage] = useState("")
  const [uncertain, setUncertain] = useState(false)
  const [completed, setCompleted] = useState(false)
  const commandKey = useRef<string | null>(null)
  const previousResetKey = useRef(resetKey)
  const router = useRouter()
  useEffect(() => {
    if (Object.is(previousResetKey.current, resetKey)) return
    previousResetKey.current = resetKey
    setBusy(false)
    setMessage("")
    setUncertain(false)
    setCompleted(false)
    commandKey.current = null
  }, [resetKey])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || uncertain || completed) return
    const form = new FormData(event.currentTarget)
    commandKey.current ||= crypto.randomUUID()
    setBusy(true); setMessage("")
    try {
      const response = await fetch(actionUrl ?? `/api/records/${endpoint}`, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": commandKey.current }, body: JSON.stringify(payload(form)) })
      const result = await response.json()
      setMessage(result.message)
      if (response.ok) {
        setCompleted(true)
        if (destination && result.id) router.push(destination(result.id))
        router.refresh()
        if (advanceOnSuccess) window.setTimeout(() => window.location.reload(), 350)
      }
      else if (response.status >= 500 || response.status === 409) setUncertain(true)
      else commandKey.current = null
    } catch { setMessage("We couldn’t confirm the change. Reload the record before trying again."); setUncertain(true) }
    finally { setBusy(false) }
  }
  return <form className="record-form" onSubmit={submit}><fieldset disabled={busy || uncertain || completed}>{children}<button type="submit" className={submitClass} aria-label={submitName}>{busy ? "Saving…" : submitLabel}</button></fieldset><p role="status">{message}</p>{(uncertain || (completed && resetKey === undefined && !advanceOnSuccess)) && <button type="button" className="secondary" onClick={() => window.location.reload()}>Reload record</button>}</form>
}
export function Reason({ label = "Reason for this change", name = "reason", maxLength = 1000 }: { label?: string; name?: string; maxLength?: number }) {
  const [count, setCount] = useState(0)
  return <label>{label}<textarea name={name} required minLength={10} maxLength={maxLength} rows={3} onChange={event => setCount(event.currentTarget.value.length)} /><span className="muted">{count}/{maxLength} characters · at least 10. Use a brief factual note. Don’t include passwords, codes or sensitive document contents.</span></label>
}
export function RecordForm({ entity, record, businessId }: { entity: Entity; record?: RecordItem; businessId?: string }) {
  return <CommandForm endpoint="save" destination={id => recordPath(entity, id)} payload={form => ({ entity, id: record?.id || null, version: record?.version || 0, reason: form.get("reason"), data: entity === "client" ? { name: form.get("name"), email: form.get("email"), phone: form.get("phone") } : entity === "business" ? { name: form.get("name"), website: form.get("website") } : { name: form.get("name"), country: form.get("country"), profileUrl: form.get("profileUrl"), businessId: record?.businessId || businessId } })}>
    <label>{entity === "client" ? "Full name" : entity === "business" ? "Business name" : "Location name (optional)"}<input name="name" required={entity !== "location"} maxLength={200} defaultValue={record?.name || ""} /></label>
    {entity === "client" && <><label>Email address<input name="email" type="email" required maxLength={254} defaultValue={record?.email || ""} /></label><label>Phone number (optional)<input name="phone" type="tel" maxLength={50} defaultValue={record?.phone || ""} /></label><p className="muted">Changing a contact detail removes its verification. Changing an email also puts verified business relationships back into review. {ADMIN_RECENT_SIGN_IN_MESSAGE}</p></>}
    {entity === "business" && <label>Website (optional)<input name="website" type="url" maxLength={2048} defaultValue={record?.website || ""} /></label>}
    {entity === "location" && <><label>Country<input name="country" required maxLength={100} defaultValue={record?.country || ""} /></label><label>Google Business Profile URL (optional)<input name="profileUrl" type="url" maxLength={2048} defaultValue={record?.profileUrl || ""} /></label><p className="muted">This location stays linked to its business so existing case and monitoring records keep their meaning.</p></>}
    <Reason />
  </CommandForm>
}
export function VerifyContactForm({ record }: { record: RecordItem }) {
  return <CommandForm endpoint="verify" payload={form => ({ customerId: record.id, version: record.version, channel: form.get("channel"), evidence: form.get("evidence") })}>
    <p>Record a contact check you have already completed. This does not send a message or give the customer portal access.</p>
    <label>Contact checked<select name="channel"><option value="email">Email: {record.email}</option>{record.phone && <option value="phone">Phone: {record.phone}</option>}</select></label>
    <Reason name="evidence" label="How did you confirm this contact? Include the date and evidence reference." />
    <label className="checkbox"><input type="checkbox" required />I checked that the customer controls this contact method.</label>
    <p className="muted">{ADMIN_RECENT_SIGN_IN_MESSAGE}</p>
  </CommandForm>
}
export function MembershipForm({
  customerId,
  businessId,
  membership,
  submitLabel = "Save",
  journey = false,
}: {
  customerId: string
  businessId: string
  membership?: Membership
  submitLabel?: string
  journey?: boolean
}) {
  return <CommandForm endpoint="membership" submitLabel={submitLabel} payload={form => ({ customerId, businessId, version: membership?.version || 0, status: form.get("status"), evidence: form.get("evidence") })}>
    <label>Relationship status<select name="status" defaultValue={membership?.status || "pending"}><option value="pending">Awaiting authority check</option><option value="verified">Authority verified</option><option value="revoked">Access withdrawn</option></select></label>
    <Reason name="evidence" label="Reason and evidence for this relationship" />
    <label className="checkbox"><input type="checkbox" required />I checked that this customer may represent this business, and I have evidence for this status.</label>
    <p className="muted">{journey
      ? <>{ADMIN_RECENT_SIGN_IN_MESSAGE} It does not ask the customer to confirm an email that is already verified, and it does not send the quotation or take a payment.</>
      : <>Authority verification requires a verified email or phone. {ADMIN_RECENT_SIGN_IN_MESSAGE} A submitted enquiry, a matched name, or preliminary screening is not proof of authority.</>}</p>
  </CommandForm>
}
