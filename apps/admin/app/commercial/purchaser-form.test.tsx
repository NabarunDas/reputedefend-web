// @vitest-environment jsdom
import React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const refresh = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh }) }))

import { PurchaserForm } from "./purchaser-form"

const businessId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"

beforeEach(() => {
  refresh.mockReset()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("PurchaserForm", () => {
  it("shows verification success and refreshes the record without a manual reload", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        message: "Purchasing establishment verification succeeded. This page will refresh so the next required action is shown without a manual reload.",
      }),
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<PurchaserForm businessId={businessId} businessName="Owner Yard Ltd" guided />)
    fireEvent.change(screen.getByLabelText("Purchasing country"), { target: { value: "GB" } })
    fireEvent.change(screen.getByLabelText("What you checked, or what is still missing"), {
      target: { value: "Staff checked the genuine Companies House record and invoice heading." },
    })
    fireEvent.click(screen.getByRole("checkbox", {
      name: /I checked the genuine purchasing establishment/,
    }))
    fireEvent.click(screen.getByRole("button", { name: "Save purchaser record" }))
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/verification succeeded/))
    expect(screen.getByRole("status").textContent).toMatch(/will refresh/)
    expect(refresh).toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledWith("/api/operations/business-establishment", expect.objectContaining({
      method: "POST",
    }))
  })
})
