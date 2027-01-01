// @vitest-environment jsdom
import React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import {
  telloyaHostedApprovedAgreementConfirmations,
  telloyaHostedApprovedAgreementVersionRef,
} from "../../../../../../../lib/commercial/telloya-hosted-approved-agreement"
import {
  telloyaProposedAgreementConfirmations,
  telloyaProposedAgreementVersionRef,
} from "../../../../../../../lib/commercial/telloya-proposed-connection-agreement"
import type { ReadyOffer } from "@/lib/portal/onboarding/offer-types"

const push = vi.fn()
const refresh = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }))

import { AcceptOfferForm } from "./accept-form"

const offer: ReadyOffer = {
  status: "ready",
  offerRef: "VC-26-AB2347",
  offerVersion: 2,
  product: "Telloya",
  businessName: "Harbour Bakery",
  locations: ["High Street"],
  guardLocations: [],
  services: ["Telloya"],
  priceMinor: 4900,
  currency: "GBP",
  taxBehaviour: "NOT_APPLICABLE",
  taxMinor: null,
  totalMinor: 4900,
  cadence: "MONTH",
  recurring: true,
  agreement: {
    title: "Telloya service agreement",
    body: "Agreement body.",
    cancellation: "Cancel in writing before the next billing date.",
    versionRef: "TELLOYA-TERMS-1",
    confirmations: [{ key: "business_authority", label: "I can accept this offer for the business." }],
  },
  conditions: {
    tier: "Basic",
    includedMinutes: 120,
    minutesRollover: false,
    baseAmountMinor: 4900,
    guardIncluded: false,
    guardUnitMinor: null,
    guardQuantity: 0,
    overagePermitted: true,
    overageRateMinor: 25,
  },
  nextStep: "Accept the agreement to record this offer.",
}

const telloyaOffer: ReadyOffer = {
  ...offer,
  offerRef: "VC-26-W6WUPJ",
  agreement: {
    title: "Telloya — Paid Service Agreement",
    body: "Agreement body.",
    cancellation: "Cancel in writing before the next billing date.",
    versionRef: telloyaHostedApprovedAgreementVersionRef,
    confirmations: telloyaHostedApprovedAgreementConfirmations.map(item => ({ ...item })),
  },
}

const fetchMock = vi.fn()

