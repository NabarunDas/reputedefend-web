/** @vitest-environment jsdom */
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import "@testing-library/jest-dom/vitest"
import { afterEach, describe, expect, it } from "vitest"
import { isSitePublic } from "@/lib/config"
import { getEnquiryCapabilities } from "@/lib/enquiry-contract"
import {
  DEMO_DISCLOSURE,
  DEMO_INITIAL_FRAME,
  DEMO_RECEPTION_COUNT,
  DEMO_SCRIPT_VERSION,
  DEMO_SUMMARY_INDEX,
  canAdvanceDemoFrame,
  demoAnsweredCopy,
  demoBeats,
  demoDecisionCopy,
  demoDedicatedCall,
  demoDedicatedConnect,
  demoDedicatedNotes,
  demoExistingCall,
  demoLead,
  demoMethodTabs,
  demoMissedCopy,
  demoPageCopy,
  demoPreambleSteps,
  demoProgressLabel,
  demoReceptionBeats,
  demoLiveStatus,
  nextDemoFrame,
  nextDemoPosition,
  previousDemoFrame,
  previousDemoPosition,
} from "@/lib/demo-script"
import { formatGbpPrice, managedBusinessNumberAddon } from "@/lib/pricing"
import HomePage from "@/app/page"
import HowItWorks from "@/app/how-it-works/page"
import DemoPage from "@/app/demo/page"
import { DemoExperience } from "@/app/demo/demo-player"

const demoDir = resolve(process.cwd(), "app/demo")

afterEach(() => {
  cleanup()
})

function renderedText() {
  return document.body.textContent ?? ""
}

function clickSeeNext() {
  fireEvent.click(screen.getByRole("button", { name: demoDecisionCopy.seeNext }))
}

function clickNextStep() {
  fireEvent.click(screen.getByRole("button", { name: demoDecisionCopy.nextStep }))
}

function openExistingRing() {
  clickSeeNext()
}

function openDedicatedRing() {
  fireEvent.click(screen.getByRole("tab", { name: new RegExp(demoMethodTabs.dedicated.label) }))
  clickSeeNext()
  clickSeeNext()
}

function walkReceptionToSummary() {
  fireEvent.click(screen.getByRole("button", { name: demoDecisionCopy.busy }))
  clickNextStep()
  for (let step = 0; step < DEMO_RECEPTION_COUNT; step += 1) clickNextStep()
}

function expectRingDecision() {
  expect(screen.getByRole("heading", { name: "Your mobile rings" })).toBeInTheDocument()
  expect(screen.getByRole("button", { name: demoDecisionCopy.answer })).toBeEnabled()
  expect(screen.getByRole("button", { name: demoDecisionCopy.busy })).toBeEnabled()
}

function expectAnsweredBranchWithoutSummary() {
  expect(screen.getByRole("heading", { name: "You're connected to your customer" })).toBeInTheDocument()
  expect(screen.queryByRole("button", { name: demoDecisionCopy.viewSummary })).not.toBeInTheDocument()
  expect(screen.queryByRole("heading", { name: "Lead summary for Hartley Plumbing" })).not.toBeInTheDocument()
}

