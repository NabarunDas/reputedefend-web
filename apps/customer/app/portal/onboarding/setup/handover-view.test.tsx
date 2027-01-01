// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import "@testing-library/jest-dom/vitest"
import type { HandoverSubscription } from "@/lib/portal/onboarding/handover"
import { SETUP_CONTACT_SUPPORT_HREF } from "@/lib/portal/onboarding/setup-centre"
import type { CommercialPaymentConfirmation } from "@/lib/portal/payments/commercial-confirmation"
import { HandoverView } from "./handover-view"

afterEach(cleanup)

const paid: HandoverSubscription = {
  reference: "VC-26-W6WUPJ",
  businessName: "ABC Plumbing",
  product: "Telloya",
  plan: null,
  locations: [
    { locationId: "a033a000-0000-4000-8000-000000000024", locationName: "Main depot" },
  ],
  guard: {
    included: false,
    status: "not_subscribed",
    quantity: 0,
    monitoringActive: false,
    assignment: "not_applicable",
    locations: [],
  },
  financialStatus: "verified",
  paymentScope: "initial_settlement",
  periodStart: "2026-11-01T00:00:00.000Z",
  periodEnd: "2026-12-01T00:00:00.000Z",
  operationalStatus: "not_started",
  customerDisplay: "Payment received — setup pending",
  message: "Your subscription payment has been confirmed. We're preparing your service and will guide you through the remaining setup steps.",
  paymentConfirmedAt: "2026-11-04T12:00:00.000Z",
  servicePreferences: null,
  serviceConfiguration: null,
  serviceAllocation: null,
  checklist: [
    { key: "payment", label: "Payment confirmed", state: "complete" },
    { key: "preferences", label: "Business and service preferences", state: "planned" },
    { key: "agent", label: "AI receptionist configuration", state: "planned" },
    { key: "number", label: "Telephone number and forwarding", state: "planned" },
    { key: "test", label: "AI receptionist test call", state: "planned" },
    { key: "activation", label: "Service activation", state: "planned" },
  ],
}

const confirmation: CommercialPaymentConfirmation = {
  status: "verified",
  offerRef: "VC-26-W6WUPJ",
  product: "Telloya",
  businessName: "ABC Plumbing",
  amountMinor: 4900,
  currency: "GBP",
  cadence: "MONTH",
  subscriptionState: "ACTIVE",
  checkoutMatched: true,
  paidAt: "2026-11-04T12:00:00.000Z",
  periodStart: "2026-11-01T00:00:00.000Z",
  periodEnd: "2026-12-01T00:00:00.000Z",
  transactionRef: "CM-26-ABCDEF",
  providerTransactionRef: "in_1ABC",
  receiptSelector: `cm-${"a".repeat(64)}`,
  setupEligible: true,
  paymentScope: "initial_settlement",
  message: "Payment confirmed.",
}

