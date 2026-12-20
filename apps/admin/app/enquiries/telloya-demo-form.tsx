"use client"
import { operatingLocationPrefill } from "@/lib/enquiries/telloya-presentation"
import { CommandForm } from "../records/forms"

export type TelloyaDemoHandoffPrefill = {
  businessName: string
  locationHint: string
  country: string
  representativeName: string
  contactVerified: boolean
  emailVerified: boolean
  /** When the demo is already COMPLETED but demo attestation was never recorded. */
  needsAttestation?: boolean
}

function OfferDetailsFields({ pref }: { pref: TelloyaDemoHandoffPrefill }) {
  const contactLabel = pref.contactVerified
    ? (pref.emailVerified ? "Customer email is verified." : "Customer phone is verified.")
    : "Customer email/phone is not verified yet. Offer email will include Customer Portal access; mailbox proof happens at sign-in."

  return <fieldset>
    <legend>Offer details confirmed at demo completion</legend>
    <p className="muted">Business from the enquiry: {pref.businessName || "Not recorded"}</p>
    <label>Primary operating location<input name="locationName" required maxLength={200} defaultValue={operatingLocationPrefill(pref.locationHint, pref.businessName)} /></label>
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
  const pref = handoff ?? {
    businessName: "",
    locationHint: "",
    country: "United Kingdom",
    representativeName: "",
    contactVerified: false,
    emailVerified: false,
    needsAttestation: false,
  }

  const formKey = `demo-${status}-${version}`

  if (status === "COMPLETED") {
    if (!pref.needsAttestation) return null
    return <CommandForm
      key={formKey}
      resetKey={formKey}
      endpoint="demo"
      actionUrl="/api/enquiries/demo"
      submitLabel="Confirm offer details from completed demo"
      payload={form => ({
        enquiryId,
        expectedVersion: version,
        status: "COMPLETED",
        attestationOnly: true,
        at: new Date().toISOString(),
        timezone: form.get("timezone") || timezone || "Europe/London",
        note: form.get("note") || "Offer details confirmed after completed demonstration.",
        locationName: form.get("locationName"),
        country: form.get("country"),
        representativeName: form.get("representativeName"),
        representativeRole: form.get("representativeRole"),
        authorityAttested: form.get("authorityAttested") === "on",
        authorityEvidence: form.get("authorityEvidence"),
      })}
    >
      <p>This demonstration is already completed. Record authority and operating location once so Approve &amp; Send can proceed. This does not rebook or repeat the demonstration.</p>
      <label className="sr-only">Time zone<input name="timezone" defaultValue={timezone || "Europe/London"} /></label>
      <OfferDetailsFields pref={pref} />
    </CommandForm>
  }

  const next = status === "NOT_BOOKED" ? "BOOKED" : "COMPLETED"
  if (next === "BOOKED") {
    return <CommandForm
      key={formKey}
      resetKey={formKey}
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

  return <CommandForm
    key={formKey}
    resetKey={formKey}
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
    <p>Record that the offline demonstration finished, and confirm the business facts reused for the personalised offer. Completing a demo does not by itself verify mailbox ownership, take payment, or start a receptionist.</p>
    <label>Completed at (UTC)<input name="at" type="datetime-local" required /></label>
    <label>Time zone<input name="timezone" required maxLength={80} defaultValue={timezone || "Europe/London"} /></label>
    <label>Note<textarea name="note" maxLength={500} rows={2} /></label>
    <OfferDetailsFields pref={pref} />
  </CommandForm>
}
