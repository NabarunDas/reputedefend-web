// @vitest-environment jsdom
import React from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))

import {
  TelloyaIssuedOfferSummary,
  TelloyaOfferActions,
  telloyaRevisionPreviewMinor,
  type TelloyaReadyOffer,
} from "./telloya-offer-actions"

afterEach(() => cleanup())

const growthId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const basicId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const locationId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
const amendmentId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"

const willowbrook: TelloyaReadyOffer = {
  availability: "ready",
  subscriptionId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
  offerRef: "VC-26-WILLOW",
  state: "OFFERED",
  version: 2,
  amendments: [],
  planVersionId: growthId,
  amountMinor: 8899,
  tier: "GROWTH",
  includedMinutes: 300,
  managedBusinessNumberIncluded: true,
  managedBusinessNumberAmountMinor: 999,
  managedRoutingMinutes: 1000,
  connectionMethod: "managed_business_number",
  guardQuantity: 0,
  agreementVersionRef: "TELLOYA-REVIEW-2026-12-20-C",
  emailQueued: true,
  emailLifecycle: "QUEUED",
  emailDeliveryStatus: "PROVIDER_ACCEPTED",
  emailRecipient: "alex@willowbrook.test",
  plans: [
    { id: basicId, tier: "BASIC", label: "Basic", amountMinor: 4900, includedMinutes: 120, locationCap: 1 },
    { id: growthId, tier: "GROWTH", label: "Growth", amountMinor: 7900, includedMinutes: 300, locationCap: 1 },
  ],
  locations: [{ id: locationId, name: "Willowbrook salon", selected: false }],
}

describe("Telloya issued offer and revision actions", () => {
  it("prices plan plus Guard plus Managed Business Number", () => {
    expect(telloyaRevisionPreviewMinor(7900, 0, true)).toBe(8899)
    expect(telloyaRevisionPreviewMinor(7900, 1, false)).toBe(8899)
    expect(telloyaRevisionPreviewMinor(7900, 1, true)).toBe(9898)
    expect(telloyaRevisionPreviewMinor(4900, 0, false)).toBe(4900)
  })

  it("summarises the issued Willowbrook commercial offer", () => {
    render(<TelloyaIssuedOfferSummary offer={willowbrook} />)
    const summary = screen.getByRole("region", { name: "Issued offer" })
    expect(summary.textContent).toMatch(/Growth/)
    expect(summary.textContent).toMatch(/300 AI receptionist minutes/)
    expect(summary.textContent).toMatch(/Telloya Managed Business Number/)
    expect(summary.textContent).toMatch(/£9\.99 per month · 1,000 mobile routing minutes/)
    expect(summary.textContent).toMatch(/Not included/)
    expect(summary.textContent).toMatch(/£88\.99/)
    expect(summary.textContent).toMatch(/TELLOYA-REVIEW-2026-12-20-C/)
    expect(summary.textContent).toMatch(/Provider accepted/)
  })

  it("defaults a replacement to the issued selections and previews authorised changes", () => {
    render(<TelloyaOfferActions offer={{
      ...willowbrook,
      amendments: [{ id: amendmentId, status: "REQUESTED", version: 1, text: "Please keep Managed Business Number and add Guard." }],
    }} />)
    expect(screen.getByText(/Please keep Managed Business Number and add Guard/)).toBeTruthy()
    expect((screen.getByRole("combobox", { name: "Approved plan" }) as HTMLSelectElement).value).toBe(growthId)
    expect((screen.getByRole("radio", { name: /Managed Business Number/ }) as HTMLInputElement).checked).toBe(true)
    expect(screen.getByText(/Monthly total £88\.99/)).toBeTruthy()
    fireEvent.click(screen.getByRole("checkbox", { name: "Willowbrook salon" }))
    expect(screen.getByText(/Monthly total £98\.98/)).toBeTruthy()
    fireEvent.click(screen.getByRole("radio", { name: /Existing number/ }))
    expect(screen.getByText(/Monthly total £88\.99/)).toBeTruthy()
    fireEvent.change(screen.getByRole("combobox", { name: "Approved plan" }), { target: { value: basicId } })
    expect(screen.getByText(/Monthly total £58\.99/)).toBeTruthy()
  })
})