describe("premium Setup Centre", () => {
  it("shows the welcome hero, payment summary, honest CTAs, and evidence-based progress", () => {
    render(
      <HandoverView
        subscriptions={[paid]}
        confirmations={{ [paid.reference]: confirmation }}
        plans={{ [paid.reference]: { tier: "Basic" } }}
      />,
    )
    expect(screen.getByRole("heading", { level: 1, name: "Welcome" })).toBeTruthy()
    expect(screen.getByText("Welcome")).toBeTruthy()
    expect(screen.getByText(/The receptionist is not answering calls yet/i)).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Payment confirmed" })).toBeTruthy()
    expect(screen.getAllByText("ABC Plumbing").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Telloya Basic").length).toBeGreaterThan(0)
    expect(screen.getByText(/£49\.00/)).toBeTruthy()
    expect(screen.getByText("CM-26-ABCDEF")).toBeTruthy()
    expect(screen.getByRole("link", { name: "View receipt" })).toHaveAttribute(
      "href",
      `/portal/payments/commercial-receipt?selector=${confirmation.receiptSelector}&return=setup&product=telloya`,
    )
    expect(screen.getByRole("heading", { name: "Personalise your AI receptionist" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Start personalising" })).toHaveAttribute(
      "href",
      "/portal/onboarding/setup/VC-26-W6WUPJ/questionnaire",
    )
    expect(screen.getByRole("button", { name: "Help me set up" })).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Help me set up" })).toBeNull()
    expect(screen.getByText(/No technical knowledge needed/i)).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Your location" })).toBeNull()
    expect(document.body.textContent).not.toMatch(/next release|browser storage|SETUP-0/i)
    const journey = screen.getByRole("list", { name: "Telloya setup journey" })
    expect(journey.textContent).toContain("Tell us about your business")
    expect(journey.textContent).toContain("Next")
    expect(journey.textContent).toContain("Payment confirmed")
    expect(journey.textContent).toContain("Complete")
    expect(journey.textContent).toContain("Setup consultation")
    expect(document.body.textContent).not.toMatch(/Relaunch Guard is not included/)
    expect(document.body.textContent).not.toMatch(/cus_|evt_|Mark active|Provision now/)
    expect(screen.queryAllByRole("heading", { name: "Payment confirmed" })).toHaveLength(1)
  })

  it("uses a generic Telloya label when plan evidence is unavailable", () => {
    render(<HandoverView subscriptions={[paid]} confirmations={{ [paid.reference]: confirmation }} />)
    expect(screen.getAllByText("Telloya").length).toBeGreaterThan(0)
    expect(screen.queryByText("Telloya Basic")).toBeNull()
  })

  it("hides Guard noise on Telloya and shows Guard only when included", () => {
    render(<HandoverView subscriptions={[paid]} />)
    expect(screen.queryByRole("heading", { name: "Relaunch Guard" })).toBeNull()
    render(<HandoverView subscriptions={[{
      ...paid,
      product: "Complete",
      reference: "VC-26-HND2AB",
      guard: {
        included: true,
        status: "pending_setup",
        quantity: 1,
        monitoringActive: false,
        assignment: "pending_confirmation",
        locations: [],
      },
    }]} />)
    expect(screen.getByRole("heading", { name: "Relaunch Guard" })).toBeTruthy()
    expect(screen.getByText(/Location assignment is pending confirmation/i)).toBeTruthy()
  })

  it("does not describe an unpaid subscription as payment confirmed", () => {
    render(<HandoverView subscriptions={[{
      ...paid,
      financialStatus: "awaiting_payment",
      paymentScope: null,
      periodStart: null,
      periodEnd: null,
      customerDisplay: "Payment pending",
      message: null,
      paymentConfirmedAt: null,
      checklist: paid.checklist.map(step => step.key === "payment" ? { ...step, state: "planned" } : step),
    }]} />)
    expect(screen.getByRole("heading", { name: "Setup Centre" })).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Payment pending" })).toBeTruthy()
    expect(screen.queryByText("Payment is confirmed. One next step is shown below. The receptionist is not answering calls yet.")).toBeNull()
    expect(screen.queryByRole("button", { name: "Start personalising" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Start personalising" })).toBeNull()
    expect(screen.getByText("We are still confirming your payment.").closest("li")?.textContent).toContain("Next")
  })

  it("keeps setup in progress distinct from activation and shows continue CTA", () => {
    render(<HandoverView subscriptions={[{
      ...paid,
      operationalStatus: "setup_started",
      customerDisplay: "Setup in progress",
      servicePreferences: {
        state: "partial",
        confirmedCount: 0,
        locationCount: 1,
        locations: [{
          locationId: paid.locations[0].locationId,
          locationName: "Main depot",
          status: "needed",
          timezone: null,
          hoursSummary: null,
          greeting: null,
          callbackInstructions: null,
          spokenLanguage: null,
          additionalLanguages: [],
          voicePresentation: null,
          accent: null,
          customerConfirmedAt: null,
          recordedBy: null,
          note: null,
        }],
      },
    }]} confirmations={{ [paid.reference]: confirmation }} plans={{ [paid.reference]: { tier: "Growth" } }} />)
    expect(screen.getByText(/Setup is underway/i)).toBeTruthy()
    expect(screen.getAllByText("Telloya Growth").length).toBeGreaterThan(0)
    expect(screen.getByRole("link", { name: "Continue your setup" })).toHaveAttribute(
      "href",
      "/portal/onboarding/setup/VC-26-W6WUPJ/questionnaire",
    )
    expect(screen.getByRole("button", { name: "Help me set up" })).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/Service active|Open dashboard|Mark active/)
    expect(document.body.textContent).toMatch(/does not turn the receptionist on/i)
    expect(document.body.textContent).not.toMatch(/Your receptionist is answering calls/)
  })

  it("presents multi-location progress without repeating business headings", () => {
    render(<HandoverView subscriptions={[{
      ...paid,
      locations: [
        paid.locations[0],
        { locationId: "a033a000-0000-4000-8000-000000000025", locationName: "Showroom" },
      ],
      servicePreferences: {
        state: "partial",
        confirmedCount: 1,
        locationCount: 2,
        locations: [
          {
            locationId: paid.locations[0].locationId,
            locationName: "Main depot",
            status: "recorded",
            timezone: "Europe/London",
            hoursSummary: "Monday 09:00–17:30",
            greeting: "Thank you for calling.",
            callbackInstructions: "Offer a callback on Monday morning.",
            spokenLanguage: "en-GB",
            additionalLanguages: [],
            voicePresentation: "No preference",
            accent: "British",
            customerConfirmedAt: "2026-11-04T15:00:00.000Z",
            recordedBy: "Your setup team",
            note: "Recorded by your setup team from your confirmation.",
          },
          {
            locationId: "a033a000-0000-4000-8000-000000000025",
            locationName: "Showroom",
            status: "needed",
            timezone: null,
            hoursSummary: null,
            greeting: null,
            callbackInstructions: null,
            spokenLanguage: null,
            additionalLanguages: [],
            voicePresentation: null,
            accent: null,
            customerConfirmedAt: null,
            recordedBy: null,
            note: null,
          },
        ],
      },
    }]} />)
    expect(screen.getByRole("heading", { name: "Your locations" })).toBeTruthy()
    expect(screen.getByText("Main depot")).toBeTruthy()
    expect(screen.getByText("Showroom")).toBeTruthy()
    expect(screen.getAllByRole("heading", { level: 1, name: "Welcome" })).toHaveLength(1)
  })

  it("keeps the answering number off the setup home until the connection page", () => {
    const notice = "Do not enable call forwarding yet. Your receptionist is still being prepared and tested."
    const instruction = `1. Keep +441632960441 for your telephone provider. 2. ${notice}`
    render(<HandoverView subscriptions={[{
      ...paid,
      operationalStatus: "setup_started",
      serviceForwarding: {
        state: "shared",
        sharedCount: 1,
        locationCount: 1,
        locations: [{
          locationId: paid.locations[0].locationId,
          locationName: "Main depot",
          status: "shared",
          e164: "+441632960441",
          forwardingMode: "UNANSWERED",
          forwardingLabel: "Unanswered calls",
          carrierKnown: false,
          carrierName: null,
          instruction,
          instructionVersion: 1,
          notice,
        }],
      },
    }]} />)
    expect(screen.queryByRole("heading", { name: "Telephone setup" })).toBeNull()
    expect(screen.queryByText("+441632960441")).toBeNull()
    expect(document.body.textContent).toMatch(/Nothing to do yet/)
    expect(document.body.textContent).not.toMatch(/Your receptionist is answering calls|Service activated/)
  })

  it("shows review CTA when questionnaire answers are submitted for consultation", () => {
    render(
      <HandoverView
        subscriptions={[paid]}
        confirmations={{ [paid.reference]: confirmation }}
        plans={{ [paid.reference]: { tier: "Basic" } }}
        questionnaires={{ [paid.reference]: { state: "submitted" } }}
      />,
    )
    expect(screen.getByRole("link", { name: "Review your answers" })).toHaveAttribute(
      "href",
      "/portal/onboarding/setup/VC-26-W6WUPJ/questionnaire",
    )
    const journey = screen.getByRole("list", { name: "Telloya setup journey" })
    expect(journey.textContent).toMatch(/Tell us about your business[\s\S]*Complete/)
    expect(journey.textContent).toMatch(/Setup consultation[\s\S]*(Waiting for Telloya|Awaiting your setup consultation)/i)
    expect(screen.getByRole("heading", { name: "Your submitted setup details" })).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/We.ll finalise everything together/i)
    expect(document.body.textContent).toMatch(/does not book an appointment/i)
    expect(screen.getByRole("button", { name: "Help me set up" })).toBeTruthy()
  })

  it("opens the in-portal assistance panel instead of only linking to external contact", () => {
    render(
      <HandoverView
        subscriptions={[paid]}
        confirmations={{ [paid.reference]: confirmation }}
        plans={{ [paid.reference]: { tier: "Basic" } }}
        contacts={{
          [paid.reference]: {
            contactName: "Alex Customer",
            contactEmail: "alex@example.com",
            contactPhone: "+441632960001",
            timezoneHint: "Europe/London",
          },
        }}
      />,
    )
    fireEvent.click(screen.getByRole("button", { name: "Help me set up" }))
    expect(screen.getByRole("heading", { name: "Request setup help" })).toBeTruthy()
    expect(screen.getByText("Alex Customer")).toBeTruthy()
    expect(screen.getByText("alex@example.com")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Send help request" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Contact ProfileRelaunch" })).toHaveAttribute(
      "href",
      SETUP_CONTACT_SUPPORT_HREF,
    )
    expect(document.body.textContent).not.toMatch(/invent available times|booked for you/i)
  })

  it("shows arranged consultation appointment details only when arranged", () => {
    render(
      <HandoverView
        subscriptions={[paid]}
        confirmations={{ [paid.reference]: confirmation }}
        plans={{ [paid.reference]: { tier: "Basic" } }}
        questionnaires={{ [paid.reference]: { state: "submitted" } }}
        assistanceEvidence={{
          [paid.reference]: {
            assistance: null,
            consultation: {
              status: "arranged",
              arrangedAt: "2026-12-10T10:00:00.000Z",
              arrangedTimezone: "Europe/London",
              contactMethod: "telephone",
              meetingDetails: "We will call your verified number",
              customerNotes: null,
              completedAt: null,
            },
          },
        }}
      />,
    )
    expect(screen.getByRole("heading", { name: "Your consultation appointment" })).toBeTruthy()
    expect(screen.getByText(/We will call your verified number/i)).toBeTruthy()
    expect(screen.getByText("Telephone")).toBeTruthy()
  })

  it("routes active service to the workspace without implying onboarding is still required", () => {
    render(<HandoverView subscriptions={[{
      ...paid,
      operationalStatus: "active",
      customerDisplay: "Service active",
      checklist: paid.checklist.map(step => ({ ...step, state: "complete" as const })),
    }]} confirmations={{ [paid.reference]: confirmation }} plans={{ [paid.reference]: { tier: "Pro" } }} />)
    expect(screen.getByText(/Your Telloya service is active/i)).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Payment confirmed" })).toBeTruthy()
    expect(screen.getAllByText("Telloya Pro").length).toBeGreaterThan(0)
    expect(screen.getByText("Testing and activation").closest("li")?.textContent).toContain("Complete")
    expect(screen.queryByRole("heading", { name: "Personalise your AI receptionist" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Start personalising" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Start personalising" })).toBeNull()
    expect(screen.getByRole("heading", { name: "Your Telloya workspace" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Open your Telloya workspace" })).toHaveAttribute("href", "/portal/telloya")
    expect(screen.getByText("Tell us about your business").closest("li")?.textContent).toContain("Complete")
    expect(screen.getByText("Business preferences").closest("p")?.textContent).toMatch(/Next/)
    expect(screen.getByText("Business preferences").closest("p")?.textContent).not.toMatch(/Upcoming/)
    expect(screen.getByText("Setup consultation").closest("li")?.textContent).toMatch(/when that record is available/i)
    expect(screen.getByText("Preview and approve").closest("li")?.textContent).toMatch(/when that record is available/i)
    expect(screen.queryByRole("heading", { name: "Telephone setup help" })).toBeNull()
  })

  it("keeps dashboard access for a previously activated suspended service without calling it active", () => {
    render(<HandoverView subscriptions={[{
      ...paid,
      operationalStatus: "suspended",
      customerDisplay: "Service suspended",
      checklist: paid.checklist.map(step => ({ ...step, state: "complete" as const })),
    }]} confirmations={{ [paid.reference]: confirmation }} plans={{ [paid.reference]: { tier: "Pro" } }} />)
    expect(screen.queryByText(/Your Telloya service is active/i)).toBeNull()
    expect(screen.getByRole("heading", { name: "Your setup and connection history" })).toBeTruthy()
    expect(screen.getByText(/Your service is suspended. You can contact us for help/i)).toBeTruthy()
    expect(screen.queryByText(/review your submitted setup details/i)).toBeNull()
    expect(screen.getByRole("heading", { name: "Your Telloya workspace" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Open your Telloya workspace" })).toHaveAttribute("href", "/portal/telloya")
    expect(screen.getByText("Testing and activation").closest("li")?.textContent).toContain("Complete")
    expect(screen.getByText("Testing and activation").closest("li")?.textContent).not.toMatch(/Your service is active/)
    expect(screen.queryByRole("heading", { name: "Personalise your AI receptionist" })).toBeNull()
  })

  it("does not present incomplete onboarding as complete when the service is suspended before activation", () => {
    render(<HandoverView subscriptions={[{
      ...paid,
      operationalStatus: "suspended",
      customerDisplay: "Service suspended",
    }]} confirmations={{ [paid.reference]: confirmation }} plans={{ [paid.reference]: { tier: "Pro" } }} />)
    expect(screen.queryByText(/Your Telloya service is active/i)).toBeNull()
    expect(screen.queryByRole("heading", { name: "Your Telloya workspace" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Open your Telloya workspace" })).toBeNull()
    expect(screen.getByRole("heading", { name: "Your setup and connection history" })).toBeTruthy()
    expect(screen.getByText(/Your service is suspended. You can contact us for help/i)).toBeTruthy()
    expect(screen.queryByText(/review your submitted setup details/i)).toBeNull()
    expect(screen.getByRole("heading", { name: "Need a hand?" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Contact Telloya support" })).toHaveAttribute(
      "href",
      "mailto:contact@profilerelaunch.com",
    )
    expect(screen.queryByRole("heading", { name: "Personalise your AI receptionist" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Start personalising" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Continue your setup" })).toBeNull()
    expect(screen.queryByRole("link", { name: "View your submitted answers" })).toBeNull()
    expect(screen.getByText("Testing and activation").closest("li")?.textContent).not.toContain("Complete")
  })

  it("lets a suspended account review submitted answers without prompting a fresh setup", () => {
    render(<HandoverView
      subscriptions={[{
        ...paid,
        operationalStatus: "suspended",
        customerDisplay: "Service suspended",
      }]}
      confirmations={{ [paid.reference]: confirmation }}
      plans={{ [paid.reference]: { tier: "Pro" } }}
      questionnaires={{ [paid.reference]: { state: "submitted" } }}
    />)
    expect(screen.getByRole("heading", { name: "Your setup and connection history" })).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Your submitted setup details" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "View your submitted answers" })).toHaveAttribute(
      "href",
      "/portal/onboarding/setup/VC-26-W6WUPJ/questionnaire",
    )
    expect(screen.getByRole("link", { name: "Contact Telloya support" })).toHaveAttribute(
      "href",
      "mailto:contact@profilerelaunch.com",
    )
    expect(screen.queryByRole("link", { name: "Start personalising" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Help me set up" })).toBeNull()
    expect(screen.queryByRole("heading", { name: "Telephone setup help" })).toBeNull()
    expect(screen.queryByRole("heading", { name: "Need a hand?" })).toBeNull()
  })

  it("uses confirmed preference copy instead of inviting draft setup copy", () => {
    render(
      <HandoverView
        subscriptions={[{
          ...paid,
          operationalStatus: "setup_started",
          customerDisplay: "Setup in progress",
          serviceConfiguration: {
            state: "recorded",
            recordedCount: 1,
            locationCount: 1,
            locations: [{
              locationId: paid.locations[0].locationId,
              locationName: "Main depot",
              status: "recorded",
              note: "Receptionist recorded.",
            }],
          },
        }]}
        confirmations={{ [paid.reference]: confirmation }}
        plans={{ [paid.reference]: { tier: "Growth" } }}
        questionnaires={{ [paid.reference]: { state: "submitted" } }}
        preferenceReviews={{ [paid.reference]: { customerState: "preparing_receptionist", reviewVersion: 1 } }}
      />,
    )
    expect(screen.getByRole("heading", { name: "Your preferences are confirmed" })).toBeTruthy()
    expect(screen.getByText(/We're preparing your receptionist using your confirmed details/i)).toBeTruthy()
    expect(screen.getByText(/won't answer live calls until activation/i)).toBeTruthy()
    expect(screen.queryByText(/Your preferences are confirmed\. We're preparing/i)).toBeNull()
    expect(screen.getByRole("link", { name: "View confirmed preferences" })).toHaveAttribute(
      "href",
      "/portal/onboarding/setup/VC-26-W6WUPJ/preferences",
    )
    expect(
      screen.getAllByRole("link", { name: "Contact Telloya support" }).every(
        link => link.getAttribute("href") === "mailto:contact@profilerelaunch.com",
      ),
    ).toBe(true)
    expect(screen.queryByRole("heading", { name: "Personalise your AI receptionist" })).toBeNull()
    expect(screen.queryByText(/Answer a few simple questions/i)).toBeNull()
    expect(screen.queryByText(/Complete what you can and save your progress/i)).toBeNull()
    expect(screen.queryByRole("button", { name: "Help me set up" })).toBeNull()
    const recorded = screen.getAllByText("Receptionist configuration recorded")
    expect(recorded.length).toBeGreaterThan(1)
    expect(recorded[0]?.closest("li")?.textContent).toContain("Complete")
    expect(screen.queryByText("Receptionist prepared")).toBeNull()
  })

  it("does not offer draft or unavailable questionnaire setup from a suspended service", () => {
    const suspended = {
      ...paid,
      operationalStatus: "suspended" as const,
      customerDisplay: "Service suspended",
    }
    const { rerender } = render(
      <HandoverView
        subscriptions={[suspended]}
        confirmations={{ [paid.reference]: confirmation }}
        plans={{ [paid.reference]: { tier: "Pro" } }}
        questionnaires={{ [paid.reference]: { state: "draft" } }}
      />,
    )
    expect(screen.queryByRole("link", { name: "Continue your setup" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Start personalising" })).toBeNull()
    expect(screen.queryByRole("link", { name: "View your submitted answers" })).toBeNull()
    expect(screen.getByRole("heading", { name: "Need a hand?" })).toBeTruthy()

    rerender(
      <HandoverView
        subscriptions={[suspended]}
        confirmations={{ [paid.reference]: confirmation }}
        plans={{ [paid.reference]: { tier: "Pro" } }}
        questionnaires={{ [paid.reference]: { state: "unavailable" } }}
      />,
    )
    expect(screen.queryByRole("link", { name: "Start personalising" })).toBeNull()
    expect(screen.queryByRole("link", { name: "View your submitted answers" })).toBeNull()
    expect(screen.getByText(/Setup history is not available here right now/i)).toBeTruthy()
  })

  it("retries an unavailable pending questionnaire read without inviting a new draft", () => {
    render(
      <HandoverView
        subscriptions={[paid]}
        confirmations={{ [paid.reference]: confirmation }}
        plans={{ [paid.reference]: { tier: "Basic" } }}
        questionnaires={{ [paid.reference]: { state: "unavailable" } }}
      />,
    )
    expect(screen.getByRole("heading", { name: "We couldn't load your setup details" })).toBeTruthy()
    expect(screen.getAllByText(/does not say whether answers were saved/i).length).toBeGreaterThan(0)
    expect(screen.getByRole("link", { name: "Try again" })).toHaveAttribute("href", "/portal/onboarding/setup")
    expect(
      screen.getAllByRole("link", { name: "Contact Telloya support" }).some(
        link => link.getAttribute("href") === "mailto:contact@profilerelaunch.com",
      ),
    ).toBe(true)
    expect(screen.queryByRole("heading", { name: "Personalise your AI receptionist" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Start personalising" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Continue your setup" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Help me set up" })).toBeNull()
    expect(screen.queryByText(/Answer a few simple questions/i)).toBeNull()
  })

  it("labels multi-location cards as active or suspended from recorded operational status", () => {
    const locations = [
      { locationId: "a033a000-0000-4000-8000-000000000024", locationName: "Main depot" },
      { locationId: "a033a000-0000-4000-8000-000000000025", locationName: "North depot" },
    ]
    const { rerender } = render(<HandoverView subscriptions={[{
      ...paid,
      locations,
      operationalStatus: "active",
      customerDisplay: "Service active",
      checklist: paid.checklist.map(step => ({ ...step, state: "complete" as const })),
    }]} confirmations={{ [paid.reference]: confirmation }} />)
    expect(screen.getAllByText("Active location").length).toBe(2)
    expect(screen.queryByText("Suspended location")).toBeNull()
    rerender(<HandoverView subscriptions={[{
      ...paid,
      locations,
      operationalStatus: "suspended",
      customerDisplay: "Service suspended",
      checklist: paid.checklist.map(step => ({ ...step, state: "complete" as const })),
    }]} confirmations={{ [paid.reference]: confirmation }} />)
    expect(screen.getAllByText("Suspended location").length).toBe(2)
    expect(screen.queryByText("Active location")).toBeNull()
    rerender(<HandoverView subscriptions={[{
      ...paid,
      locations,
      operationalStatus: "suspended",
      customerDisplay: "Service suspended",
    }]} confirmations={{ [paid.reference]: confirmation }} />)
    expect(screen.queryByText("Active location")).toBeNull()
    expect(screen.queryByText("Suspended location")).toBeNull()
  })

  it("links the outstanding telephone help card to the provider guide without showing the answering number", () => {
    render(
      <HandoverView
        subscriptions={[{
          ...paid,
          operationalStatus: "setup_started",
          serviceForwarding: {
            state: "shared",
            sharedCount: 1,
            locationCount: 1,
            locations: [{
              locationId: paid.locations[0].locationId,
              locationName: "Main depot",
              status: "shared",
              e164: "+441632960441",
              forwardingMode: "UNANSWERED",
              forwardingLabel: "Unanswered calls",
              carrierKnown: true,
              carrierName: "EE",
              instruction: "Keep the number for later.",
              instructionVersion: 1,
              notice: "Do not enable call forwarding yet.",
            }],
          },
        }]}
        confirmations={{ [paid.reference]: confirmation }}
      />,
    )
    expect(screen.getByRole("heading", { name: "Telephone setup help" })).toBeTruthy()
    const guide = screen.getByRole("link", { name: "Open the EE guide" })
    expect(guide.getAttribute("href")).toMatch(/\/call-forwarding\/ee$/)
    expect(guide).toHaveAttribute("target", "_blank")
    expect(guide).toHaveAttribute("rel", expect.stringContaining("noopener"))
    expect(screen.getByRole("link", { name: "Contact Telloya support" })).toHaveAttribute("href", "mailto:contact@profilerelaunch.com")
    expect(screen.getByRole("link", { name: "View messages" })).toHaveAttribute("href", "/portal/messages?product=telloya")
    expect(screen.queryByText("+441632960441")).toBeNull()
    expect(screen.queryByRole("link", { name: /enquire/i })).toBeNull()
  })

  it("shows an empty state without inventing subscriptions", () => {
    render(<HandoverView subscriptions={[]} />)
    expect(screen.getByText(/no Telloya or Complete subscription waiting for setup/i)).toBeTruthy()
  })
})
