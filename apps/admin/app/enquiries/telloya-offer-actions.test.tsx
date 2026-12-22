// @vitest-environment jsdom
import React from "react"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))

import {
  TelloyaIssuedOfferSummary,
  TelloyaOfferActions,
  resolveTelloyaReplacementPlan,
  telloyaGuardPickerLocations,
  telloyaRevisionPreviewMinor,
  withTelloyaOperatingLocations,
  type TelloyaReadyOffer,
} from "./telloya-offer-actions"

function selectGuardLocation(name: string, include: boolean) {
  const group = screen.getByRole("radiogroup", { name: `Include ${name} in Relaunch Guard` })
  fireEvent.click(within(group).getByRole("radio", { name: include ? "Yes" : "No" }))
}

afterEach(() => cleanup())

const growthId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const basicId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const currentGrowthId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab"
const retiredGrowthId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaac"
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

  it("resolves a replacement against the current approved catalogue and never falls back to Basic", () => {
    const basic = { id: basicId, tier: "BASIC", label: "Basic", amountMinor: 4900, includedMinutes: 120, locationCap: 1 }
    const liveGrowth = { id: currentGrowthId, tier: "GROWTH", label: "Growth", amountMinor: 7900, includedMinutes: 300, locationCap: 1 }
    expect(resolveTelloyaReplacementPlan(growthId, "GROWTH", [basic, { ...liveGrowth, id: growthId }])).toEqual({
      status: "current",
      plan: { ...liveGrowth, id: growthId },
    })
    expect(resolveTelloyaReplacementPlan(retiredGrowthId, "GROWTH", [basic, liveGrowth])).toEqual({
      status: "equivalent",
      plan: liveGrowth,
    })
    expect(resolveTelloyaReplacementPlan(retiredGrowthId, "GROWTH", [basic])).toEqual({
      status: "required",
      plan: null,
    })
    expect(resolveTelloyaReplacementPlan(retiredGrowthId, "GROWTH", [
      basic,
      liveGrowth,
      { ...liveGrowth, id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaad", locationCap: 2 },
    ])).toEqual({ status: "required", plan: null })
  })

  it("passes known operating-location status into Guard selection and omits it when unknown", () => {
    const annexId = "ffffffff-ffff-4fff-8fff-ffffffffffff"
    expect(telloyaGuardPickerLocations([
      { id: locationId, name: "Willowbrook salon", selected: false, operating: true },
      { id: annexId, name: "Annex", selected: true },
    ])).toEqual([
      { id: locationId, name: "Willowbrook salon", operating: true },
      { id: annexId, name: "Annex" },
    ])
    expect(withTelloyaOperatingLocations(
      [
        { id: locationId, name: "Willowbrook salon", selected: false },
        { id: annexId, name: "Annex", selected: true },
      ],
      new Set([locationId]),
    )).toEqual([
      { id: locationId, name: "Willowbrook salon", selected: false, operating: true },
      { id: annexId, name: "Annex", selected: true, operating: false },
    ])
    expect(withTelloyaOperatingLocations(
      [{ id: locationId, name: "Willowbrook salon", selected: false, operating: true }],
      null,
    )).toEqual([{ id: locationId, name: "Willowbrook salon", selected: false }])

    render(<TelloyaOfferActions offer={{
      ...willowbrook,
      locations: [
        { id: locationId, name: "Willowbrook salon", selected: false, operating: true },
        { id: annexId, name: "Annex", selected: false, operating: false },
      ],
      amendments: [{ id: amendmentId, status: "REQUESTED", version: 1, text: "Please add Guard." }],
    }} />)
    expect(screen.getByText(/Guard not selected · Telloya operating location/)).toBeTruthy()
    expect(screen.getByText(/Guard not selected · Guard-only \(no extra receptionist\)/)).toBeTruthy()

    cleanup()
    render(<TelloyaOfferActions offer={{
      ...willowbrook,
      amendments: [{ id: amendmentId, status: "REQUESTED", version: 1, text: "Please add Guard." }],
    }} />)
    expect(screen.queryByText(/Telloya operating location/)).toBeNull()
    expect(screen.queryByText(/Guard-only/)).toBeNull()
    expect(screen.getByText("Guard not selected")).toBeTruthy()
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
    expect((within(screen.getByRole("radiogroup", { name: /Include Willowbrook salon in Relaunch Guard/ })).getByRole("radio", { name: "No" }) as HTMLInputElement).checked).toBe(true)
    expect(screen.getAllByText(/Relaunch Guard is an optional add-on/).length).toBeGreaterThan(0)
    selectGuardLocation("Willowbrook salon", true)
    expect((within(screen.getByRole("radiogroup", { name: /Include Willowbrook salon in Relaunch Guard/ })).getByRole("radio", { name: "Yes" }) as HTMLInputElement).checked).toBe(true)
    expect(screen.getByText(/Monthly total £98\.98/)).toBeTruthy()
    fireEvent.click(screen.getByRole("radio", { name: /Existing number/ }))
    expect(screen.getByText(/Monthly total £88\.99/)).toBeTruthy()
    fireEvent.change(screen.getByRole("combobox", { name: "Approved plan" }), { target: { value: basicId } })
    expect(screen.getByText(/Monthly total £58\.99/)).toBeTruthy()
  })

  it("defaults a retired Growth issue to the current Growth version, not Basic", () => {
    render(<TelloyaOfferActions offer={{
      ...willowbrook,
      planVersionId: retiredGrowthId,
      plans: [
        { id: basicId, tier: "BASIC", label: "Basic", amountMinor: 4900, includedMinutes: 120, locationCap: 1 },
        { id: currentGrowthId, tier: "GROWTH", label: "Growth", amountMinor: 7900, includedMinutes: 300, locationCap: 1 },
      ],
      amendments: [{ id: amendmentId, status: "REQUESTED", version: 1, text: "Please keep Managed Business Number and add Guard." }],
    }} />)
    expect((screen.getByRole("combobox", { name: "Approved plan" }) as HTMLSelectElement).value).toBe(currentGrowthId)
    expect((screen.getByRole("combobox", { name: "Approved plan" }) as HTMLSelectElement).value).not.toBe(basicId)
    expect((screen.getByRole("combobox", { name: "Approved plan" }) as HTMLSelectElement).value).not.toBe(retiredGrowthId)
    expect(screen.getByText(/no longer in the current approved catalogue/)).toBeTruthy()
    expect(screen.getByText(/Monthly total £88\.99/)).toBeTruthy()
    selectGuardLocation("Willowbrook salon", true)
    expect(screen.getByText(/Monthly total £98\.98/)).toBeTruthy()
  })

  it("requires an explicit plan when there is no current Growth equivalent", () => {
    render(<TelloyaOfferActions offer={{
      ...willowbrook,
      planVersionId: retiredGrowthId,
      plans: [
        { id: basicId, tier: "BASIC", label: "Basic", amountMinor: 4900, includedMinutes: 120, locationCap: 1 },
      ],
      amendments: [{ id: amendmentId, status: "REQUESTED", version: 1, text: "Please keep Managed Business Number." }],
    }} />)
    expect((screen.getByRole("combobox", { name: "Approved plan" }) as HTMLSelectElement).value).toBe("")
    expect(screen.getByText(/does not fall back to another tier/)).toBeTruthy()
    expect(screen.getByText(/Choose an approved plan to see the replacement total/)).toBeTruthy()
  })

  it("does not repeat the issued commercial summary next to the change-request actions", () => {
    render(<TelloyaOfferActions offer={{
      ...willowbrook,
      amendments: [{ id: amendmentId, status: "REQUESTED", version: 1, text: "Please add Guard." }],
    }} />)
    expect(screen.queryByText(/Current monthly total/)).toBeNull()
    expect(screen.queryByText(/This is the ProfileRelaunch subscription/)).toBeNull()
    expect(screen.getByText(/Please add Guard/)).toBeTruthy()
  })
})
