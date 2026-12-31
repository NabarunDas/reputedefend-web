import { personalisedDemoOffer } from "@/lib/content"
import { demonstrationPrivacyNote } from "@/lib/legal-notices"
import { formatGbpPrice, managedBusinessNumberAddon } from "@/lib/pricing"

/**
 * Fixed script for the Telloya marketing illustration.
 * Rendered entirely in the browser. It is not a call, a recording, or a lead.
 */
export const DEMO_SCRIPT_VERSION = "telloya-interactive-demo-v2" as const

export const DEMO_DISCLOSURE =
  "Fictional browser-only walkthrough. It does not place a telephone call or save a customer enquiry."

export const demoPageCopy = {
  seo: {
    title: "See how Telloya works",
    description:
      "Watch an illustrative Telloya film, from a missed call to follow-up, then step through a fictional enquiry. The walkthrough does not place a call or save an enquiry.",
  },
  eyebrow: "See Telloya in action",
  title: "See how Telloya works",
  lead: "From missed call to meaningful follow-up.",
  exploreExampleCta: "Explore the interactive example",
  exploreExampleHref: "#demo-walkthrough",
  filmNote: "Illustrative demonstration featuring fictional characters and enquiries.",
  walkthroughTitle: "Explore the conversation step by step",
  walkthroughHeadline: "You take the calls you can. Telloya takes the ones you can't.",
  walkthroughLead:
    "Follow a fictional customer conversation and see how Telloya prepares an enquiry summary.",
  fictionNote:
    "Alex Rowan, Hartley Plumbing, Larkspur Close and Fernwick are fictional. In this interactive example, no telephone number is shown and no visit is booked. This note is about the walkthrough, not the film above.",
  playerTitle: "Sample conversation",
  pricingCta: "Explore Pricing",
  pricingHref: "/pricing",
  videoEnquireCta: "Enquire about Telloya",
  enquireHref: "/enquire",
  filmPersonalisedDemoCta: personalisedDemoOffer.cta,
  filmPersonalisedDemoHref: personalisedDemoOffer.href,
  ctaLead:
    "The film and walkthrough are examples. A personalised demonstration is arranged after your enquiry — it is not instant access. Pricing explains the published plans. None of these starts the service or takes payment.",
  connectionNote:
    "A personalised demonstration can cover both connection options: keeping your existing number with call forwarding, or a dedicated managed business number.",
  personalisedDemoTitle: personalisedDemoOffer.heading,
  personalisedDemoLead: personalisedDemoOffer.description,
  personalisedDemoDecision: personalisedDemoOffer.decision,
  personalisedDemoReassurance: personalisedDemoOffer.reassurance,
  personalisedDemoBoundary: personalisedDemoOffer.boundary,
  personalisedDemoSupport: personalisedDemoOffer.support,
  personalisedDemoDistinction: personalisedDemoOffer.distinction,
  personalisedDemoSteps: personalisedDemoOffer.steps,
  personalisedDemoCta: personalisedDemoOffer.cta,
  personalisedDemoHref: personalisedDemoOffer.href,
  demonstrationPrivacyNote,
  demonstrationPrivacyHref: "/privacy#demonstrations",
} as const

export const demoStages = [
  { id: "occupied", label: "Owner occupied" },
  { id: "forwarded", label: "Conditional forward" },
  { id: "greeting", label: "Greeting" },
  { id: "problem", label: "The problem" },
  { id: "details", label: "Details" },
  { id: "summary", label: "Lead summary" },
] as const

export type DemoStageId = (typeof demoStages)[number]["id"]

export type DemoBeat =
  | {
      id: string
      stage: Exclude<DemoStageId, "summary">
      kind: "scene"
      title: string
      body: string
    }
  | {
      id: string
      stage: Exclude<DemoStageId, "summary">
      kind: "line"
      speaker: "telloya" | "caller"
      text: string
    }