describe("demo script transitions", () => {
  it("uses a business-first virtual receptionist and keeps the fiction note on the walkthrough", () => {
    const greeting = demoBeats.find((beat) => beat.id === "greet")
    expect(greeting?.kind).toBe("line")
    if (greeting?.kind === "line") {
      expect(greeting.text).toMatch(/virtual receptionist/)
      expect(greeting.text).not.toMatch(/\bAI\b/)
    }
    const reply = demoBeats.find((beat) => beat.id === "accept")
    expect(reply?.kind).toBe("line")
    if (reply?.kind === "line") expect(reply.text).toBe("Yes, please.")
    expect(demoPageCopy.fictionNote).toMatch(/interactive example/)
    expect(demoPageCopy.fictionNote).toMatch(/not the film/)
  })

  it("moves forward, back, and stops on the summary", () => {
    expect(nextDemoPosition(-1)).toBe(0)
    expect(previousDemoPosition(0)).toBe(0)
    expect(previousDemoPosition(-1)).toBe(-1)
    let position = 0
    for (let step = 0; step < DEMO_SUMMARY_INDEX; step += 1) position = nextDemoPosition(position)
    expect(position).toBe(DEMO_SUMMARY_INDEX)
    expect(nextDemoPosition(position)).toBe(DEMO_SUMMARY_INDEX)
    expect(previousDemoPosition(position)).toBe(DEMO_SUMMARY_INDEX - 1)
    expect(demoLiveStatus(-1)).toMatch(/Sample ready/)
    expect(demoLiveStatus(DEMO_SUMMARY_INDEX)).toMatch(/Lead summary/)
  })

  it("gives the dedicated number journey an extra connection step", () => {
    expect(demoPreambleSteps("existing").map((step) => step.id)).toEqual(["call", "ring"])
    expect(demoPreambleSteps("dedicated").map((step) => step.id)).toEqual(["call", "connect", "ring"])
    expect(nextDemoFrame("existing", DEMO_INITIAL_FRAME)).toEqual({ kind: "preamble", step: "ring" })
    expect(nextDemoFrame("dedicated", DEMO_INITIAL_FRAME)).toEqual({ kind: "preamble", step: "connect" })
    expect(canAdvanceDemoFrame("existing", { kind: "preamble", step: "ring" })).toBe(false)
    expect(nextDemoFrame("existing", { kind: "answered" })).toBeNull()
    expect(previousDemoFrame("dedicated", { kind: "preamble", step: "ring" })).toEqual({ kind: "preamble", step: "connect" })
    expect(previousDemoFrame("existing", { kind: "missed" })).toEqual({ kind: "preamble", step: "ring" })
    expect(demoProgressLabel("existing", { kind: "preamble", step: "call" })).toBe("Step 1 of 10")
    expect(demoProgressLabel("dedicated", { kind: "preamble", step: "connect" })).toBe("Step 2 of 11")
    expect(demoMethodTabs.dedicated.support).toContain(formatGbpPrice(managedBusinessNumberAddon.monthlyPriceGbp))
    expect(demoDedicatedCall.title).toMatch(/dedicated business number/)
    expect(demoDedicatedConnect.body).toMatch(/No call forwarding configuration/)
  })
})

