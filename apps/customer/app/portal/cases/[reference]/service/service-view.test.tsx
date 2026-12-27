// @vitest-environment jsdom
import React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { pdfPlainText } from "../../../../../../../lib/commercial/agreement-pdf"
import PortalLayout from "../../../layout"
import { ServiceUnavailable, ServiceView } from "./service-view"
import type { CustomerCaseService, ServiceAction, ServiceAgreement, ServiceQuote } from "@/lib/portal/service/parse"

const refresh = vi.hoisted(() => vi.fn())
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/portal/cases/PR-26-ABCDEF/service",
  useRouter: () => ({ push: vi.fn(), refresh }),
}))

const selector = `ca-${"ab".repeat(32)}`
const agreementSelector = `ca-${"cd".repeat(32)}`
const revokeSelector = `ca-${"12".repeat(32)}`
const validUntil = "2026-11-01T12:00:00.000Z"
const acceptedAt = "2026-10-02T12:00:00.000Z"

function quote(overrides: Partial<ServiceQuote> = {}): ServiceQuote {
  return {
    reference: "QT-26-ABCDEF",
    serviceName: "Guided profile help",
    scope: "We prepare the profile relaunch for this location.",
    exclusions: "Directory listings outside this location are excluded.",
    successDefinition: "Success means the profile is submitted for reinstatement.",
    standardAmountMinor: 29900,
    discountAmountMinor: 0,
    quotedAmountMinor: 29900,
    taxAmountMinor: 0,
    totalAmountMinor: 29900,
    currency: "GBP",
    taxBehaviour: "NOT_APPLICABLE",
    paymentTiming: "You pay the quoted amount before work starts.",
    validUntil,
    termsReference: "The service terms sent with this quote apply.",
    serviceCode: "GUIDED_RELAUNCH",
    paymentModel: "UPFRONT",
    commercialAgreementVersion: null,
    commercialAgreementHash: null,
    commercialAgreementBody: null,
    commercialAgreementReady: false,
    status: "offered",
    orderReference: null,
    acceptedAt: null,
    paymentNext: null,
    canAccept: true,
    ...overrides,
  }
}

function agreement(overrides: Partial<ServiceAgreement> = {}): ServiceAgreement {
  return {
    title: "ProfileRelaunch Service Agreement",
    body: "The complete agreement body the customer must read before agreeing.",
    scope: "This agreement covers only the case described here.",
    versionNumber: 2,
    status: "review",
    acceptedAt: null,
    canAccept: true,
    canDecline: true,
    ...overrides,
  }
}

function action(kind: ServiceAction["kind"], value: string, target: ServiceAction["target"] = null): ServiceAction {
  return { selector: value, kind, target }
}

function view(overrides: Partial<CustomerCaseService> = {}): CustomerCaseService {
  return {
    found: true,
    case: {
      reference: "PR-26-ABCDEF",
      businessName: "Harbour Bakery",
      locationName: "High Street",
      serviceTrack: "GUIDED",
    },
    quote: quote(),
    serviceAgreement: agreement(),
    casePermission: agreement({
      title: "Case management permission",
      body: "This permission lets ProfileRelaunch manage this case only.",
      scope: "The permission is limited to the stored case scope.",
      canAccept: false,
      canDecline: false,
      status: "unavailable",
    }),
    actions: [action("quote", selector), action("service_agreement", agreementSelector)],
    googleAccess: null,
    ...overrides,
  }
}

const fetchMock = vi.fn()

