import { notFound } from "next/navigation"
import { defaultWeeklyHours, suggestedQuestionnaireAnswers } from "@/lib/portal/onboarding/questionnaire-types"
import { PreferenceReviewPage } from "../../[reference]/preferences/preference-review-page"

export const metadata = { title: "Preference review visual" }

export default async function PreferenceReviewVisualPage({
  searchParams,
}: {
  searchParams?: Promise<{ state?: string }>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const params = searchParams ? await searchParams : {}
  const state = params.state === "confirmed" || params.state === "change_requested" || params.state === "preparing"
    ? params.state
    : "ready_for_review"
  const baseline = suggestedQuestionnaireAnswers({
    tradingName: "ABC Plumbing",
    contactName: "Alex Customer",
    contactEmail: "alex@example.com",
    contactPhone: null,
    locations: [
      { locationId: "a033a000-0000-4000-8000-000000000024", locationName: "Main depot" },
      { locationId: "a033a000-0000-4000-8000-000000000025", locationName: "Showroom" },
    ],
    timezoneHint: "Europe/London",
  })
  const answers = {
    ...baseline,
    business: {
      ...baseline.business,
      description: "Local plumbing for homes and small businesses.",
      servicesProvided: "Emergency repairs, boiler servicing, bathroom installs.",
      areasCovered: "North London and surrounding areas.",
      faqs: [
        { question: "Do you cover evenings?", answer: "Yes, until 8pm on weekdays." },
        { question: "Do you do gas work?", answer: "Yes — our engineers are Gas Safe registered." },
      ],
    },
    hours: {
      ...baseline.hours,
      openingHours: defaultWeeklyHours(),
      holidayNotes: "Closed on bank holidays.",
      exceptionalHours: "Open 10:00–14:00 on 24 December.",
      callbackWindows: [
        { day: "mon" as const, starts: "09:00", ends: "17:00" },
        { day: "tue" as const, starts: "09:00", ends: "17:00" },
        { day: "wed" as const, starts: "09:00", ends: "17:00" },
        { day: "thu" as const, starts: "09:00", ends: "17:00" },
        { day: "fri" as const, starts: "09:00", ends: "17:00" },
      ],
    },
    receptionist: { ...baseline.receptionist, personality: "professional" as const, receptionistName: "Maya" },
    calls: { ...baseline.calls, newEnquiries: "capture_details_and_message" },
  }
  return (
    <PreferenceReviewPage
      reference="VC-26-W6WUPJ"
      businessName="ABC Plumbing"
      product="Telloya"
      customerState={state === "confirmed" ? "preparing_receptionist" : state}
      review={{
        status: state === "preparing" ? "preparing" : state === "confirmed" ? "confirmed" : state,
        reviewVersion: 1,
        recordVersion: 2,
        answers: state === "preparing" ? null : answers,
        uncertainty: {},
        locationOverrides: state === "preparing" ? [] : [{
          locationId: "a033a000-0000-4000-8000-000000000025",
          locationName: "Showroom",
          hours: {
            timezone: "Europe/London",
            holidayNotes: "Showroom closed bank holidays.",
            callbackWindows: [{ day: "sat" as const, starts: "10:00", ends: "12:00" }],
          },
        }],
        outstandingInformation: state === "preparing" ? null : "Confirm the bank-holiday cover for the showroom.",
        agreedNextActions: null,
        publishedAt: "2026-12-04T10:00:00.000Z",
        confirmedAt: state === "confirmed" ? "2026-12-04T12:00:00.000Z" : null,
      }}
      openChangeRequest={state === "change_requested" ? {
        reviewVersion: 1,
        notes: "Please use a calmer greeting on the showroom line.",
        createdAt: "2026-12-04T11:00:00.000Z",
      } : null}
    />
  )
}