describe("/demo illustrative sample", () => {
  it("renders the illustration instead of redirecting to enquire", () => {
    render(<DemoPage />)
    expect(screen.getByRole("heading", { level: 1, name: "See how Telloya works" })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Explore the conversation step by step" })).toBeInTheDocument()
    expect(screen.getByText("From missed call to meaningful follow-up.")).toBeInTheDocument()
    expect(screen.getByText("Featured demonstration")).toBeInTheDocument()
    expect(screen.getByText("Click to play the demonstration video")).toBeInTheDocument()
    expect(screen.getByText("Illustrative demonstration featuring fictional characters and enquiries.")).toBeInTheDocument()
    expect(screen.getByRole("note")).toHaveTextContent(DEMO_DISCLOSURE)
    expect(screen.getAllByRole("link", { name: "Explore Pricing" }).every((link) => link.getAttribute("href") === "/pricing")).toBe(true)
    expect(screen.getByRole("heading", { name: "Experience Telloya answering calls for your business" })).toBeInTheDocument()
    expect(screen.getByText("Tell us about your business and what you'd like your AI receptionist to say. We'll prepare a personalised demonstration and arrange a time for you to call our demo number.")).toBeInTheDocument()
    expect(screen.getByText("The film and walkthrough are illustrative examples. A personalised demonstration is a real AI telephone conversation, using our demonstration number, arranged after your enquiry.")).toBeInTheDocument()
    expect(screen.getByText("We'll contact you with a suitable time and our demonstration number.")).toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "Request a personalised demo" })).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Request a personalised demo" })).toHaveAttribute("href", "/enquire?intent=personalised-demo")
    expect(screen.getByRole("link", { name: "Enquire about Telloya" })).toHaveAttribute("href", "/enquire")
    expect(screen.getByRole("link", { name: "privacy notice" })).toHaveAttribute("href", "/privacy#demonstrations")
    expect(renderedText()).toContain("How that demonstration call is handled is explained in the privacy notice.")
    expect(renderedText()).not.toMatch(/has not been verified|completely unverified|10 minutes|never used for training|no data is ever/i)
    expect(screen.queryByRole("link", { name: "Enquire About Telloya" })).not.toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "See whether Telloya fits the way you work" })).not.toBeInTheDocument()
    expect(document.querySelector("[data-script-version]")).toHaveAttribute("data-script-version", DEMO_SCRIPT_VERSION)
    expect(renderedText()).not.toMatch(/does not record audio|without audio|silent/i)
    expect(screen.getByRole("link", { name: demoPageCopy.exploreExampleCta })).toHaveAttribute("href", demoPageCopy.exploreExampleHref)
    expect(document.getElementById("demo-walkthrough")).toBeInTheDocument()
    expect(screen.getByText(demoPageCopy.walkthroughHeadline)).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: demoExistingCall.title })).toBeInTheDocument()
    expect(screen.queryByRole("tab")).not.toBeInTheDocument()
    expect(screen.queryByText(demoMethodTabs.dedicated.label)).not.toBeInTheDocument()
    expect(screen.queryByText(/£9\.99\/month additional/)).not.toBeInTheDocument()
  })

  it("lets the owner answer or pass the existing-number call to Telloya", () => {
    render(<DemoPage />)
    const seeNext = screen.getByRole("button", { name: demoDecisionCopy.seeNext })
    const previous = screen.getByRole("button", { name: demoDecisionCopy.previousStep })
    const replay = screen.getByRole("button", { name: demoDecisionCopy.replay })
    expect(seeNext).toBeEnabled()
    expect(previous).toBeDisabled()
    expect(replay).toBeDisabled()
    expect(screen.getByText("Step 1 of 10")).toBeInTheDocument()

    openExistingRing()
    expect(screen.getByRole("heading", { name: "Your mobile rings" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: demoDecisionCopy.answer })).toHaveFocus()
    expect(screen.queryByRole("button", { name: demoDecisionCopy.nextStep })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: demoDecisionCopy.answer }))
    expectAnsweredBranchWithoutSummary()
    expect(screen.getAllByText(/Telloya's AI receptionist does not intervene/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole("button", { name: demoDecisionCopy.exploreBusy }))
    expectRingDecision()
    expect(screen.getByRole("button", { name: demoDecisionCopy.answer })).toHaveFocus()
    expect(screen.getByRole("button", { name: demoDecisionCopy.viewSummary })).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: demoDecisionCopy.busy }))
    expect(screen.getByRole("heading", { name: demoMissedCopy.existing.title })).toBeInTheDocument()
    expect(screen.getAllByText(demoMissedCopy.existing.body).length).toBeGreaterThan(0)

    fireEvent.click(previous)
    expectRingDecision()
    fireEvent.click(replay)
    expect(screen.getByRole("heading", { name: demoExistingCall.title })).toBeInTheDocument()
    expect(seeNext).toBeEnabled()
  })

  it("reaches the same summary through the existing-number receptionist path", () => {
    render(<DemoPage />)
    openExistingRing()
    walkReceptionToSummary()
    expect(screen.getByRole("heading", { name: "Lead summary for Hartley Plumbing" })).toBeInTheDocument()
    expect(screen.getByText("Kitchen tap dripping into the sink")).toBeInTheDocument()
    expect(renderedText()).toMatch(/No visit is booked/)
    expect(renderedText()).not.toMatch(/appointment confirmed|booking confirmed|visit confirmed/i)
    fireEvent.click(screen.getByRole("button", { name: demoDecisionCopy.previousStep }))
    expect(screen.getByText(demoReceptionBeats[DEMO_RECEPTION_COUNT - 1].text)).toBeInTheDocument()
  })

  it("keeps every spoken line fictional, static, and free of a telephone number", () => {
    const published = JSON.stringify({ demoBeats, demoLead, DEMO_DISCLOSURE, demoReceptionBeats })
    expect(published).toMatch(/Alex Rowan/)
    expect(published).toMatch(/Hartley Plumbing/)
    expect(published).toMatch(/dripping/)
    expect(published).toMatch(/fictional/i)
    expect(published).not.toMatch(/\+?\d[\d\s().-]{7,}\d/)
    expect(published).not.toMatch(/\b(?:\+44|07\d{9})\b/)
    expect(published).not.toMatch(/recording|transcript|call history|usage tracking|Retell|Twilio|Stripe|Supabase/i)

    render(<DemoPage />)
    openExistingRing()
    fireEvent.click(screen.getByRole("button", { name: demoDecisionCopy.busy }))
    clickNextStep()
    for (const beat of demoReceptionBeats) {
      expect(screen.getByText(beat.text)).toBeInTheDocument()
      clickNextStep()
    }
  })

  it("does not call the network or render a data-entry control", () => {
    const calls: string[] = []
    const original = globalThis.fetch
    globalThis.fetch = ((input: unknown) => {
      calls.push(String(input))
      return Promise.reject(new Error("demo must not fetch"))
    }) as typeof fetch
    try {
      const { container } = render(<DemoPage />)
      clickSeeNext()
      fireEvent.click(screen.getByRole("button", { name: demoDecisionCopy.viewSummary }))
      expect(calls).toEqual([])
      expect(container.querySelector("form, input, textarea, select")).toBeNull()
    } finally {
      globalThis.fetch = original
    }

    const source = ["page.tsx", "demo-player.tsx", "../../lib/demo-script.ts"]
      .map((file) => readFileSync(resolve(demoDir, file), "utf8"))
      .join("\n")
    expect(source).not.toMatch(/fetch\(|XMLHttpRequest|WebSocket|retell|twilio|stripe|supabase|mediaDevices/i)
    expect(source).not.toMatch(/gtag|googletagmanager|sendTelloyaLeadConversion|generate_lead|dataLayer/)
  })

  it("exposes named controls, moves focus, and accepts arrow keys", () => {
    render(<DemoPage />)
    for (const name of [demoDecisionCopy.seeNext, demoDecisionCopy.previousStep, demoDecisionCopy.replay, demoDecisionCopy.viewSummary]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute("type", "button")
    }
    const player = screen.getByRole("region", { name: "Sample conversation" })
    fireEvent.keyDown(player, { key: "ArrowRight" })
    expect(screen.getByRole("heading", { name: "Your mobile rings" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: demoDecisionCopy.answer })).toHaveFocus()
    fireEvent.keyDown(player, { key: "ArrowRight" })
    expect(screen.getByRole("heading", { name: "Your mobile rings" })).toBeInTheDocument()
    fireEvent.keyDown(player, { key: "ArrowLeft" })
    expect(screen.getByRole("heading", { name: demoExistingCall.title })).toBeInTheDocument()
  })

  it("keeps the sample readable when motion is reduced", () => {
    const css = readFileSync(resolve(demoDir, "demo.module.css"), "utf8")
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/)
    expect(css).toMatch(/animation:\s*none !important/)
    expect(css).toMatch(/\.beat,\s*\.summary \{[^}]*opacity:\s*1/)
    expect(css).toMatch(/\.controls button:focus/)
    expect(css).toMatch(/\.summary \.sceneTitle:focus/)
    render(<DemoPage />)
    expect(screen.getByRole("note")).toBeVisible()
    expect(screen.getByText(DEMO_DISCLOSURE)).toBeVisible()
    fireEvent.click(screen.getByRole("button", { name: "View the lead summary" }))
    expect(screen.getByText(demoLead.serviceRequested)).toBeVisible()
  })

  it("defines desktop, tablet, and mobile layouts", () => {
    const css = readFileSync(resolve(demoDir, "demo.module.css"), "utf8")
    expect(css).toMatch(/grid-template-columns:\s*240px minmax\(0, 1fr\)/)
    expect(css).toMatch(/@media \(max-width: 1024px\)/)
    expect(css).toMatch(/@media \(max-width: 640px\)/)
    expect(css).toMatch(/flex-direction:\s*column/)
    expect(css).toMatch(/min-height:\s*44px/)
    expect(css).toMatch(/\.walkthrough \{[^}]*scroll-margin-top:\s*128px/)
    expect(css).toMatch(/\.inPageCta/)
    expect(css).toMatch(/:focus-visible/)
    expect(css).toMatch(/\.methodTabs/)
    expect(css).toMatch(/\.decisionRow/)
    expect(css).toMatch(/grid-template-columns:\s*1fr/)
  })
})