export const demoBeats = [
  {
    id: "call",
    stage: "occupied",
    kind: "scene",
    title: "A customer calls during a job",
    body: "Alex Rowan calls Hartley Plumbing. The owner is occupied on another job and does not answer.",
  },
  {
    id: "forward",
    stage: "forwarded",
    kind: "scene",
    title: "The unanswered call is forwarded",
    body: "In this example, Hartley Plumbing has already set conditional forwarding, and the provider supports it. The missed call is forwarded to Telloya. That setup is assumed here. It depends on the customer's telephone provider and location, and it is not available for every line.",
  },
  {
    id: "greet",
    stage: "greeting",
    kind: "line",
    speaker: "telloya",
    text: "Hello, you've reached Hartley Plumbing. I'm the team's virtual receptionist. The owner is on a job and can't take your call. I can take your details and pass your message along. Would you like to continue?",
  },
  {
    id: "accept",
    stage: "greeting",
    kind: "line",
    speaker: "caller",
    text: "Yes, please.",
  },
  {
    id: "problem",
    stage: "problem",
    kind: "line",
    speaker: "caller",
    text: "The kitchen tap is dripping into the sink. I'd like someone to look at it.",
  },
  {
    id: "ask",
    stage: "details",
    kind: "line",
    speaker: "telloya",
    text: "Thank you. What is the approximate location, how should the business reach you, and when would you prefer a callback? I will not book a visit.",
  },
  {
    id: "answer",
    stage: "details",
    kind: "line",
    speaker: "caller",
    text: "It's 14 Larkspur Close in Fernwick. I've given a callback number. Tomorrow afternoon would suit me.",
  },
  {
    id: "close",
    stage: "details",
    kind: "line",
    speaker: "telloya",
    text: "I'll pass on a kitchen tap drip at 14 Larkspur Close, Fernwick, and a preferred callback tomorrow afternoon. Hartley Plumbing decides whether and when to call. Nothing is booked.",
  },
] as const satisfies readonly DemoBeat[]

export const demoLead = {
  business: "Hartley Plumbing",
  caller: "Alex Rowan",
  serviceRequested: "Kitchen tap repair",
  problem: "Kitchen tap dripping into the sink",
  approximateLocation: "14 Larkspur Close, Fernwick",
  callbackNumberStatus: "A callback number was collected in this example and is not shown",
  preferredCallbackWindow: "Tomorrow afternoon. No visit is booked.",
} as const

export type DemoLineBeat = Extract<DemoBeat, { kind: "line" }>

export const demoReceptionBeats = demoBeats.filter((beat) => beat.kind === "line") as readonly DemoLineBeat[]

export const DEMO_SUMMARY_INDEX = demoBeats.length
export const DEMO_RECEPTION_COUNT = demoReceptionBeats.length

export function nextDemoPosition(position: number): number {
  if (position < 0) return 0
  return Math.min(DEMO_SUMMARY_INDEX, position + 1)
}

export function previousDemoPosition(position: number): number {
  if (position <= 0) return position < 0 ? -1 : 0
  return position - 1
}

export function stageForPosition(position: number): DemoStageId | null {
  if (position < 0) return null
  if (position >= DEMO_SUMMARY_INDEX) return "summary"
  return demoBeats[position].stage
}

export function demoLiveStatus(position: number): string {
  if (position < 0) return "Sample ready. Use Start the sample."
  if (position >= DEMO_SUMMARY_INDEX) {
    return [
      "Lead summary for Hartley Plumbing.",
      `Service requested: ${demoLead.serviceRequested}.`,
      `Problem: ${demoLead.problem}.`,
      `Approximate location: ${demoLead.approximateLocation}.`,
      `Callback number: ${demoLead.callbackNumberStatus}.`,
      `Preferred callback window: ${demoLead.preferredCallbackWindow}`,
    ].join(" ")
  }
  const beat = demoBeats[position]
  if (beat.kind === "scene") return `${beat.title}. ${beat.body}`
  const speaker = beat.speaker === "telloya" ? "Telloya" : "Alex Rowan, fictional caller"
  return `${speaker}. ${beat.text}`
}

export type DemoConnectionMethod = "existing" | "dedicated"
export type DemoPreambleStep = "call" | "connect" | "ring"

export type DemoFrame =
  | { kind: "preamble"; step: DemoPreambleStep }
  | { kind: "answered" }
  | { kind: "missed" }
  | { kind: "conversation"; index: number }
  | { kind: "summary" }

export const DEMO_INITIAL_FRAME: DemoFrame = { kind: "preamble", step: "call" }