beforeEach(() => {
  push.mockReset()
  refresh.mockReset()
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function chooseYesExtraMinutes() {
  fireEvent.click(screen.getByRole("radio", { name: /Yes, allow extra AI receptionist minutes/ }))
}

function chooseNoThanks() {
  fireEvent.click(screen.getByRole("radio", { name: /No, thanks/ }))
}

describe("AcceptOfferForm", () => {
  it("posts explicit agreement, recurring consent, and overage opt-in with a spending cap", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ status: "success" }) })
    render(<AcceptOfferForm offer={offer} />)

    expect(screen.getByText(/does not take a payment or start the service/)).toBeTruthy()
    expect(screen.getByText("No payment is taken at this step.")).toBeTruthy()
    expect(screen.queryByRole("textbox")).toBeNull()
    expect(screen.getByRole("radio", { name: /No, thanks/ })).toBeChecked()
    fireEvent.click(screen.getByLabelText(/I accept the agreement shown above/))
    fireEvent.click(screen.getByLabelText(/I can accept this offer for the business/))
    fireEvent.click(screen.getByLabelText(/I agree to the recurring payment/))
    chooseYesExtraMinutes()
    fireEvent.change(screen.getByRole("textbox", { name: "Maximum additional monthly spend" }), { target: { value: "25.00" } })
    fireEvent.click(screen.getByRole("button", { name: "Accept offer" }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(fetchMock.mock.calls[0][0]).toBe("/api/portal/onboarding/offer")
    expect(init.method).toBe("POST")
    expect((init.headers as Record<string, string>)["idempotency-key"]).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    )
    expect(JSON.parse(String(init.body))).toMatchObject({
      selector: "VC-26-AB2347",
      offerVersion: 2,
      priceMinor: 4900,
      agreementRef: "TELLOYA-TERMS-1",
      agreementAccepted: true,
      recurringConsent: true,
      confirmations: { business_authority: true },
      conditions: {
        tier: "Basic",
        overageOptIn: true,
        overageCapMinor: 2500,
      },
    })
    expect(push).toHaveBeenCalledWith("/portal/onboarding/offer/VC-26-AB2347?product=telloya")
    expect(refresh).toHaveBeenCalled()
  })

  it("sends a null spending cap when additional usage stays opted out", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ status: "success" }) })
    render(<AcceptOfferForm offer={offer} />)
    fireEvent.click(screen.getByLabelText(/I accept the agreement shown above/))
    fireEvent.click(screen.getByLabelText(/I can accept this offer for the business/))
    fireEvent.click(screen.getByLabelText(/I agree to the recurring payment/))
    expect(screen.getByRole("radio", { name: /No, thanks/ })).toBeChecked()
    fireEvent.click(screen.getByRole("button", { name: "Accept offer" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))).toMatchObject({
      agreementAccepted: true,
      recurringConsent: true,
      conditions: {
        overageOptIn: false,
        overageCapMinor: null,
      },
    })
  })

  it("blocks incomplete consent and overage without a spending cap", async () => {
    render(<AcceptOfferForm offer={offer} />)
    fireEvent.click(screen.getByRole("button", { name: "Accept offer" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(/Complete the required confirmations/)
    expect(fetchMock).not.toHaveBeenCalled()

    fireEvent.click(screen.getByLabelText(/I accept the agreement shown above/))
    fireEvent.click(screen.getByLabelText(/I can accept this offer for the business/))
    fireEvent.click(screen.getByLabelText(/I agree to the recurring payment/))
    chooseYesExtraMinutes()
    fireEvent.click(screen.getByRole("button", { name: "Accept offer" }))

    expect(await screen.findByRole("alert")).toHaveTextContent(/Enter a monthly spending cap/)
    expect(fetchMock).not.toHaveBeenCalled()

    chooseNoThanks()
    expect(screen.queryByRole("textbox")).toBeNull()
    cleanup()
    fetchMock.mockResolvedValue({
      ok: false,
      json: async () => ({ message: "This offer changed. Refresh and try again." }),
    })
    render(<AcceptOfferForm offer={offer} />)
    fireEvent.click(screen.getByLabelText(/I accept the agreement shown above/))
    fireEvent.click(screen.getByLabelText(/I can accept this offer for the business/))
    fireEvent.click(screen.getByLabelText(/I agree to the recurring payment/))
    fireEvent.click(screen.getByRole("button", { name: "Accept offer" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(/This offer changed/)
    expect(push).not.toHaveBeenCalled()
  })

  it("does not submit twice while acceptance is pending", async () => {
    const deferred: { resolve: (value: unknown) => void } = {
      resolve: () => undefined,
    }
    fetchMock.mockImplementation(() => new Promise(resolve => { deferred.resolve = resolve }))
    render(<AcceptOfferForm offer={offer} />)
    fireEvent.click(screen.getByLabelText(/I accept the agreement shown above/))
    fireEvent.click(screen.getByLabelText(/I can accept this offer for the business/))
    fireEvent.click(screen.getByLabelText(/I agree to the recurring payment/))
    fireEvent.click(screen.getByRole("button", { name: "Accept offer" }))
    fireEvent.click(screen.getByRole("button", { name: "Recording acceptance" }))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    deferred.resolve({ ok: true, json: async () => ({ status: "success" }) })
    await waitFor(() => expect(push).toHaveBeenCalled())
  })

  it("maps the two Telloya consolidated checkboxes onto the existing consent payload", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ status: "success" }) })
    render(<AcceptOfferForm offer={telloyaOffer} />)

    expect(screen.getAllByRole("checkbox")).toHaveLength(2)
    expect(screen.queryByLabelText(/I accept the agreement shown above/)).toBeNull()
    expect(screen.getByText(/This offer uses your existing number with call forwarding/)).toBeTruthy()
    expect(screen.getByText(/forward calls only when Telloya asks me to/)).toBeTruthy()
    expect(screen.getByLabelText(/I agree to pay £49\.00 per month on a recurring basis/)).toBeTruthy()

    fireEvent.click(screen.getByLabelText(/I accept the service agreement, including cancellation terms/))
    fireEvent.click(screen.getByLabelText(/I agree to pay £49\.00 per month on a recurring basis/))
    fireEvent.click(screen.getByRole("button", { name: "Accept offer" }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))).toMatchObject({
      agreementAccepted: true,
      recurringConsent: true,
      agreementRef: telloyaHostedApprovedAgreementVersionRef,
      confirmations: {
        business_authority: true,
        forwarding_duty: true,
        recurring_payment: true,
      },
      conditions: {
        overageOptIn: false,
        overageCapMinor: null,
      },
    })
  })

  it("keeps the exact -B forwarding_duty wording when Managed Business Number is on a historic offer", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ status: "success" }) })
    render(<AcceptOfferForm offer={{
      ...telloyaOffer,
      services: ["Telloya", "Managed Business Number"],
      conditions: {
        ...telloyaOffer.conditions,
        managedBusinessNumberIncluded: true,
        managedBusinessNumberMinor: 999,
        managedRoutingMinutes: 1000,
      },
    }} />)
    expect(screen.getByText(/This offer uses a Telloya Managed Business Number/)).toBeTruthy()
    expect(screen.getByText("I will forward calls only when Telloya asks me to.")).toBeTruthy()
    expect(screen.queryByText(/I will not configure call forwarding with my telephone provider/)).toBeNull()
    fireEvent.click(screen.getByLabelText(/I accept the service agreement, including cancellation terms/))
    fireEvent.click(screen.getByLabelText(/I agree to pay £49\.00 per month on a recurring basis/))
    fireEvent.click(screen.getByRole("button", { name: "Accept offer" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const historicManaged = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))
    expect(historicManaged.confirmations).toEqual({
      business_authority: true,
      forwarding_duty: true,
      recurring_payment: true,
    })
    expect(historicManaged.conditions).toMatchObject({
      managedBusinessNumberIncluded: true,
      managedBusinessNumberMinor: 999,
      managedRoutingMinutes: 1000,
    })
  })

  it("posts connection_duty from the exact -C label for both telephone connection methods", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ status: "success" }) })
    const connectionOffer: ReadyOffer = {
      ...telloyaOffer,
      agreement: {
        ...telloyaOffer.agreement,
        versionRef: telloyaProposedAgreementVersionRef,
        confirmations: telloyaProposedAgreementConfirmations.map(item => ({ ...item })),
      },
    }
    const connectionLabel = telloyaProposedAgreementConfirmations.find(item => item.key === "connection_duty")!.label
    render(<AcceptOfferForm offer={connectionOffer} />)
    expect(screen.getByText(/This offer uses your existing number with call forwarding/)).toBeTruthy()
    expect(screen.getByText(connectionLabel)).toBeTruthy()
    fireEvent.click(screen.getByLabelText(/I accept the service agreement, including cancellation terms/))
    fireEvent.click(screen.getByLabelText(/I agree to pay £49\.00 per month on a recurring basis/))
    fireEvent.click(screen.getByRole("button", { name: "Accept offer" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))).toMatchObject({
      agreementRef: telloyaProposedAgreementVersionRef,
      confirmations: {
        business_authority: true,
        connection_duty: true,
        recurring_payment: true,
      },
    })
    expect(JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body)).confirmations.forwarding_duty).toBeUndefined()

    cleanup()
    fetchMock.mockClear()
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ status: "success" }) })
    const growthManaged: ReadyOffer = {
      ...connectionOffer,
      services: ["Telloya", "Managed Business Number"],
      priceMinor: 8899,
      totalMinor: 8899,
      conditions: {
        tier: "Growth",
        includedMinutes: 300,
        minutesRollover: false,
        baseAmountMinor: 7900,
        guardIncluded: false,
        guardUnitMinor: null,
        guardQuantity: 0,
        overagePermitted: true,
        overageRateMinor: 25,
        managedBusinessNumberIncluded: true,
        managedBusinessNumberMinor: 999,
        managedRoutingMinutes: 1000,
      },
    }
    render(<AcceptOfferForm offer={growthManaged} />)
    expect(screen.getByText(/This offer uses a Telloya Managed Business Number/)).toBeTruthy()
    expect(screen.getByText(connectionLabel)).toBeTruthy()
    fireEvent.click(screen.getByLabelText(/I accept the service agreement, including cancellation terms/))
    fireEvent.click(screen.getByLabelText(/I agree to pay £88\.99 per month on a recurring basis/))
    fireEvent.click(screen.getByRole("button", { name: "Accept offer" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const posted = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))
    expect(posted.confirmations).toEqual({
      business_authority: true,
      connection_duty: true,
      recurring_payment: true,
    })
    expect(posted.priceMinor).toBe(8899)
    expect(posted.conditions).toMatchObject({
      tier: "Growth",
      baseAmountMinor: 7900,
      managedBusinessNumberIncluded: true,
      managedBusinessNumberMinor: 999,
      managedRoutingMinutes: 1000,
    })
  })

  it("does not add telephone-connection copy to a Complete offer", () => {
    render(<AcceptOfferForm offer={{ ...offer, product: "Complete" }} />)
    expect(screen.queryByText(/This offer uses your existing number with call forwarding/)).toBeNull()
    expect(screen.queryByText(/This offer uses a Telloya Managed Business Number/)).toBeNull()
    expect(screen.getByText(/does not take a payment or start the service/)).toBeTruthy()
    expect(screen.getByText(/Extra-minute choices and confirmations are not saved until you accept/)).toBeTruthy()
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })

  it("does not invent consent when only one consolidated checkbox is ticked", async () => {
    render(<AcceptOfferForm offer={telloyaOffer} />)
    fireEvent.click(screen.getByLabelText(/I accept the service agreement, including cancellation terms/))
    fireEvent.click(screen.getByRole("button", { name: "Accept offer" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(/Complete the required confirmations/)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