describe("demo connection-method journeys", () => {
  it("shows both tabs and dedicated notes only when the feature flag is passed in", () => {
    const { unmount } = render(<DemoExperience />)
    expect(screen.queryByRole("tab")).not.toBeInTheDocument()
    expect(screen.queryByText(demoMethodTabs.dedicated.support)).not.toBeInTheDocument()
    expect(screen.queryByText(demoDedicatedNotes[0])).not.toBeInTheDocument()
    unmount()

    render(<DemoExperience managedEnabled />)
    expect(screen.getByRole("tab", { name: new RegExp(demoMethodTabs.existing.label) })).toHaveAttribute("aria-selected", "true")
    expect(screen.getByRole("tab", { name: new RegExp(demoMethodTabs.dedicated.label) })).toHaveAttribute("aria-selected", "false")
    expect(screen.getByText(demoMethodTabs.dedicated.support)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("tab", { name: new RegExp(demoMethodTabs.dedicated.label) }))
    expect(screen.getByRole("heading", { name: demoDedicatedCall.title })).toBeInTheDocument()
    expect(screen.getByText(demoDedicatedNotes[0])).toBeInTheDocument()
    expect(screen.getByText(new RegExp(`${managedBusinessNumberAddon.routingMinutesPerPeriod.toLocaleString("en-GB")} eligible UK mobile routing minutes`))).toBeInTheDocument()
  })

  it("restarts when switching tabs mid-conversation", () => {
    render(<DemoExperience managedEnabled />)
    openExistingRing()
    fireEvent.click(screen.getByRole("button", { name: demoDecisionCopy.busy }))
    clickNextStep()
    expect(screen.getByText(demoReceptionBeats[0].text)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("tab", { name: new RegExp(demoMethodTabs.dedicated.label) }))
    expect(screen.getByRole("heading", { name: demoDedicatedCall.title })).toBeInTheDocument()
    expect(screen.queryByText(demoReceptionBeats[0].text)).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: demoDecisionCopy.seeNext })).toBeEnabled()
  })

  it("hides the lead summary after answering on the existing-number tab and returns to the ring decision", () => {
    render(<DemoExperience managedEnabled />)
    openExistingRing()
    fireEvent.click(screen.getByRole("button", { name: demoDecisionCopy.answer }))
    expectAnsweredBranchWithoutSummary()
    fireEvent.click(screen.getByRole("button", { name: demoDecisionCopy.exploreBusy }))
    expectRingDecision()
    expect(screen.getByRole("button", { name: demoDecisionCopy.answer })).toHaveFocus()
  })

  it("walks the dedicated number answer and receptionist paths", () => {
    render(<DemoExperience managedEnabled />)
    openDedicatedRing()
    expect(screen.getByRole("heading", { name: "Your mobile rings" })).toBeInTheDocument()
    expect(screen.getByText("Step 3 of 11")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: demoDecisionCopy.answer }))
    expectAnsweredBranchWithoutSummary()
    expect(screen.getAllByText(demoAnsweredCopy.dedicated.body).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole("button", { name: demoDecisionCopy.exploreBusy }))
    expectRingDecision()
    expect(screen.getByRole("button", { name: demoDecisionCopy.answer })).toHaveFocus()
    expect(screen.getByRole("button", { name: demoDecisionCopy.viewSummary })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: demoDecisionCopy.busy }))
    clickNextStep()
    for (const beat of demoReceptionBeats) {
      expect(screen.getByText(beat.text)).toBeInTheDocument()
      clickNextStep()
    }
    expect(screen.getByRole("heading", { name: "Lead summary for Hartley Plumbing" })).toBeInTheDocument()
    expect(screen.getByText("Telloya connects")).toBeInTheDocument()
  })
})