export const demoDecisionCopy = {
  seeNext: "See what happens next",
  nextStep: "Next step",
  previousStep: "Previous step",
  replay: "Replay from the beginning",
  viewSummary: "View the lead summary",
  answer: "I can answer",
  busy: "I'm busy — let Telloya answer",
  exploreBusy: "Explore what happens if you're busy",
} as const

export const demoMethodTabs = {
  existing: {
    id: "existing" as const,
    label: "Use my existing number",
    support: "Included in your Telloya plan, where your telephone provider supports call forwarding.",
  },
  dedicated: {
    id: "dedicated" as const,
    label: "Use a dedicated business number",
    support: `Optional add-on — ${formatGbpPrice(managedBusinessNumberAddon.monthlyPriceGbp)}/month additional. No call forwarding configuration required.`,
  },
} as const

export const demoExistingCall = {
  id: "call" as const,
  title: "A customer calls your business",
  body: "Alex needs help with a leaking kitchen tap and calls your existing business number.",
}

export const demoDedicatedCall = {
  id: "call" as const,
  title: "A customer calls your dedicated business number",
  body: "Alex needs help with a leaking kitchen tap and calls the dedicated UK business number provided by Telloya.",
}

export const demoDedicatedConnect = {
  id: "connect" as const,
  title: "Telloya connects the call to your existing mobile",
  body: "No call forwarding configuration or additional handset required. Telloya connects the incoming call to the mobile you already use.",
}

export const demoRing = {
  id: "ring" as const,
  title: "Your mobile rings",
  body: "Can you take the call right now?",
}

export const demoAnsweredCopy = {
  existing: {
    title: "You're connected to your customer",
    body: "You answer the call and continue your conversation as normal. Telloya's AI receptionist does not intervene.",
  },
  dedicated: {
    title: "You're connected to your customer",
    body: "You accept the call and speak to your customer as normal. Telloya's AI receptionist does not intervene.",
  },
} as const

export const demoMissedCopy = {
  existing: {
    title: "Telloya takes the call",
    body: "You cannot answer right now, so your unanswered call is passed to your Telloya AI receptionist.",
  },
  dedicated: {
    title: "Telloya takes the call",
    body: "You cannot answer right now, so Telloya's AI receptionist handles the call for you.",
  },
} as const

export const demoDedicatedNotes = [
  "Customers must call the new dedicated business number.",
  "Calls dialled directly to the original mobile are not intercepted.",
  `${managedBusinessNumberAddon.routingMinutesPerPeriod.toLocaleString("en-GB")} eligible UK mobile routing minutes are included per billing period.`,
  "When the mobile routing allowance is exhausted, incoming calls go directly to the AI receptionist, subject to the AI receptionist allowance.",
  "AI minutes remain separate.",
] as const

export function demoPreambleSteps(method: DemoConnectionMethod) {
  const call = method === "dedicated" ? demoDedicatedCall : demoExistingCall
  return method === "dedicated" ? [call, demoDedicatedConnect, demoRing] : [call, demoRing]
}

export function framesEqual(left: DemoFrame, right: DemoFrame): boolean {
  if (left.kind !== right.kind) return false
  if (left.kind === "preamble" && right.kind === "preamble") return left.step === right.step
  if (left.kind === "conversation" && right.kind === "conversation") return left.index === right.index
  return true
}

export function isDemoStart(frame: DemoFrame): boolean {
  return frame.kind === "preamble" && frame.step === "call"
}

export function demoPreambleIndex(method: DemoConnectionMethod, step: DemoPreambleStep): number {
  return demoPreambleSteps(method).findIndex((item) => item.id === step)
}

export function nextDemoFrame(method: DemoConnectionMethod, frame: DemoFrame): DemoFrame | null {
  if (frame.kind === "preamble") {
    const steps = demoPreambleSteps(method)
    const index = demoPreambleIndex(method, frame.step)
    if (index < 0 || index >= steps.length - 1) return null
    return { kind: "preamble", step: steps[index + 1].id }
  }
  if (frame.kind === "missed") return { kind: "conversation", index: 0 }
  if (frame.kind === "conversation") {
    if (frame.index < DEMO_RECEPTION_COUNT - 1) return { kind: "conversation", index: frame.index + 1 }
    return { kind: "summary" }
  }
  return null
}