beforeEach(() => {
  refresh.mockReset()
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
  vi.stubGlobal("crypto", { randomUUID: () => "44444444-4444-4444-8444-444444444444" })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("service and permissions", () => {
  it("shows an offered quote, the agreement text, and no payment or revoke control", async () => {
    render(await PortalLayout({ children: <ServiceView service={view()} />}))
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1)
    expect(screen.getByRole("heading", { level: 1, name: "Service and permissions" })).toBeTruthy()
    expect(screen.getAllByText("PR-26-ABCDEF").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Harbour Bakery").length).toBeGreaterThan(0)
    expect(screen.getAllByText("High Street").length).toBeGreaterThan(0)
    expect(screen.getByText("Guided Relaunch")).toBeTruthy()
    expect(screen.getByText("QT-26-ABCDEF")).toBeTruthy()
    expect(screen.getAllByText("£299.00").length).toBeGreaterThan(0)
    expect(screen.getByText("Total price, inclusive of any applicable taxes. No additional taxes or mandatory fees charged by ProfileRelaunch.")).toBeTruthy()
    expect(screen.getByText("We prepare the profile relaunch for this location.")).toBeTruthy()
    expect(screen.getByText("Directory listings outside this location are excluded.")).toBeTruthy()
    expect(screen.queryByText("Success means the profile is submitted for reinstatement.")).toBeNull()
    expect(screen.queryByRole("heading", { name: "What counts as success" })).toBeNull()
    expect(screen.queryByText("No discount")).toBeNull()
    expect(screen.getByText("You pay the quoted amount before work starts.")).toBeTruthy()
    expect(screen.getByText("The service terms sent with this quote apply.")).toBeTruthy()
    expect(screen.getByText("The complete agreement body the customer must read before agreeing.")).toBeTruthy()
    expect(screen.getByRole("checkbox", { name: "I have read and agree to this Service Agreement." })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Withdraw this agreement" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Withdraw this permission" })).toBeNull()
    expect(screen.getByRole("link", { name: "Payments" })).toHaveAttribute("href", "/portal/payments")
    expect(screen.getByRole("link", { name: "Relaunch Guard" })).toHaveAttribute("href", "/portal/guard")
    expect(screen.getByRole("link", { name: "Messages" })).toHaveAttribute("href", "/portal/messages")
    expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute("href", "/portal/account")
    expect(screen.queryByText(/Stripe|PaymentIntent|checkout|card number/i)).toBeNull()
    const html = document.body.innerHTML
    expect(html).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)
    expect(html).not.toContain("action-secret")
    expect(html).not.toMatch(/secure-link|token_hash|stripe_/i)
  })

  it("renders a discounted exclusive quote without raw tax enums", async () => {
    render(<ServiceView service={view({
      quote: quote({
        standardAmountMinor: 29900,
        discountAmountMinor: 5980,
        quotedAmountMinor: 23920,
        taxAmountMinor: 4784,
        totalAmountMinor: 28704,
        taxBehaviour: "EXCLUSIVE",
        currency: "GBP",
      }),
      serviceAgreement: null,
      casePermission: null,
      actions: [action("quote", selector)],
    })} />)
    expect(screen.getByText("£59.80")).toBeTruthy()
    expect(screen.getByText("£239.20")).toBeTruthy()
    expect(screen.getByText("£47.84")).toBeTruthy()
    expect(screen.getByText("£287.04")).toBeTruthy()
    expect(screen.getByText("The total shown is the amount recorded on this quote.")).toBeTruthy()
    expect(screen.getByText("Recorded tax")).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/EXCLUSIVE|UNCONFIRMED|tax_behaviour/)
  })

  it("shows an accepted quote and the email payment step without an accept button", async () => {
    render(<ServiceView service={view({
      quote: quote({
        status: "accepted",
        canAccept: false,
        acceptedAt,
        orderReference: "SO-26-ABCDEF",
        paymentNext: "payment",
      }),
      actions: [],
    })} />)
    expect(screen.getByText("You accepted this quote on 2 October 2026.")).toBeTruthy()
    expect(screen.getByText("SO-26-ABCDEF")).toBeTruthy()
    expect(screen.getByText("Payment is the next step. Continue in Payments in the customer portal.")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Open payments for PR-26-ABCDEF" })).toHaveAttribute("href", "/portal/cases/PR-26-ABCDEF/payments")
    expect(screen.queryByRole("button", { name: "Accept this quote" })).toBeNull()
    expect(screen.getByText("Agreed price")).toBeTruthy()
    expect(screen.getByText(/for the current amount due/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "Payments" })).toHaveAttribute("href", "/portal/cases/PR-26-ABCDEF/payments")
    expect(screen.queryByText("Amount due today")).toBeNull()
    expect(screen.getByText("Accepted quotation — open the full wording")).toBeTruthy()
  })

  it("keeps the compact accepted quotation after later setup is complete", async () => {
    render(<ServiceView service={view({
      quote: quote({
        status: "accepted",
        canAccept: false,
        acceptedAt,
        orderReference: "SO-26-ABCDEF",
        paymentNext: null,
      }),
      serviceAgreement: agreement({ status: "accepted", canAccept: false, canDecline: false, acceptedAt }),
      casePermission: agreement({
        title: "Case management permission",
        body: "This permission lets ProfileRelaunch manage this case only.",
        scope: "The permission is limited to the stored case scope.",
        status: "accepted",
        acceptedAt,
        canAccept: false,
        canDecline: false,
      }),
      actions: [],
    })} workStage="PREPARATION" />)
    expect(screen.getByText("Agreed price")).toBeTruthy()
    expect(screen.getByText("Accepted quotation — open the full wording")).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Quoted amount" })).toBeNull()
  })

  it("shows declined and expired quotes without an accept control", async () => {
    const { rerender } = render(<ServiceView service={view({
      quote: quote({ status: "declined", canAccept: false }),
      actions: [],
    })} />)
    expect(screen.getByText("You declined this quote.")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Accept this quote" })).toBeNull()
    rerender(<ServiceView service={view({
      quote: quote({ status: "expired", canAccept: false }),
      actions: [],
    })} />)
    expect(screen.getByText("This quote has expired.")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Accept this quote" })).toBeNull()
  })

  it("hides quote acceptance when tax is unconfirmed", async () => {
    render(<ServiceView service={view({
      quote: quote({ taxBehaviour: "UNCONFIRMED", canAccept: false }),
      actions: [action("quote", selector)],
    })} />)
    expect(screen.getByText("This quote is not ready to accept.")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Accept this quote" })).toBeNull()
    expect(screen.getByRole("button", { name: "Decline this quote" })).toBeTruthy()
  })

  it("shows stored scope without the trailing wording version line", async () => {
    render(<ServiceView service={view({
      serviceAgreement: null,
      casePermission: null,
      actions: [],
      quote: quote({
        scope: "We prepare the profile relaunch for this location.\n\nStandard wording version SCOPE-2026-10-21.3.",
        canAccept: false,
      }),
    })} />)
    expect(screen.getByText("We prepare the profile relaunch for this location.")).toBeTruthy()
    expect(document.body.textContent).not.toContain("Standard wording version")
  })

  it("requires an explicit agreement acknowledgement before acceptance", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ status: "success" }) })
    render(<ServiceView service={view()} />)
    const checkbox = screen.getByRole("checkbox", { name: "I have read and agree to this Service Agreement." })
    const continueButton = screen.getByRole("button", { name: "Continue with the Service Agreement" })
    expect(continueButton).toBeDisabled()
    fireEvent.click(checkbox)
    fireEvent.click(continueButton)
    fireEvent.click(screen.getByRole("button", { name: "Confirm acceptance" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe("/api/portal/service")
    expect(JSON.parse(String(init.body))).toEqual({
      reference: "PR-26-ABCDEF",
      selector: agreementSelector,
      operation: "accept_agreement",
      confirmation: { accepted: true },
    })
    expect((init.headers as Record<string, string>)["idempotency-key"]).toBe("44444444-4444-4444-8444-444444444444")
    expect(refresh).toHaveBeenCalled()
  })

  it("states the effect of declining an agreement and does not cancel an order in the copy", async () => {
    render(<ServiceView service={view()} />)
    fireEvent.click(screen.getByRole("button", { name: /^Decline$/ }))
    expect(screen.getByText("Declining this Service Agreement means you do not agree to it. It does not cancel a service order.")).toBeTruthy()
  })

  it("shows an accepted permission and a withdrawal only when a revocation action exists", async () => {
    const { rerender } = render(<ServiceView service={view({
      casePermission: agreement({
        title: "Case management permission",
        body: "This permission lets ProfileRelaunch manage this case only.",
        scope: "The permission is limited to the stored case scope.",
        status: "accepted",
        acceptedAt,
        canAccept: false,
        canDecline: false,
      }),
      actions: [],
    })} />)
    expect(screen.getByText("You accepted this case management permission on 2 October 2026.")).toBeTruthy()
    expect(screen.getByText("This permission lets ProfileRelaunch manage this case only.")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Withdraw this permission" })).toBeNull()
    rerender(<ServiceView service={view({
      casePermission: agreement({
        title: "Case management permission",
        body: "This permission lets ProfileRelaunch manage this case only.",
        scope: "The permission is limited to the stored case scope.",
        status: "accepted",
        acceptedAt,
        canAccept: false,
        canDecline: false,
      }),
      actions: [action("revocation", revokeSelector, "case_permission")],
    })} />)
    fireEvent.click(screen.getByRole("button", { name: "Withdraw this permission" }))
    expect(screen.getByText("Withdrawing this permission stops ProfileRelaunch using it. It does not cancel a service order.")).toBeTruthy()
  })

  it("shows a busy decline, then the server message, and retries with the same key", async () => {
    let release: (value: unknown) => void = () => {}
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
    render(<ServiceView service={view({ serviceAgreement: null, casePermission: null, actions: [action("quote", selector)] })} />)
    fireEvent.click(screen.getByRole("button", { name: "Decline this quote" }))
    fireEvent.click(screen.getByRole("button", { name: "Confirm decline" }))
    expect(screen.getByRole("button", { name: "Declining quote" })).toBeDisabled()
    release({ ok: false, json: async () => ({ message: "This page is out of date. Refresh it and try again." }) })
    expect(await screen.findByRole("alert")).toHaveTextContent("This page is out of date. Refresh it and try again.")
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ message: "We couldn't complete that step. Please try again shortly." }) })
    fireEvent.click(screen.getByRole("button", { name: "Confirm decline" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    const first = (fetchMock.mock.calls[0][1] as RequestInit).headers as Record<string, string>
    const second = (fetchMock.mock.calls[1][1] as RequestInit).headers as Record<string, string>
    expect(first["idempotency-key"]).toBe(second["idempotency-key"])
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't complete that step. Please try again shortly.")
    expect(screen.queryByText("You declined this quote.")).toBeNull()
  })

  it("shows the bound agreement before the acknowledgements and can save it", async () => {
    const hash = "0a8da28dfddcbab53daf037ba952b2f55c5cbf1d4122bebfbcdc285e36c43bc4"
    const body = "ProfileRelaunch Ltd — Paid-service agreement\n\nThe quotation states the scope, exclusions and the 48-hour success definition."
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:agreement")
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ status: "success" }) })
    render(<ServiceView service={view({
      serviceAgreement: null,
      casePermission: null,
      actions: [action("quote", selector)],
      quote: quote({
        commercialAgreementVersion: "PS-2026-10-14.2",
        commercialAgreementHash: hash,
        commercialAgreementBody: body,
        commercialAgreementReady: true,
      }),
    })} />)
    expect(screen.getByRole("article", { name: "Paid-service agreement" })).toHaveTextContent("48-hour success definition")
    expect(document.body.textContent).not.toContain(hash)
    expect(document.body.textContent).not.toContain("SHA-256")
    expect(screen.getByRole("heading", { name: "Scope" })).toBeTruthy()
    expect(screen.getByText("We prepare the profile relaunch for this location.")).toBeTruthy()
    expect(screen.queryByRole("link", { name: /terms/i })).toBeNull()
    expect(document.body.innerHTML).not.toContain('href="/terms"')
    const purposeBefore = screen.queryByRole("checkbox", { name: /acting for the business named on this quotation/ })
    expect(purposeBefore).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Download the agreement as a PDF" }))
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    const downloaded = new Uint8Array(await (createObjectURL.mock.calls[0][0] as Blob).arrayBuffer())
    expect(pdfPlainText(downloaded)).toContain("48-hour success definition")
    expect(pdfPlainText(downloaded)).not.toContain("SHA-256")
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:agreement")
    createObjectURL.mockRestore()
    revokeObjectURL.mockRestore()
    fireEvent.click(screen.getByRole("button", { name: "Accept this quote" }))
    const purpose = screen.getByRole("checkbox", { name: /acting for the business named on this quotation/ })
    const terms = screen.getByRole("checkbox", { name: /agreement shown above/ })
    expect(terms).not.toHaveAccessibleName(/SHA-256|PS-2026-10-14\.2/)
    const confirm = screen.getByRole("button", { name: "Confirm acceptance" })
    expect(purpose).not.toBeChecked()
    expect(terms).not.toBeChecked()
    expect(confirm).toBeDisabled()
    fireEvent.click(purpose)
    expect(confirm).toBeDisabled()
    fireEvent.click(terms)
    expect(confirm).toBeEnabled()
    fireEvent.click(confirm)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))).toMatchObject({
      operation: "accept_quote",
      confirmation: {
        accepted: true,
        businessPurpose: { accepted: true },
        terms: { accepted: true, version: "PS-2026-10-14.2", hash },
        feeBasis: null,
      },
    })
  })

  it("fails closed when the bound agreement is not available", async () => {
    render(<ServiceView service={view({
      serviceAgreement: null,
      casePermission: null,
      actions: [action("quote", selector)],
      quote: quote({
        commercialAgreementVersion: "PS-2026-10-14.2",
        commercialAgreementHash: "0a8da28dfddcbab53daf037ba952b2f55c5cbf1d4122bebfbcdc285e36c43bc4",
        commercialAgreementBody: null,
        commercialAgreementReady: false,
        canAccept: false,
      }),
    })} />)
    expect(screen.getByText(/commercial agreement bound to it is not available/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Accept this quote" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Download the agreement as a PDF" })).toBeNull()
    expect(document.body.innerHTML).not.toContain('href="/terms"')
  })

  it("keeps a Guided summary on the purchased service and still shows the full bound agreement", async () => {
    render(<ServiceView service={view({
      serviceAgreement: null,
      casePermission: null,
      actions: [],
      quote: quote({
        serviceName: "Guided Relaunch",
        scope: "Guided Relaunch (£99 upfront). The final customer price is £99 upfront. We prepare the profile work.",
        exclusions: "Managed success fees are payable only when the defined successful outcome is achieved under the service terms. This quote does not include Relaunch Guard.",
        successDefinition: "This is an upfront guided recovery service.",
        paymentTiming: "The quoted amount is payable later through the payment workflow. Accepting this quote does not charge a card and is not payment authorisation.",
        standardAmountMinor: 9900,
        quotedAmountMinor: 9900,
        totalAmountMinor: 9900,
        commercialAgreementBody: "ProfileRelaunch Ltd — Paid-service agreement\n\n## 13. Relaunch Guard\n\nRelaunch Guard is £9.99 per month per location.\n\n## 4. Prices and currency\n\nManaged Profile Recovery is a success fee of £299.",
        commercialAgreementVersion: "PS-2026-10-14.2",
        commercialAgreementHash: "0a8da28dfddcbab53daf037ba952b2f55c5cbf1d4122bebfbcdc285e36c43bc4",
        commercialAgreementReady: true,
        canAccept: false,
      }),
    })} />)
    const summary = document.querySelector(".quotation-summary")
    expect(summary?.textContent).toContain("Payable after acceptance, before work starts")
    expect(summary?.textContent).toContain("The quoted amount is payable later through the payment workflow. Accepting this quote does not charge a card and is not payment authorisation.")
    expect(summary?.textContent?.split("The quoted amount is payable later through the payment workflow.").length).toBe(2)
    expect(summary?.textContent).not.toContain("£99.00 is due after you accept this quotation")
    expect(summary?.textContent).toContain("We prepare the profile work.")
    expect(screen.queryByRole("heading", { name: "Overview" })).toBeNull()
    expect(screen.queryByRole("heading", { name: "Your part" })).toBeNull()
    expect(screen.getAllByRole("heading", { name: "When you pay" })).toHaveLength(1)
    expect(summary?.textContent).not.toContain("£9.99")
    expect(summary?.textContent).not.toContain("£299")
    expect(summary?.textContent).not.toContain("No discount")
    expect(summary?.textContent).not.toContain("SHA-256")
    expect(screen.queryByRole("heading", { name: "What counts as success" })).toBeNull()
    const agreement = screen.getByRole("article", { name: "Paid-service agreement" })
    expect(agreement.textContent).toContain("Relaunch Guard is £9.99 per month per location.")
    expect(agreement.textContent).toContain("Managed Profile Recovery is a success fee of £299.")
    expect(agreement.textContent).not.toContain("## ")
    expect(screen.getByRole("heading", { name: "13. Relaunch Guard" })).toBeTruthy()
  })

  it("shows a negotiated scope and exclusion, including amounts", async () => {
    const scope = "Includes specialist preparation budget capped at £50. Ask Mr. Smith — clause 4(a)."
    const exclusions = "Does not include related appeal work charged at £75."
    render(<ServiceView service={view({
      serviceAgreement: null,
      casePermission: null,
      actions: [],
      quote: quote({
        scope,
        exclusions,
        paymentTiming: "Pay £99.00 before work. A holding amount of £25 is not collected.",
      }),
    })} />)
    expect(screen.queryByRole("heading", { name: "Overview" })).toBeNull()
    expect(screen.getByText(scope)).toBeTruthy()
    expect(screen.getByText(exclusions)).toBeTruthy()
    expect(screen.getByText(/holding amount of £25/)).toBeTruthy()
  })

  it("keeps the Managed fee acknowledgement and the Guard recurring acknowledgement", async () => {
    const hash = "0a8da28dfddcbab53daf037ba952b2f55c5cbf1d4122bebfbcdc285e36c43bc4"
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ status: "success" }) })
    render(<ServiceView service={view({
      serviceAgreement: null,
      casePermission: null,
      actions: [action("quote", selector)],
      quote: quote({
        serviceCode: "MANAGED_RELAUNCH",
        serviceName: "Managed Relaunch",
        paymentModel: "SUCCESS_FEE",
        successDefinition: "Success relates to the agreed successful restoration outcome.",
        paymentTiming: "No service fee is charged today.",
        commercialAgreementVersion: "PS-2026-10-14.2",
        commercialAgreementHash: hash,
        commercialAgreementBody: "Managed recovery agreement.",
        commercialAgreementReady: true,
      }),
    })} />)
    expect(screen.getByRole("heading", { name: "What counts as success" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Accept this quote" }))
    fireEvent.click(screen.getByRole("checkbox", { name: /acting for the business named on this quotation/ }))
    fireEvent.click(screen.getByRole("checkbox", { name: /agreement shown above/ }))
    const fee = screen.getByRole("checkbox", { name: /Managed success fee is payable only after documented success/ })
    expect(fee).not.toHaveAccessibleName(/SHA-256/)
    fireEvent.click(fee)
    fireEvent.click(screen.getByRole("button", { name: "Confirm acceptance" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))).toMatchObject({
      confirmation: {
        terms: { accepted: true, version: "PS-2026-10-14.2", hash },
        feeBasis: { accepted: true, kind: "MANAGED_CONTINGENT_SUCCESS_FEE_V1" },
      },
    })
    fetchMock.mockClear()
    cleanup()
    render(<ServiceView service={view({
      serviceAgreement: null,
      casePermission: null,
      actions: [action("quote", selector)],
      quote: quote({
        serviceCode: "RELAUNCH_GUARD",
        serviceName: "Relaunch Guard",
        paymentModel: "RECURRING_MONTHLY",
        successDefinition: "Accepting this quote does not start monitoring and does not take payment.",
        paymentTiming: "Accepting this quote does not start monitoring and does not take payment.",
        standardAmountMinor: 999,
        quotedAmountMinor: 999,
        totalAmountMinor: 999,
        commercialAgreementVersion: "PS-2026-10-14.2",
        commercialAgreementHash: hash,
        commercialAgreementBody: "Guard monitoring agreement.",
        commercialAgreementReady: true,
      }),
    })} />)
    expect(screen.queryByRole("heading", { name: "What counts as success" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Accept this quote" }))
    fireEvent.click(screen.getByRole("checkbox", { name: /acting for the business named on this quotation/ }))
    fireEvent.click(screen.getByRole("checkbox", { name: /agreement shown above/ }))
    fireEvent.click(screen.getByRole("checkbox", { name: /monthly billing for Relaunch Guard/ }))
    fireEvent.click(screen.getByRole("button", { name: "Confirm acceptance" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))).toMatchObject({
      confirmation: {
        terms: { accepted: true, version: "PS-2026-10-14.2", hash },
        feeBasis: { accepted: true, kind: "GUARD_RECURRING_CONSENT_V1", amountMinor: 999 },
      },
    })
  })

  it("uses a calm unavailable state", async () => {
    render(<ServiceUnavailable />)
    expect(screen.getByRole("heading", { level: 1, name: "We couldn't load service details" })).toBeTruthy()
  })

  it("puts the outstanding operational agreement first and does not tick pending setup items", async () => {
    render(<ServiceView service={view({
      case: {
        reference: "RV-26-QATEST",
        businessName: "North Harbour Clinic",
        locationName: "High Street",
        serviceTrack: "MANAGED",
      },
      quote: quote({
        status: "accepted",
        canAccept: false,
        acceptedAt,
        orderReference: "SO-26-ABCDEF",
        paymentNext: null,
      }),
      serviceAgreement: agreement(),
      casePermission: agreement({
        title: "Case management permission",
        body: "This permission lets ProfileRelaunch manage this case only.",
        scope: "The permission is limited to the stored case scope.",
        status: "review",
        canAccept: false,
        canDecline: false,
      }),
      actions: [action("service_agreement", agreementSelector)],
    })} workStage="AUTHORIZATION_REQUIRED" />)
    expect(screen.getByRole("heading", { name: "Service setup" })).toBeTruthy()
    expect(screen.getByText("Quotation accepted")).toBeTruthy()
    expect(screen.getByText(/Service agreement still required/)).toBeTruthy()
    expect(screen.getByText("Case-management permission still required")).toBeTruthy()
    expect(screen.getByText("Google Manager access — status not yet confirmed")).toBeTruthy()
    expect(screen.queryByText(/waiting for ProfileRelaunch/)).toBeNull()
    const agreementHeading = screen.getByRole("heading", { name: "Service agreement" })
    const quoteHeading = screen.getByRole("heading", { name: "Your quotation" })
    expect(agreementHeading.compareDocumentPosition(quoteHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText("Accepted quotation — open the full wording")).toBeTruthy()
    const pending = document.querySelectorAll(".service-setup-item.is-pending, .service-setup-item.is-current")
    expect(pending.length).toBeGreaterThan(0)
    for (const item of pending) {
      expect(item.textContent).not.toMatch(/^✓/)
      expect(item.className).not.toContain("is-completed")
    }
  })

  it("does not treat stored activation stages as current Google access", () => {
    render(<ServiceView service={view({
      case: {
        reference: "RV-26-QATEST",
        businessName: "North Harbour Clinic",
        locationName: "High Street",
        serviceTrack: "MANAGED",
      },
      quote: quote({
        status: "accepted",
        canAccept: false,
        acceptedAt,
        orderReference: "SO-26-ABCDEF",
        paymentNext: null,
      }),
      serviceAgreement: agreement({ status: "accepted", canAccept: false, canDecline: false, acceptedAt }),
      casePermission: agreement({
        title: "Case management permission",
        body: "This permission lets ProfileRelaunch manage this case only.",
        scope: "The permission is limited to the stored case scope.",
        status: "accepted",
        acceptedAt,
        canAccept: false,
        canDecline: false,
      }),
      actions: [],
    })} workStage="READY_TO_SUBMIT" />)
    expect(screen.getByText("Google Manager access — status not yet confirmed")).toBeTruthy()
    expect(screen.getByText(/Historical service activation recorded/)).toBeTruthy()
    const completed = [...document.querySelectorAll(".service-setup-item.is-completed")].map(item => item.textContent)
    expect(completed.join(" ")).not.toMatch(/Google Manager access/)
    expect(completed.join(" ")).not.toMatch(/Service activation/)
  })

  it("does not infer Not required yet when a historically activated case has no permission record", () => {
    render(<ServiceView service={view({
      case: {
        reference: "RV-26-QATEST",
        businessName: "North Harbour Clinic",
        locationName: "High Street",
        serviceTrack: "MANAGED",
      },
      quote: quote({
        status: "accepted",
        canAccept: false,
        acceptedAt,
        orderReference: "SO-26-ABCDEF",
        paymentNext: null,
      }),
      serviceAgreement: null,
      casePermission: null,
      actions: [],
    })} workStage="READY_TO_SUBMIT" />)
    expect(screen.getByText("Google Manager access — status not yet confirmed")).toBeTruthy()
    expect(screen.queryByText("Google Manager access not required yet")).toBeNull()
    cleanup()
    render(<ServiceView service={view({
      case: {
        reference: "RV-26-QATEST",
        businessName: "North Harbour Clinic",
        locationName: "High Street",
        serviceTrack: "MANAGED",
      },
      quote: quote({
        status: "accepted",
        canAccept: false,
        acceptedAt,
        orderReference: "SO-26-ABCDEF",
        paymentNext: null,
      }),
      serviceAgreement: null,
      casePermission: null,
      googleAccess: { status: "unverified" },
      actions: [],
    })} workStage="READY_TO_SUBMIT" />)
    expect(screen.getByText("Google Manager access not verified")).toBeTruthy()
    expect(screen.queryByText("Google Manager access not required yet")).toBeNull()
  })

  it("shows verified and revoked Google access from the case record", () => {
    render(<ServiceView service={view({
      case: {
        reference: "RV-26-QATEST",
        businessName: "North Harbour Clinic",
        locationName: "High Street",
        serviceTrack: "MANAGED",
      },
      quote: quote({
        status: "accepted",
        canAccept: false,
        acceptedAt,
        orderReference: "SO-26-ABCDEF",
        paymentNext: null,
      }),
      serviceAgreement: agreement({ status: "accepted", canAccept: false, canDecline: false, acceptedAt }),
      casePermission: agreement({
        title: "Case management permission",
        body: "This permission lets ProfileRelaunch manage this case only.",
        scope: "The permission is limited to the stored case scope.",
        status: "accepted",
        acceptedAt,
        canAccept: false,
        canDecline: false,
      }),
      actions: [],
      googleAccess: { status: "verified" },
    })} workStage="READY_TO_SUBMIT" />)
    expect(screen.getByText("Google Manager access verified")).toBeTruthy()
    expect(screen.getByText(/Historical service activation recorded/)).toBeTruthy()
    cleanup()
    render(<ServiceView service={view({
      case: {
        reference: "RV-26-QATEST",
        businessName: "North Harbour Clinic",
        locationName: "High Street",
        serviceTrack: "MANAGED",
      },
      quote: quote({
        status: "accepted",
        canAccept: false,
        acceptedAt,
        orderReference: "SO-26-ABCDEF",
        paymentNext: null,
      }),
      serviceAgreement: agreement({ status: "accepted", canAccept: false, canDecline: false, acceptedAt }),
      casePermission: agreement({
        title: "Case management permission",
        body: "This permission lets ProfileRelaunch manage this case only.",
        scope: "The permission is limited to the stored case scope.",
        status: "accepted",
        acceptedAt,
        canAccept: false,
        canDecline: false,
      }),
      actions: [],
      googleAccess: { status: "revoked" },
    })} workStage="FINISHED" />)
    expect(screen.getByText("Google Manager access revoked")).toBeTruthy()
    expect(screen.queryByText("Google Manager access verified")).toBeNull()
  })

  it("does not present Managed Google or permission requirements as required on Guided", () => {
    render(<ServiceView service={view({
      quote: quote({
        status: "accepted",
        canAccept: false,
        acceptedAt,
        orderReference: "SO-26-ABCDEF",
        paymentNext: null,
      }),
      serviceAgreement: null,
      casePermission: null,
      actions: [],
    })} />)
    expect(screen.getByText("Quotation accepted")).toBeTruthy()
    expect(screen.queryByText("Case-management permission still required")).toBeNull()
    expect(screen.queryByText("Google Manager access verification")).toBeNull()
    expect(screen.queryByText("Service activation")).toBeNull()
  })

  it("shows revoked and declined operational records instead of accepted", () => {
    render(<ServiceView service={view({
      case: {
        reference: "RV-26-QATEST",
        businessName: "North Harbour Clinic",
        locationName: "High Street",
        serviceTrack: "MANAGED",
      },
      quote: quote({
        status: "accepted",
        canAccept: false,
        acceptedAt,
        orderReference: "SO-26-ABCDEF",
        paymentNext: null,
      }),
      serviceAgreement: agreement({ status: "revoked", canAccept: false, canDecline: false, acceptedAt }),
      casePermission: agreement({
        title: "Case management permission",
        body: "This permission lets ProfileRelaunch manage this case only.",
        scope: "The permission is limited to the stored case scope.",
        status: "declined",
        canAccept: false,
        canDecline: false,
      }),
      actions: [],
    })} workStage="AUTHORIZATION_REQUIRED" />)
    expect(screen.getByText(/Service agreement revoked/)).toBeTruthy()
    expect(screen.getByText(/Case-management permission declined/)).toBeTruthy()
    expect(screen.queryByText("Service agreement accepted")).toBeNull()
  })
})
