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
        json: async () => ({ message: "Marked reviewed. This does not book a visit.", reviewStatus: "reviewed" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ message: "Marked resolved. This does not book a visit.", reviewStatus: "resolved" }),
      })
    vi.stubGlobal("fetch", fetchImpl)
    render(<EnquiryReviewForm selector={selector} status="new" note={null} />)
    fireEvent.change(screen.getByLabelText("Follow-up note, optional"), {
      target: { value: "DEV QA only — no callback made." },
    })
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }))
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Marked reviewed. This does not book a visit."))
    expect(screen.getByText("You marked this enquiry reviewed. Mark it resolved when the follow-up is finished.")).toBeTruthy()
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
    expect(screen.getByText(/Mark this enquiry reviewed after you have looked at it/)).toBeTruthy()
  })

  it("keeps the previous reviewed state when a later save is denied", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ message: "Marked reviewed. This does not book a visit.", reviewStatus: "reviewed" }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        json: async () => ({ message: "This enquiry is not available for your account." }),
      })
    vi.stubGlobal("fetch", fetchImpl)
    render(<EnquiryReviewForm selector={selector} status="new" note="Keep this note." />)
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }))
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Marked reviewed. This does not book a visit."))
    fireEvent.click(screen.getByRole("button", { name: "Mark resolved" }))
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("This enquiry is not available for your account."))
    expect(screen.getByText("You marked this enquiry reviewed. Mark it resolved when the follow-up is finished.")).toBeTruthy()
    expect(screen.getByLabelText("Follow-up note, optional")).toHaveValue("Keep this note.")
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
    release({ ok: true, status: 200, json: async () => ({ message: "Marked reviewed.", reviewStatus: "reviewed" }) })
    await waitFor(() => expect(form.getAttribute("aria-busy")).toBeNull())
    expect(screen.getByRole("button", { name: "Mark reviewed" })).toBeEnabled()
    expect(screen.getByText("You marked this enquiry reviewed. Mark it resolved when the follow-up is finished.")).toBeTruthy()
  })

  it("keeps the prior review projection and idempotency key when a 2xx reply omits reviewStatus", async () => {
    const keys: string[] = []
    vi.stubGlobal("fetch", vi.fn(async (_url, init) => {
      keys.push(String((init as { headers?: Record<string, string> }).headers?.["idempotency-key"]))
      return { ok: true, status: 200, json: async () => ({ message: "Marked reviewed." }) }
    }))
    render(<EnquiryReviewForm selector={selector} status="new" note={null} />)
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }))
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("We couldn’t save that just now. Please try again shortly."))
    expect(screen.getByText(/Mark this enquiry reviewed after you have looked at it/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }))
    await waitFor(() => expect(keys).toHaveLength(2))
    expect(keys[0]).toBe(keys[1])
    expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/i)
  })

  it("clears the follow-up note when the saved note is blank", async () => {
    const onFollowUpChange = vi.fn()
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ message: "Marked reviewed. This does not book a visit.", reviewStatus: "reviewed" }),
    }))
    render(<EnquiryReviewForm selector={selector} status="new" note="Keep this note." onFollowUpChange={onFollowUpChange} />)
    fireEvent.change(screen.getByLabelText("Follow-up note, optional"), { target: { value: "   " } })
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }))
    await waitFor(() => expect(onFollowUpChange).toHaveBeenCalledWith(selector, `${selector}:new:Keep this note.`, "reviewed", null))
  })

  it("does not apply a late save after the selector or projection key changes", async () => {
    let release: (value: { ok: boolean; status: number; json: () => Promise<{ message: string; reviewStatus: string }> }) => void = () => {}
    vi.stubGlobal("fetch", vi.fn(() => new Promise(resolve => { release = resolve })))
    const onFollowUpChange = vi.fn()
    const other = `te-${"cd".repeat(32)}`
    const { rerender } = render(
      <EnquiryReviewForm
        selector={selector}
        projectionKey={`${selector}:new:`}
        status="new"
        note={null}
        onFollowUpChange={onFollowUpChange}
      />,
    )
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }))
    rerender(
      <EnquiryReviewForm
        selector={other}
        projectionKey={`${other}:new:`}
        status="new"
        note={null}
        onFollowUpChange={onFollowUpChange}
      />,
    )
    release({
      ok: true,
      status: 200,
      json: async () => ({ message: "Marked reviewed.", reviewStatus: "reviewed" }),
    })
    await waitFor(() => expect(screen.getByRole("button", { name: "Mark reviewed" })).toBeEnabled())
    expect(onFollowUpChange).not.toHaveBeenCalled()
    expect(screen.getByText(/Mark this enquiry reviewed after you have looked at it/)).toBeTruthy()
  })
})
