// @vitest-environment jsdom
import React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { EnquiryReviewForm } from "./enquiry-review-form"

const selector = `te-${"ab".repeat(32)}`

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("EnquiryReviewForm", () => {
  it("marks a historical enquiry reviewed then resolved without booking a visit", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ message: "Marked reviewed. This does not book a visit." }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ message: "Marked resolved. This does not book a visit." }),
      })
    vi.stubGlobal("fetch", fetchImpl)
    render(<EnquiryReviewForm selector={selector} status="new" note={null} />)
    fireEvent.change(screen.getByLabelText("Follow-up note, optional"), {
      target: { value: "DEV QA only — no callback made." },
    })
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }))
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Marked reviewed. This does not book a visit."))
    fireEvent.click(screen.getByRole("button", { name: "Mark resolved" }))
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Marked resolved. This does not book a visit."))
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1].body))).toEqual({
      selector,
      status: "reviewed",
      note: "DEV QA only — no callback made.",
    })
    expect(JSON.parse(String(fetchImpl.mock.calls[1][1].body))).toEqual({
      selector,
      status: "resolved",
      note: "DEV QA only — no callback made.",
    })
  })

  it("shows the truthful denial copy when the enquiry is not available", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ message: "This enquiry is not available for your account." }),
    }))
    render(<EnquiryReviewForm selector={selector} status="new" note={null} />)
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }))
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("This enquiry is not available for your account."))
  })

  it("marks the review form busy while a type=button save is in flight", async () => {
    let release: (value: { ok: boolean; status: number; json: () => Promise<{ message: string }> }) => void = () => {}
    vi.stubGlobal("fetch", vi.fn(() => new Promise(resolve => { release = resolve })))
    render(<EnquiryReviewForm selector={selector} status="new" note={null} />)
    const form = screen.getByRole("form")
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }))
    expect(form).toHaveAttribute("aria-busy", "true")
    expect(screen.getByRole("button", { name: "Saving reviewed…" })).toHaveAttribute("aria-busy", "true")
    expect(screen.getByRole("button", { name: "Mark resolved" })).toBeDisabled()
    release({ ok: true, status: 200, json: async () => ({ message: "Marked reviewed." }) })
    await waitFor(() => expect(form.getAttribute("aria-busy")).toBeNull())
    expect(screen.getByRole("button", { name: "Mark reviewed" })).toBeEnabled()
  })
})
