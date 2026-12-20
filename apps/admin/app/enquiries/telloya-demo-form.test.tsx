// @vitest-environment jsdom
import React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const navigation = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => navigation }))

import { TelloyaDemoForm } from "./telloya-demo-form"

const enquiryId = "22222222-2222-4222-8222-222222222222"
const fetchMock = vi.fn()

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock)
  fetchMock.mockReset()
  navigation.push.mockReset()
  navigation.refresh.mockReset()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("Telloya demo form sequence", () => {
  it("enables Complete demo after a successful Book demo without a manual reload", async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ message: "Demonstration booked." }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ message: "Demonstration completed." }) })
    const { container, rerender } = render(<TelloyaDemoForm
      enquiryId={enquiryId}
      version={0}
      status="NOT_BOOKED"
      timezone="Europe/London"
    />)
    fireEvent.change(screen.getByLabelText("Time (UTC)"), { target: { value: "2026-12-20T10:00" } })
    fireEvent.submit(container.querySelector("form")!)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(navigation.refresh).toHaveBeenCalled()
    expect(screen.queryByRole("button", { name: "Reload record" })).toBeNull()
    expect(container.querySelector("fieldset")?.disabled).toBe(true)

    rerender(<TelloyaDemoForm
      enquiryId={enquiryId}
      version={1}
      status="BOOKED"
      timezone="Europe/London"
      handoff={{
        businessName: "Owner Yard",
        locationHint: "London workshop",
        country: "United Kingdom",
        representativeName: "Alex Owner",
        contactVerified: true,
        emailVerified: true,
      }}
    />)
    expect(screen.getByRole("button", { name: "Complete demo & confirm offer details" })).toBeTruthy()
    expect(container.querySelector("fieldset")?.disabled).toBe(false)
    fireEvent.change(screen.getByLabelText("Completed at (UTC)"), { target: { value: "2026-12-20T11:00" } })
    fireEvent.change(screen.getByLabelText("Representative role"), { target: { value: "Owner" } })
    fireEvent.submit(container.querySelector("form")!)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    const completeBody = JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body))
    expect(completeBody).toMatchObject({
      enquiryId,
      expectedVersion: 1,
      status: "COMPLETED",
    })
  })
})
