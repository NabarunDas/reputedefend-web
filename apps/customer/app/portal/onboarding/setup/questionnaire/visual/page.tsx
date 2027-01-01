import { notFound } from "next/navigation"
import {
  defaultWeeklyHours,
  suggestedQuestionnaireAnswers,
  type QuestionnaireStep,
} from "@/lib/portal/onboarding/questionnaire-types"
import { QuestionnaireForm } from "../../[reference]/questionnaire/questionnaire-form"

export async function generateMetadata({
  searchParams,
}: {
  searchParams?: Promise<{ status?: string }>
}) {
  const params = searchParams ? await searchParams : {}
  return { title: params.status === "submitted" ? "Your setup details" : "Setup questionnaire visual" }
}

export default async function QuestionnaireVisualPage({
  searchParams,
}: {
  searchParams?: Promise<{ step?: string; status?: string; consultation?: string; assistance?: string }>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const params = searchParams ? await searchParams : {}
  const submitted = params.status === "submitted"
  const consultationComplete = params.consultation === "completed"
  const assistanceOpen = params.assistance === "open"
  const step = (
    params.step === "hours"
    || params.step === "receptionist"
    || params.step === "calls"
    || params.step === "notifications"
    || params.step === "review"
      ? params.step
      : "business"
  ) as QuestionnaireStep

  const prepopulate = {
    tradingName: "ABC Plumbing",
    contactName: "Alex Customer",
    contactEmail: "alex@example.com",
    contactPhone: null,
    locations: [
      { locationId: "a033a000-0000-4000-8000-000000000024", locationName: "Main depot" },
      { locationId: "a033a000-0000-4000-8000-000000000025", locationName: "Showroom" },
    ],
    timezoneHint: "Europe/London",
  }
  const baseline = suggestedQuestionnaireAnswers(prepopulate)
  const answers = {
    ...baseline,
    business: {
      ...baseline.business,
      description: "Local plumbing for homes and small businesses.",
      servicesProvided: "Emergency repairs, boiler servicing, bathroom installs.",
      areasCovered: "North London and surrounding areas.",
    },
    hours: {
      ...baseline.hours,
      openingHours: defaultWeeklyHours(),
      holidayNotes: "Closed on bank holidays.",
      exceptionalHours: "Open 10:00–14:00 on 24 December.",
    },
    receptionist: {
      ...baseline.receptionist,
      personality: "professional" as const,
    },
    calls: {
      ...baseline.calls,
      newEnquiries: "capture_details_and_message",
      specialInstructions: "Always confirm the postcode before offering a visit window.",
    },
  }

  return (
    <QuestionnaireForm
      reference="VC-26-W6WUPJ"
      businessName="ABC Plumbing"
      product="Telloya"
      prepopulate={prepopulate}
      initialAnswers={answers}
      baselineAnswers={baseline}
      initialUncertainty={{ "receptionist.accent": true }}
      initialStep={step}
      recordVersion={1}
      draftStatus={submitted ? "submitted" : "draft"}
      submittedAt={submitted ? "2026-12-04T12:00:00.000Z" : null}
      consultation={consultationComplete ? {
        status: "completed",
        arrangedAt: "2026-12-05T10:30:00.000Z",
        arrangedTimezone: "Europe/London",
        contactMethod: "video",
        meetingDetails: null,
        customerNotes: null,
        completedAt: "2026-12-05T11:15:00.000Z",
      } : null}
      initialAssistance={assistanceOpen ? {
        status: "open",
        contactMethod: "either",
        preferredDays: ["tue"],
        preferredTimeWindow: "mornings",
        timezone: "Europe/London",
        notes: null,
        updatedAt: "2026-12-04T13:00:00.000Z",
        recordVersion: 2,
      } : null}
    />
  )
}
