import type { EnquiryPayload } from "@/lib/enquiries/model"
import {
  humanPlanLabel,
  humanSpeakingStyle,
  humanVoicePreference,
} from "@/lib/enquiries/telloya-presentation"
import { TelloyaConnectionDiscussion } from "./telloya-connection-discussion"

function provided(value: string | number | undefined | null) {
  if (value === undefined || value === null) return ""
  return String(value).trim()
}

function Row({ label, value, note }: { label: string; value: string; note?: string }) {
  return <>
    <dt>{label}</dt>
    <dd>{value}{note && <span className="muted"> {note}</span>}</dd>
  </>
}

export function TelloyaEnquiryInterest({
  payload,
  enquiryRef,
  enquiryId,
  version,
}: {
  payload: EnquiryPayload
  enquiryRef: string | null
  enquiryId?: string
  version?: number
}) {
  if (payload.source !== "telloya") return null
  const plan = provided(payload.planTier).toLowerCase()
  const planLabel = humanPlanLabel(payload.planTier)
  const guardCount = typeof payload.guardLocationCount === "number" ? payload.guardLocationCount : null
  const personalisedDemo = payload.requestIntent === "personalised-demo"
  const voice = humanVoicePreference(payload.voicePreference)
  const speakingStyle = humanSpeakingStyle(payload.speakingStyle)

  return <section className="panel enquiry-requirements" aria-labelledby="telloya-interest-title">
    <h2 id="telloya-interest-title">Customer requirements</h2>
    <p>These details are what the customer asked for. They do not approve an offer, take payment, start Stripe, activate a live agent, or start Guard monitoring.</p>

    <h3>Request and plan interest</h3>
    <dl>
      <Row label="Enquiry reference" value={enquiryRef || "Not recorded"} />
      <Row
        label="Request"
        value={personalisedDemo ? "Personalised live demonstration" : "Telloya enquiry"}
        note={personalisedDemo
          ? "The customer asked for a personalised demonstration. This is not a confirmed booking and it does not provision an agent."
          : "No personalised-demonstration request was recorded."}
      />
      <Row label="Selected plan" value={planLabel} note={plan ? "Customer interest only. This is not an approved offer and it is not a subscription." : "No plan was selected. This is not an approved offer and it is not a subscription."} />
      <Row
        label="Product field"
        value={payload.product === "complete"
          ? "Legacy Complete interest"
          : payload.product === "telloya"
            ? "Telloya"
            : provided(payload.product) || "Not recorded"}
        note={payload.product === "complete"
          ? "Historical product interest. This is not a recorded purchase."
          : "Guard interest does not change this into the Complete bundle."}
      />
      <Row
        label="Relaunch Guard interest"
        value={payload.guardInterested
          ? `Yes${guardCount ? `, ${guardCount} location${guardCount === 1 ? "" : "s"} requested` : ""}`
          : "No Guard interest recorded"}
        note="This is not a Guard purchase. Admin confirms the paid location count when preparing the offer."
      />
      <Row
        label="Additional minutes"
        value={payload.overageInterested
          ? `Interested${payload.overageMonthlyCapGbp ? `, proposed cap £${payload.overageMonthlyCapGbp} per month` : ""}`
          : "No overage interest recorded"}
        note="A proposed cap does not authorise overage billing."
      />
      <Row label="Privacy acknowledgement" value={payload.privacyAccepted ? "Acknowledged" : "Not acknowledged"} note="Required before the enquiry can be stored." />
    </dl>

    <h3>Connection</h3>
    <p className="muted">Three separate records. Customer preference, the discussion outcome, and the paid add-on in the commercial offer are not the same thing.</p>
    <dl>
      <Row
        label="Customer's requested connection preference"
        value={payload.connectionPreference === "managed"
          ? "Dedicated business number"
          : payload.connectionPreference === "existing"
            ? "Keep existing telephone number"
            : payload.connectionPreference === "unsure"
              ? "Not sure — help me choose"
              : "Not recorded"}
        note="Customer enquiry preference only. This is not acceptance and it is not a charge."
      />
      <Row
        label="Call forwarding support"
        value={payload.forwardingSupport === "no"
          ? "No, or problems experienced"
          : payload.forwardingSupport === "yes"
            ? "Yes"
            : payload.forwardingSupport === "unsure"
              ? "Not sure"
              : "Not recorded"}
        note={payload.forwardingSupport === "no"
          ? "Managed Business Number may be a suitable alternative. Do not select the paid add-on automatically."
          : "Does not change the commercial offer until Admin selects a connection method."}
      />
      <Row
        label="Connection method agreed during discussion"
        value={payload.agreedConnectionMethod === "managed_business_number"
          ? "Managed Business Number discussed"
          : payload.agreedConnectionMethod === "existing_forwarding"
            ? "Existing number discussed"
            : "Not yet agreed"}
        note="Separate from the customer's enquiry preference and from the commercial offer selection."
      />
      <Row
        label="Paid add-on selected in the commercial offer"
        value="Selected only when Admin includes Managed Business Number in the offer"
        note="Saving the discussion record or the customer's interest does not add £9.99 to the offer."
      />
    </dl>
    {enquiryId && version != null ? (
      <TelloyaConnectionDiscussion
        enquiryId={enquiryId}
        version={version}
        current={payload.agreedConnectionMethod}
      />
    ) : null}

    {plan === "custom" && <>
      <h3>Custom quotation</h3>
      <dl>
        <Row label="Quotation minutes" value={provided(payload.customMonthlyMinutes) || "Not recorded"} note="Required for a Custom quotation." />
        <Row label="Quotation calls" value={provided(payload.customMonthlyCalls) || "Not provided"} note="Optional." />
        <Row label="Quotation phone numbers" value={provided(payload.customPhoneNumbers) || "Not recorded"} note="Required for a Custom quotation." />
        <Row label="Quotation locations" value={provided(payload.customLocations) || "Not recorded"} note="Required for a Custom quotation." />
        <Row label="Quotation languages" value={provided(payload.customLanguages) || "Not provided"} note="Optional." />
        <Row label="Quotation notes" value={provided(payload.customRequirements) || "Not provided"} note="Optional." />
      </dl>
    </>}

    <h3>Voice and language</h3>
    <dl>
      <Row label="Preferred voice" value={voice || "Not provided"} note="Optional." />
      <Row label="Preferred accent" value={provided(payload.voiceAccent) || "Not provided"} note="Optional." />
      <Row label="Primary language" value={provided(payload.primaryLanguage) || "Not provided"} note="Optional." />
      <Row label="Speaking style" value={speakingStyle || "Not provided"} note="Optional." />
      <Row label="Additional languages" value={provided(payload.additionalLanguages) || "Not provided"} note="Optional." />
    </dl>

    <h3>Demonstration requirements</h3>
    <dl>
      <Row
        label="Receptionist questions"
        value={provided(payload.receptionistQuestions) || "Not provided"}
        note="Optional. This does not book a demonstration or provision an agent."
      />
      <Row label="Current phone setup" value={provided(payload.phoneSetup) || "Not provided"} note="Optional." />
      <Row label="Missed-call requirements" value={provided(payload.missedCallProblem) || "Not provided"} note="Optional." />
      <Row label="Best contact time" value={provided(payload.contactPreference) || "Not provided"} note="Optional." />
    </dl>
  </section>
}