export function previousDemoFrame(method: DemoConnectionMethod, frame: DemoFrame): DemoFrame {
  if (frame.kind === "summary") return { kind: "conversation", index: DEMO_RECEPTION_COUNT - 1 }
  if (frame.kind === "conversation") {
    if (frame.index <= 0) return { kind: "missed" }
    return { kind: "conversation", index: frame.index - 1 }
  }
  if (frame.kind === "answered" || frame.kind === "missed") return { kind: "preamble", step: "ring" }
  if (frame.kind === "preamble") {
    const steps = demoPreambleSteps(method)
    const index = demoPreambleIndex(method, frame.step)
    if (index <= 0) return DEMO_INITIAL_FRAME
    return { kind: "preamble", step: steps[index - 1].id }
  }
  return DEMO_INITIAL_FRAME
}

export function canAdvanceDemoFrame(method: DemoConnectionMethod, frame: DemoFrame): boolean {
  return nextDemoFrame(method, frame) !== null
}

export type DemoJourneyStageId =
  | "call"
  | "connect"
  | "ring"
  | "outcome"
  | "greeting"
  | "problem"
  | "details"
  | "summary"

export function demoJourneyStages(method: DemoConnectionMethod): { id: DemoJourneyStageId; label: string }[] {
  const shared: { id: DemoJourneyStageId; label: string }[] = [
    { id: "ring", label: "Your mobile rings" },
    { id: "outcome", label: "You or Telloya" },
    { id: "greeting", label: "Greeting" },
    { id: "problem", label: "The problem" },
    { id: "details", label: "Details" },
    { id: "summary", label: "Lead summary" },
  ]
  if (method === "dedicated") {
    return [
      { id: "call", label: "Dedicated number" },
      { id: "connect", label: "Telloya connects" },
      ...shared,
    ]
  }
  return [{ id: "call", label: "Customer calls" }, ...shared]
}

export function stageForDemoFrame(frame: DemoFrame): DemoJourneyStageId {
  if (frame.kind === "preamble") return frame.step
  if (frame.kind === "answered" || frame.kind === "missed") return "outcome"
  if (frame.kind === "summary") return "summary"
  return demoReceptionBeats[frame.index]?.stage === "greeting"
    ? "greeting"
    : demoReceptionBeats[frame.index]?.stage === "problem"
      ? "problem"
      : "details"
}

export function demoProgressLabel(method: DemoConnectionMethod, frame: DemoFrame): string {
  if (frame.kind === "answered") return "You answered"
  if (frame.kind === "summary") return "Lead summary"
  const preamble = demoPreambleSteps(method).length
  const total = preamble + 1 + DEMO_RECEPTION_COUNT + 1
  let step = 1
  if (frame.kind === "preamble") step = demoPreambleIndex(method, frame.step) + 1
  else if (frame.kind === "missed") step = preamble + 1
  else if (frame.kind === "conversation") step = preamble + 2 + frame.index
  return `Step ${step} of ${total}`
}

export function demoJourneyStatus(method: DemoConnectionMethod, frame: DemoFrame): string {
  if (frame.kind === "summary") {
    return [
      "Lead summary for Hartley Plumbing.",
      `Service requested: ${demoLead.serviceRequested}.`,
      `Problem: ${demoLead.problem}.`,
      `Approximate location: ${demoLead.approximateLocation}.`,
      `Callback number: ${demoLead.callbackNumberStatus}.`,
      `Preferred callback window: ${demoLead.preferredCallbackWindow}`,
    ].join(" ")
  }
  if (frame.kind === "answered") {
    const copy = demoAnsweredCopy[method]
    return `${copy.title}. ${copy.body}`
  }
  if (frame.kind === "missed") {
    const copy = demoMissedCopy[method]
    return `${copy.title}. ${copy.body}`
  }
  if (frame.kind === "conversation") {
    const beat = demoReceptionBeats[frame.index]
    const speaker = beat.speaker === "telloya" ? "Telloya" : "Alex Rowan, fictional caller"
    return `${speaker}. ${beat.text}`
  }
  const step = demoPreambleSteps(method).find((item) => item.id === frame.step)
  if (!step) return "Sample ready."
  if (step.id === "ring") return `${step.title}. ${step.body} Choose whether you can answer or let Telloya answer.`
  return `${step.title}. ${step.body}`
}
