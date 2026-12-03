import { notFound } from "next/navigation"
import {
  defaultWeeklyHours,
  emptyQuestionnaireAnswers,
  suggestedGreeting,
  type QuestionnaireStep,
} from "@/lib/portal/onboarding/questionnaire-types"
import { QuestionnaireForm } from "../../[reference]/questionnaire/questionnaire-form"

export const metadata = { title: "Setup questionnaire visual" }

export default async function QuestionnaireVisualPage({
  searchParams,
}: {
  searchParams?: Promise<{ step?: string }>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const params = searchParams ? await searchParams : {}
  const step = (
    params.step === "hours"
    || params.step === "receptionist"
    || params.step === "calls"
    || params.step === "notifications"
    || params.step === "review"
      ? params.step
      : "business"
  ) as QuestionnaireStep

  const answers = emptyQuestionnaireAnswers()
  answers.business.tradingName = "ABC Plumbing"
  answers.business.customerFacingName = "ABC Plumbing"
  answers.business.description = "Local plumbing for homes and small businesses."
  answers.business.servicesProvided = "Emergency repairs, boiler servicing, bathroom installs."
  answers.business.areasCovered = "North London and surrounding areas."
  answers.hours.timezone = "Europe/London"
  answers.hours.openingHours = defaultWeeklyHours()
  answers.receptionist.voicePresentation = "no_preference"
  answers.receptionist.spokenLanguage = "en-GB"
  answers.receptionist.personality = "professional"
  answers.receptionist.greeting = suggestedGreeting("ABC Plumbing")
  answers.calls.enquiryDetails = ["Caller name", "Telephone number", "Reason for calling", "Preferred callback time"]
  answers.notifications.primaryRecipientName = "Alex Customer"
  answers.notifications.primaryRecipientEmail = "alex@example.com"

  return (
    <QuestionnaireForm
      reference="VC-26-W6WUPJ"
      businessName="ABC Plumbing"
      product="Telloya"
      prepopulate={{
        tradingName: "ABC Plumbing",
        contactName: "Alex Customer",
        contactEmail: "alex@example.com",
        contactPhone: null,
        locations: [
          { locationId: "a033a000-0000-4000-8000-000000000024", locationName: "Main depot" },
          { locationId: "a033a000-0000-4000-8000-000000000025", locationName: "Showroom" },
        ],
        timezoneHint: "Europe/London",
      }}
      initialAnswers={answers}
      initialUncertainty={{}}
      initialStep={step}
      recordVersion={1}
      draftStatus="draft"
      submittedAt={null}
    />
  )
}