describe("demo links and launch boundaries", () => {
  it("links the homepage and how-it-works page without changing the homepage hero", () => {
    const { container, unmount } = render(<HomePage />)
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Don't Let Missed Calls")
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Cost You Customers.")
    expect(screen.queryByText("Never Misses a Call")).not.toBeInTheDocument()
    expect(screen.getAllByRole("link", { name: /Request a personalised demo/i }).every(
      (link) => link.getAttribute("href") === "/enquire?intent=personalised-demo",
    )).toBe(true)
    expect(screen.getAllByRole("link", { name: "Enquire about Telloya" }).every((link) => link.getAttribute("href") === "/enquire")).toBe(true)
    expect(container.querySelector("img")?.getAttribute("src")).toContain("telloya-hero-illustration")
    expect(screen.getByRole("link", { name: "See a Sample Conversation" })).toHaveAttribute("href", "/demo")
    unmount()

    render(<HowItWorks />)
    expect(screen.getByRole("link", { name: "See a Sample Conversation" })).toHaveAttribute("href", "/demo")
    expect(screen.getByRole("link", { name: /Enquire now/i })).toHaveAttribute("href", "/enquire")
  })

  it("keeps pre-launch indexing and enquiry submission closed", async () => {
    expect(getEnquiryCapabilities({}).submissionEnabled).toBe(false)
    expect(isSitePublic({})).toBe(false)
    expect(isSitePublic({ VERCEL_ENV: "production", TELLOYA_LAUNCHED: "false" })).toBe(false)
    const sitemap = (await import("@/app/sitemap")).default
    const original = process.env
    process.env = { ...original, VERCEL_ENV: "production", TELLOYA_LAUNCHED: "false" }
    expect(sitemap()).toEqual([])
    process.env = { ...original, VERCEL_ENV: "preview", TELLOYA_LAUNCHED: "true" }
    expect(sitemap()).toEqual([])
    process.env = original
  })
})
