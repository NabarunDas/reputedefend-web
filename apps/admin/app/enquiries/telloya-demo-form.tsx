"use client"
import { CommandForm } from "../records/forms"

export type TelloyaDemoHandoffPrefill = {
  businessName: string
  locationHint: string
  country: string
  representativeName: string
  contactVerified: boolean
  emailVerified: boolean
}

export function TelloyaDemoForm({
  enquiryId,
  version,
  status,
  timezone,
  handoff,
}: {
  enquiryId: string
  version: number
  status: "NOT_BOOKED" | "BOOKED" | "COMPLETED"
  timezone: string
  handoff?: TelloyaDemoHandoffPrefill
}) {
  if (status === "COMPLETED") return null
  const next = status === "NOT_BOOKED" ? "BOOKED" : "COMPLETED"
  if (next === "BOOKED") {
    return <CommandForm
      endpoint="demo"
      actionUrl="/api/enquiries/demo"
      submitLabel="Mark demo booked"
      payload={form => {
        const at = form.get("at")
        return {
          enquiryId,
          expectedVersion: version,
          status: next,
          at: typeof at === "string" && at ? new Date(`${at}:00Z`).toISOString() : null,
          timezone: form.get("timezone"),
          note: form.get("note"),
        }
      }}
    >
      <p>This records an offline demonstration. It does not book, place, or provision a Retell demonstration.</p>
      <label>Time (UTC)<input name="at" type="datetime-local" required /></label>
      <label>Time zone<input name="timezone" required maxLength={80} defaultValue={timezone || "Europe/London"} /></label>
      <label>Note<textarea name="note" maxLength={500} rows={2} /></label>
    </CommandForm>
  }

  const pref = handoff ?? {
    businessName: "",
    locationHint: "",
    country: "United Kingdom",
    representativeName: "",
    contactVerified: false,
    emailVerified: false,
  }
  const contactLabel = pref.contactVerified
    ? (pref.emailVerified ? "Customer email is verified." : "Customer phone is verified.")
    : "Customer email/phone is not verified yet. Authority stays pending until contact proof exists."

  return <CommandForm
    endpoint="demo"
    actionUrl="/api/enquiries/demo"
    submitLabel="Complete demo & confirm offer details"
    payload={form => {
      const at = form.get("at")
      return {
        enquiryId,
        expectedVersion: version,
        status: "COMPLETED",
        at: typeof at === "string" && at ? new Date(`${at}:00Z`).toISOString() : null,
        timezone: form.get("timezone"),
        note: form.get("note"),
        locationName: form.get("locationName"),
        country: form.get("country"),
        representativeName: form.get("representativeName"),
        representativeRole: form.get("representativeRole"),
        authorityAttested: form.get("authorityAttested") === "on",
        authorityEvidence: form.get("authorityEvidence"),
      }
    }}
  >
    <p>Record that the offline demonstration finished, and confirm the business facts reused in the personalised offer workspace. Completing a demo does not verify ownership by itself, send email, take payment, or start a receptionist.</p>
    <label>Completed at (UTC)<input name="at" type="datetime-local" required /></label>
    <label>Time zone<input name="timezone" required maxLength={80} defaultValue={timezone || "Europe/London"} /></label>
    <label>Note<textarea name="note" maxLength={500} rows={2} /></label>
    <fieldset>
      <legend>Offer details confirmed at demo completion</legend>
      <p className="muted">Business from the enquiry: {pref.businessName || "Not recorded"}</p>
      <label>Primary operating location<input name="locationName" required maxLength={200} defaultValue={pref.locationHint || pref.businessName || "Primary location"} /></label>
      <label>Country<input name="country" required maxLength={100} defaultValue={pref.country || "United Kingdom"} /></label>
      <label>Representative name<input name="representativeName" required maxLength={200} defaultValue={pref.representativeName} /></label>
      <label>Representative role<input name="representativeRole" required maxLength={120} placeholder="e.g. Owner, Director" /></label>
      <p className="muted" role="status">{contactLabel}</p>
      <label>
        <input name="authorityAttested" type="checkbox" />
        {" "}I attest this representative has authority to accept a commercial offer for this business
      </label>
      <label>Authority evidence<textarea name="authorityEvidence" maxLength={1000} rows={2} placeholder="What was confirmed during the demonstration (required when attesting)." /></label>
      <p className="muted">Relaunch Guard stays unticked until you choose Guard locations in the offer workspace. Enquiry Guard interest is not a chargeable selection.</p>
    </fieldset>
  </CommandForm>
}
