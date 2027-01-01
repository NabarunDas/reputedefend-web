// @vitest-environment jsdom
import React from "react"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import {
  defaultWeeklyHours,
  emptyQuestionnaireAnswers,
  suggestedQuestionnaireAnswers,
} from "@/lib/portal/onboarding/questionnaire-types"

const push = vi.fn()
const refresh = vi.fn()
const enquiry = vi.hoisted(() => ({ contactHref: "mailto:contact@profilerelaunch.com" as string | null }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }))
vi.mock("@/lib/portal/products/enquiry", async importOriginal => {
  const actual = await importOriginal<typeof import("@/lib/portal/products/enquiry")>()
  return Object.defineProperty({ ...actual }, "telloyaContactHref", {
    enumerable: true,
    configurable: true,
    get: () => enquiry.contactHref,
  })
})

import { QuestionnaireForm } from "./questionnaire-form"

const fetchMock = vi.fn()
const openMock = vi.fn()

const prepopulate = {
  tradingName: "Harbour Bakery",
  contactName: "Alex Baker",
  contactEmail: "alex@example.com",
  contactPhone: null,
  locations: [{ locationId: "a033a100-0000-4000-8000-000000000021", locationName: "High Street" }],
  timezoneHint: "Europe/London",
}

function renderForm(overrides: Partial<React.ComponentProps<typeof QuestionnaireForm>> = {}) {
  const baseline = suggestedQuestionnaireAnswers(prepopulate)
  const answers = {
    ...baseline,
    business: {
      ...baseline.business,
      description: "Local bakery for the neighbourhood.",
    },
  }
  return render(
    <QuestionnaireForm
      reference="VC-26-W6WUPJ"
      businessName="Harbour Bakery"
      product="Telloya"
      prepopulate={prepopulate}
      initialAnswers={answers}
      baselineAnswers={baseline}
      initialUncertainty={{}}
      initialStep="business"
      recordVersion={1}
      draftStatus="draft"
      submittedAt={null}
      {...overrides}
    />,
  )
}

function okBody(recordVersion: number) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      status: "ok",
      recordVersion,
      draftStatus: "draft",
      message: "Saved.",
    }),
  }
}

function stubViewport(desktop: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: desktop,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  })
}

beforeEach(() => {
  push.mockReset()
  refresh.mockReset()
  fetchMock.mockReset()
  openMock.mockReset()
  enquiry.contactHref = "mailto:contact@profilerelaunch.com"
  stubViewport(false)
  vi.stubGlobal("fetch", fetchMock)
  vi.stubGlobal("open", openMock)
  let uuid = 0
  vi.stubGlobal("crypto", {
    randomUUID: vi.fn(() => {
      uuid += 1
      return `${uuid.toString().padStart(8, "0")}-1111-4111-8111-111111111111`
    }),
  })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("QuestionnaireForm persist integration", () => {
  it("keeps dirty state when the customer edits during an in-flight save before the next autosave", async () => {
    let resolveSave!: (value: unknown) => void
    fetchMock.mockImplementation(() => new Promise(resolve => {
      resolveSave = resolve
    }))

    vi.useFakeTimers()
    renderForm()
    fireEvent.change(screen.getByLabelText("Trading name"), { target: { value: "First save" } })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200)
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    fireEvent.change(screen.getByLabelText("Trading name"), { target: { value: "Edited during save" } })
    expect(screen.getByText(/Unsaved changes/i)).toBeInTheDocument()

    await act(async () => {
      resolveSave(okBody(2))
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(screen.getByText(/Unsaved changes/i)).toBeInTheDocument()
    expect(screen.queryByText(/^Saved(?:\s|$)/)).not.toBeInTheDocument()
    expect(screen.getByLabelText("Trading name")).toHaveValue("Edited during save")
  })

  it("shows only the current save state and drops leftover Saved. text after a later edit", async () => {
    let resolveSecond!: (value: unknown) => void
    let calls = 0
    fetchMock.mockImplementation(() => {
      calls += 1
      if (calls === 1) return Promise.resolve(okBody(2))
      return new Promise(resolve => { resolveSecond = resolve })
    })
    vi.useFakeTimers()
    renderForm()
    fireEvent.change(screen.getByLabelText("Trading name"), { target: { value: "First saved name" } })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(document.querySelector(".setup-questionnaire-save--panel")).toHaveTextContent(/^Saved$/)
    fireEvent.change(screen.getByLabelText("Trading name"), { target: { value: "Later unsaved edit" } })
    const panel = document.querySelector(".setup-questionnaire-save--panel")
    expect(panel).toHaveTextContent(/^Unsaved changes$/)
    expect(panel?.textContent).not.toMatch(/\bSaved\b/)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200)
      await Promise.resolve()
    })
    expect(document.querySelector(".setup-questionnaire-save--panel")).toHaveTextContent(/^Saving…$/)
    expect(document.querySelector(".setup-questionnaire-save--panel")?.textContent).not.toMatch(/\bSaved\b/)
    await act(async () => {
      resolveSecond(okBody(3))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(document.querySelector(".setup-questionnaire-save--panel")).toHaveTextContent(/^Saved$/)
  })

  it("shows Saving then Saved after a delayed persist instead of a frozen spinner", async () => {
    let resolveSave!: (value: unknown) => void
    fetchMock.mockImplementation(() => new Promise(resolve => {
      resolveSave = resolve
    }))
    vi.useFakeTimers()
    renderForm()
    fireEvent.change(screen.getByLabelText("Trading name"), { target: { value: "Delayed save" } })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200)
      await Promise.resolve()
    })
    expect(document.querySelector(".setup-questionnaire-save--panel")).toHaveTextContent(/^Saving…$/)
    expect(screen.queryByText(/spinner|Loading this page/i)).not.toBeInTheDocument()
    await act(async () => {
      resolveSave(okBody(2))
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(document.querySelector(".setup-questionnaire-save--panel")).toHaveTextContent(/^Saved$/)
    expect(screen.getByLabelText("Trading name")).toHaveValue("Delayed save")
  })

  it("does not navigate when newer unsaved edits exist after a completed request", async () => {
    let resolveSave!: (value: unknown) => void
    fetchMock.mockImplementation(() => new Promise(resolve => {
      resolveSave = resolve
    }))

    renderForm()
    const continueClick = act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save and continue" }))
    })

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    fireEvent.change(screen.getByLabelText("What does your business do?"), {
      target: { value: "Updated description while save was still in flight." },
    })

    await act(async () => {
      resolveSave(okBody(2))
      await Promise.resolve()
      await Promise.resolve()
    })
    await continueClick

    expect(screen.getByRole("heading", { name: "Your business" })).toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "Your working hours" })).not.toBeInTheDocument()
    expect(screen.getByLabelText("What does your business do?")).toHaveValue(
      "Updated description while save was still in flight.",
    )
    expect(screen.getByText(/Unsaved changes/i)).toBeInTheDocument()
  })

  it("does not indefinitely retry a definitive validation failure with the same idempotency key", async () => {
    const keys: string[] = []
    let uuid = 0
    vi.stubGlobal("crypto", {
      randomUUID: vi.fn(() => {
        uuid += 1
        const key = `${uuid.toString().padStart(8, "0")}-1111-4111-8111-111111111111`
        keys.push(key)
        return key
      }),
    })

    fetchMock
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: async () => ({ status: "invalid", message: "Please check your answers and try again." }),
      })
      .mockResolvedValueOnce(okBody(2))

    renderForm({ initialAnswers: emptyQuestionnaireAnswers() })
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }))

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Retry save" })).toBeInTheDocument()
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole("button", { name: "Retry save" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })
    expect(keys[0]).not.toBe(keys[1])
    expect(fetchMock.mock.calls[0]?.[1]?.headers?.["idempotency-key"]).toBe(keys[0])
    expect(fetchMock.mock.calls[1]?.[1]?.headers?.["idempotency-key"]).toBe(keys[1])
  })

  it("replays the exact original request after an uncertain network failure", async () => {
    const key = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    vi.stubGlobal("crypto", {
      randomUUID: vi.fn(() => key),
    })
    fetchMock
      .mockRejectedValueOnce(new TypeError("network down"))
      .mockResolvedValueOnce(okBody(2))

    renderForm()
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }))
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Retry save" })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole("button", { name: "Retry save" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })
    expect(fetchMock.mock.calls[0]?.[1]?.headers?.["idempotency-key"]).toBe(key)
    expect(fetchMock.mock.calls[1]?.[1]?.headers?.["idempotency-key"]).toBe(key)
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Your working hours" })).toBeInTheDocument()
    })
  })

  it("keeps answers available after session expiry and recovers without same-page navigation", async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ status: "unauthenticated" }),
      })
      .mockResolvedValueOnce(okBody(2))

    renderForm()
    fireEvent.change(screen.getByLabelText("Trading name"), { target: { value: "Keep this trading name" } })
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }))

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Sign in without leaving this page" })).toBeInTheDocument()
    })
    expect(screen.getByLabelText("Trading name")).toHaveValue("Keep this trading name")
    expect(push).not.toHaveBeenCalled()
    expect(document.querySelector(".setup-questionnaire-save--panel")).toHaveTextContent(/Sign-in needed/)
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)

    fireEvent.click(screen.getByRole("button", { name: "Sign in without leaving this page" }))
    expect(openMock).toHaveBeenCalledWith(
      "/login",
      "telloya-setup-reauth",
      expect.stringContaining("noopener"),
    )

    expect(screen.getByLabelText("Trading name")).toHaveValue("Keep this trading name")
    fireEvent.click(screen.getByRole("button", { name: "Retry save" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })
    // Idempotent retry completes the original navigation save without discarding answers.
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Your working hours" })).toBeInTheDocument()
    })
    expect(push).not.toHaveBeenCalled()
    expect(screen.queryByRole("button", { name: "Sign in without leaving this page" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Retry save" })).not.toBeInTheDocument()
  })

  it("hides superseded reauth copy while a manual retry is in flight and clears recovery controls after success", async () => {
    let resolveRetry!: (value: unknown) => void
    fetchMock
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ status: "unauthenticated" }),
      })
      .mockImplementationOnce(() => new Promise(resolve => {
        resolveRetry = resolve
      }))

    renderForm()
    fireEvent.change(screen.getByLabelText("Trading name"), { target: { value: "Keep this trading name" } })
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }))
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Sign in without leaving this page" })).toBeInTheDocument()
    })
    expect(document.querySelector(".setup-questionnaire-save--panel")).toHaveTextContent(/sign-in expired/i)

    fireEvent.click(screen.getByRole("button", { name: "Retry save" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })
    const panel = document.querySelector(".setup-questionnaire-save--panel")
    expect(panel).toHaveTextContent(/^Saving…$/)
    expect(panel?.textContent).not.toMatch(/sign-in expired/i)
    expect(panel?.textContent).not.toMatch(/Sign-in needed/)
    expect(screen.queryByRole("button", { name: "Sign in without leaving this page" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Retry save" })).not.toBeInTheDocument()

    await act(async () => {
      resolveRetry(okBody(2))
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Your working hours" })).toBeInTheDocument()
    })
    expect(screen.queryByRole("button", { name: "Sign in without leaving this page" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Retry save" })).not.toBeInTheDocument()
    expect(document.querySelector(".setup-questionnaire-save--panel")).toHaveTextContent(/^Saved$/)
  })

  it("recovers from 401 via later autosave without leftover recovery UI, and keeps newer edits dirty until saved", async () => {
    const pending: Array<(value: unknown) => void> = []
    let calls = 0
    fetchMock.mockImplementation(() => {
      calls += 1
      if (calls === 1) {
        return Promise.resolve({
          ok: false,
          status: 401,
          json: async () => ({ status: "unauthenticated" }),
        })
      }
      return new Promise(resolve => {
        pending.push(resolve)
      })
    })

    vi.useFakeTimers()
    renderForm()
    fireEvent.change(screen.getByLabelText("Trading name"), { target: { value: "After expiry" } })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("button", { name: "Sign in without leaving this page" })).toBeInTheDocument()
    expect(document.querySelector(".setup-questionnaire-save--panel")).toHaveTextContent(/Sign-in needed/)

    fireEvent.change(screen.getByLabelText("Trading name"), { target: { value: "Later edit after sign-in" } })
    expect(screen.getByText(/Unsaved changes/i)).toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const savingPanel = document.querySelector(".setup-questionnaire-save--panel")
    expect(savingPanel).toHaveTextContent(/^Saving…$/)
    expect(savingPanel?.textContent).not.toMatch(/sign-in expired/i)
    expect(screen.queryByRole("button", { name: "Sign in without leaving this page" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Retry save" })).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText("Trading name"), { target: { value: "Even later unsaved edit" } })
    expect(screen.getByText(/Unsaved changes/i)).toBeInTheDocument()

    await act(async () => {
      expect(pending.length).toBeGreaterThanOrEqual(1)
      pending[0]!(okBody(2))
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    await act(async () => {
      if (pending[1]) {
        pending[1](okBody(3))
        await Promise.resolve()
        await Promise.resolve()
        await Promise.resolve()
      }
    })

    expect(screen.getByLabelText("Trading name")).toHaveValue("Even later unsaved edit")
    expect(screen.getByText(/Unsaved changes/i)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Sign in without leaving this page" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Retry save" })).not.toBeInTheDocument()
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })

  it("recovers from 401 via a later step save without leftover sign-in controls", async () => {
    const pending: Array<(value: unknown) => void> = []
    let calls = 0
    fetchMock.mockImplementation(() => {
      calls += 1
      if (calls === 1) {
        return Promise.resolve({
          ok: false,
          status: 401,
          json: async () => ({ status: "unauthenticated" }),
        })
      }
      return new Promise(resolve => {
        pending.push(resolve)
      })
    })

    renderForm()
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }))
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Sign in without leaving this page" })).toBeInTheDocument()
    })

    fireEvent.change(screen.getByLabelText("Trading name"), { target: { value: "Edited after reauth" } })
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })
    expect(document.querySelector(".setup-questionnaire-save--panel")).toHaveTextContent(/^Saving…$/)
    expect(screen.queryByRole("button", { name: "Sign in without leaving this page" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Retry save" })).not.toBeInTheDocument()

    await act(async () => {
      expect(pending.length).toBeGreaterThanOrEqual(1)
      pending[0]!(okBody(2))
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(pending.length).toBeGreaterThanOrEqual(2)
    })
    await act(async () => {
      pending[1]!(okBody(3))
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Your working hours" })).toBeInTheDocument()
    })
    expect(screen.queryByRole("button", { name: "Sign in without leaving this page" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Retry save" })).not.toBeInTheDocument()
  })

  it("does not treat a successful earlier save as success for a different destination step", async () => {
    let resolveFirst!: (value: unknown) => void
    const bodies: Array<{ expectedVersion: number; currentStep: string }> = []
    let calls = 0
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { expectedVersion: number; currentStep: string }
      bodies.push(body)
      calls += 1
      if (calls === 1) {
        return new Promise(resolve => {
          resolveFirst = resolve
        })
      }
      return {
        ok: false,
        status: 500,
        json: async () => ({ message: "temporary failure" }),
      }
    })

    vi.useFakeTimers()
    renderForm()
    fireEvent.change(screen.getByLabelText("Trading name"), { target: { value: "Shared revision save" } })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200)
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Queue navigation while the autosave is still in flight.
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }))
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolveFirst(okBody(2))
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
      await vi.advanceTimersByTimeAsync(0)
    })
    vi.useRealTimers()

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })
    expect(bodies[0]?.currentStep).toBe("business")
    expect(bodies[1]?.currentStep).toBe("hours")
    expect(screen.getByRole("heading", { name: "Your business" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Retry save" })).toBeInTheDocument()
  })

  it("pauses saving on a version conflict and keeps local answers until explicit resolution", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true)
    fetchMock
      .mockResolvedValueOnce({
        ok: false,
        status: 409,
        json: async () => ({ status: "stale", recordVersion: 4, message: "This page is out of date." }),
      })
      .mockResolvedValueOnce(okBody(5))

    renderForm()
    fireEvent.change(screen.getByLabelText("Trading name"), { target: { value: "Local unsaved bakery name" } })
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }))

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Save my answers over the other changes" })).toBeInTheDocument()
    })
    expect(screen.getByLabelText("Trading name")).toHaveValue("Local unsaved bakery name")
    expect(screen.getByText(/updated somewhere else|out of date/i)).toBeInTheDocument()

    // Autosave / continue remain paused until the customer chooses.
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }))
    expect(fetchMock).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole("button", { name: "Save my answers over the other changes" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)).expectedVersion).toBe(4)
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)).answers.business.tradingName).toBe(
      "Local unsaved bakery name",
    )
    confirm.mockRestore()
  })

  it("includes pending Add service text when saving and continuing", async () => {
    fetchMock.mockResolvedValue(okBody(2))
    renderForm()
    fireEvent.change(screen.getByLabelText("Add a service"), { target: { value: "Emergency callouts" } })
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      answers: { business: { servicesProvided: string | null } }
    }
    expect(body.answers.business.servicesProvided).toMatch(/Emergency callouts/i)
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Your working hours" })).toBeInTheDocument()
    })
  })

  it("saves and resumes partially completed FAQ cards without dropping them", async () => {
    fetchMock.mockResolvedValue(okBody(2))
    renderForm()
    fireEvent.click(screen.getByRole("button", { name: "Add question" }))
    fireEvent.change(screen.getByLabelText("FAQ question 1"), { target: { value: "Do you offer quotes?" } })
    // Leave the answer empty on purpose — draft must keep the incomplete card.
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      answers: { business: { faqs: { question: string; answer: string }[] } }
    }
    expect(body.answers.business.faqs).toEqual([
      { question: "Do you offer quotes?", answer: "" },
    ])
  })

  it("adds a suggested FAQ question with a blank answer through the edit path", async () => {
    fetchMock.mockResolvedValue(okBody(2))
    const baseline = suggestedQuestionnaireAnswers(prepopulate)
    renderForm({
      businessName: "Guildford Plumbing Co",
      initialAnswers: {
        ...baseline,
        business: {
          ...baseline.business,
          tradingName: "Guildford Plumbing Co",
          description: "Local plumbing.",
          faqs: [],
        },
      },
    })

    fireEvent.click(screen.getByText("Suggested questions"))
    fireEvent.click(screen.getByRole("button", { name: "Do you offer emergency callouts?" }))

    expect(screen.getByLabelText("FAQ question 1")).toHaveValue("Do you offer emergency callouts?")
    expect(screen.getByLabelText("FAQ answer 1")).toHaveValue("")
    expect(screen.getByText(/Unsaved changes/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      answers: { business: { faqs: { question: string; answer: string }[] } }
    }
    expect(body.answers.business.faqs).toEqual([
      { question: "Do you offer emergency callouts?", answer: "" },
    ])
  })

  it("prevents adding a suggested FAQ that already exists case-insensitively", async () => {
    const baseline = suggestedQuestionnaireAnswers(prepopulate)
    renderForm({
      businessName: "Guildford Plumbing Co",
      initialAnswers: {
        ...baseline,
        business: {
          ...baseline.business,
          tradingName: "Guildford Plumbing Co",
          description: "Local plumbing.",
          faqs: [{ question: "  do you offer EMERGENCY callouts? ", answer: "Yes when available." }],
        },
      },
    })

    fireEvent.click(screen.getByText("Suggested questions"))
    // Case-insensitive trim match hides the suggestion so it cannot be re-added.
    expect(screen.queryByRole("button", { name: "Do you offer emergency callouts?" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Which areas do you cover?" })).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Which areas do you cover?" }))
    expect(screen.getByLabelText("FAQ question 2")).toHaveValue("Which areas do you cover?")
    expect(screen.queryByRole("button", { name: "Which areas do you cover?" })).not.toBeInTheDocument()
  })

  it("does not silently truncate when FAQ limit is reached", async () => {
    const baseline = suggestedQuestionnaireAnswers(prepopulate)
    const faqs = Array.from({ length: 12 }, (_, index) => ({
      question: `Saved question ${index + 1}`,
      answer: index === 0 ? "Answered" : "",
    }))
    renderForm({
      businessName: "Guildford Plumbing Co",
      initialAnswers: {
        ...baseline,
        business: {
          ...baseline.business,
          tradingName: "Guildford Plumbing Co",
          faqs,
        },
      },
    })

    fireEvent.click(screen.getByText("Suggested questions"))
    fireEvent.click(screen.getByRole("button", { name: "Do you offer emergency callouts?" }))
    expect(screen.getByRole("alert")).toHaveTextContent(/up to 12 questions/i)
    expect(screen.getByLabelText("FAQ question 12")).toHaveValue("Saved question 12")
    expect(screen.queryByLabelText("FAQ question 13")).not.toBeInTheDocument()
  })

  it("shows privacy reassurance with the ProfileRelaunch privacy notice link", () => {
    renderForm()
    expect(screen.getByRole("heading", { name: "Your business. Your information." })).toBeInTheDocument()
    const privacy = screen.getByRole("link", { name: "privacy notice" })
    expect(privacy).toHaveAttribute("href", "https://profilerelaunch.com/privacy")
    expect(screen.getByText(/personalise and operate your AI receptionist/i)).toBeInTheDocument()
  })

  it("includes pending Add service text when saving and exiting", async () => {
    fetchMock.mockResolvedValue(okBody(2))
    renderForm()
    fireEvent.change(screen.getByLabelText("Add a service"), { target: { value: "Boiler servicing" } })
    fireEvent.click(screen.getByRole("button", { name: "Save and exit" }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      answers: { business: { servicesProvided: string | null } }
    }
    expect(body.answers.business.servicesProvided).toMatch(/Boiler servicing/i)
    expect(push).toHaveBeenCalledWith("/portal/onboarding/setup")
  })

  it("saves pending answers then opens the in-portal assistance panel", async () => {
    fetchMock.mockResolvedValue(okBody(2))
    renderForm()
    fireEvent.change(screen.getByLabelText("Add a service"), { target: { value: "Bathroom installs" } })
    fireEvent.click(screen.getAllByRole("button", { name: "Help me set up" })[0]!)

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled()
    })
    const questionnaireCalls = fetchMock.mock.calls.filter(call => String(call[0]).includes("/questionnaire"))
    const bodies = questionnaireCalls.map(call => JSON.parse(String(call[1]?.body)))
    expect(bodies.some(body => String(body.answers?.business?.servicesProvided ?? "").includes("Bathroom installs"))).toBe(true)
    await waitFor(() => {
      expect(screen.getAllByRole("heading", { name: "Request setup help" }).length).toBeGreaterThan(0)
    })
    expect(screen.getAllByText("Alex Baker").length).toBeGreaterThan(0)
    expect(screen.queryByRole("link", { name: "Help me set up" })).toBeNull()
  })

  it("submits assistance preferences through the assistance API after saving", async () => {
    fetchMock.mockImplementation(async (url: RequestInfo | URL) => {
      const path = String(url)
      if (path.includes("/assistance")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            message: "Your setup assistance request has been received.\n\nOur team will contact you to arrange a suitable time. You can continue answering your setup questions whenever you like.",
            alreadyOpen: false,
            assistance: {
              status: "open",
              contactMethod: "either",
              preferredDays: ["mon"],
              preferredTimeWindow: null,
              timezone: "Europe/London",
              notes: null,
              updatedAt: "2026-12-03T12:00:00.000Z",
              recordVersion: 1,
            },
          }),
        }
      }
      return okBody(2)
    })
    renderForm()
    fireEvent.click(screen.getAllByRole("button", { name: "Help me set up" })[0]!)
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: "Send help request" }).length).toBeGreaterThan(0)
    })
    fireEvent.click(screen.getAllByRole("button", { name: "Send help request" })[0]!)
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(call => String(call[0]).includes("/assistance"))).toBe(true)
    })
    const assistanceCall = fetchMock.mock.calls.find(call => String(call[0]).includes("/assistance"))
    const body = JSON.parse(String(assistanceCall?.[1]?.body)) as {
      operation: string
      payload: { contactName: string | null; contactEmail: string | null }
    }
    expect(body.operation).toBe("request")
    expect(body.payload.contactName).toBe("Alex Baker")
    expect(body.payload.contactEmail).toBe("alex@example.com")
    await waitFor(() => {
      expect(document.body.textContent).toMatch(/Your setup assistance request has been received/i)
    })
  })

  it("keeps flushed Add service text when submitting for review", async () => {
    let version = 1
    fetchMock.mockImplementation(async () => {
      version += 1
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: "ok",
          recordVersion: version,
          draftStatus: version >= 3 ? "submitted" : "draft",
          message: version >= 3 ? "Submitted." : "Saved.",
        }),
      }
    })
    const baseline = suggestedQuestionnaireAnswers(prepopulate)
    renderForm({
      initialAnswers: {
        ...baseline,
        business: { ...baseline.business, description: "Local bakery for the neighbourhood." },
        hours: { ...baseline.hours, openingHours: defaultWeeklyHours() },
      },
    })
    fireEvent.change(screen.getByLabelText("Add a service"), { target: { value: "Leak detection" } })
    // Jump to review via the step rail — persist must flush the pending service first.
    fireEvent.click(screen.getByRole("button", { name: /Review/i }))
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Submit for review" })).toBeInTheDocument()
    })
    const saveBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      answers: { business: { servicesProvided: string | null } }
    }
    expect(saveBody.answers.business.servicesProvided).toMatch(/Leak detection/i)

    fireEvent.click(screen.getByRole("button", { name: "Submit for review" }))
    await waitFor(() => {
      const submitCall = fetchMock.mock.calls.find(call => {
        const body = JSON.parse(String(call[1]?.body)) as { operation?: string }
        return body.operation === "submit"
      })
      expect(submitCall).toBeTruthy()
      const body = JSON.parse(String(submitCall![1]?.body)) as {
        answers: { business: { servicesProvided: string | null } }
      }
      expect(body.answers.business.servicesProvided).toMatch(/Leak detection/i)
    })
  })

  it("reloads via location.assign after confirming Reload saved answers", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true)
    const assign = vi.fn()
    const originalLocation = window.location
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLocation, assign },
    })

    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 409,
      json: async () => ({ status: "stale", recordVersion: 4, message: "This page is out of date." }),
    })

    renderForm()
    fireEvent.change(screen.getByLabelText("Trading name"), { target: { value: "Will be discarded on reload" } })
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }))

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Reload saved answers" })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole("button", { name: "Reload saved answers" }))
    expect(assign).toHaveBeenCalledWith("/portal/onboarding/setup/VC-26-W6WUPJ/questionnaire")
    expect(refresh).not.toHaveBeenCalled()

    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    })
    confirm.mockRestore()
  })

  it("persists the suggested opening hours when the customer accepts them unchanged", async () => {
    fetchMock.mockResolvedValue(okBody(2))
    renderForm({ initialStep: "hours" })
    expect(screen.getByText(/suggested and are not saved yet/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Use these hours" }))
    expect(screen.getByText(/saved with your answers/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled()
    })
    const saved = fetchMock.mock.calls.map(call => JSON.parse(String(call[1]?.body)) as {
      answers: { hours: { openingHours: Array<{ day: string; opens: string | null; closes: string | null; closed: boolean }> | null } }
    }).find(body => Array.isArray(body.answers.hours.openingHours))
    expect(saved?.answers.hours.openingHours).toHaveLength(7)
    expect(saved?.answers.hours.openingHours?.[0]).toMatchObject({ day: "mon", closed: false, opens: "09:00", closes: "17:30" })
    expect(saved?.answers.hours.openingHours?.[5]).toMatchObject({ day: "sat", closed: true, opens: null, closes: null })
  })

  it("saves preferred callback windows into callbackWindows, not holiday notes", async () => {
    fetchMock.mockResolvedValue(okBody(2))
    renderForm({ initialStep: "hours" })
    fireEvent.click(screen.getByRole("button", { name: "Use these hours" }))
    fireEvent.change(screen.getByLabelText("Holiday notes"), { target: { value: "Closed on bank holidays." } })
    fireEvent.click(screen.getByRole("button", { name: "Add callback window" }))
    expect(screen.getByText("Monday 09:00–17:00")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const saved = fetchMock.mock.calls.map(call => JSON.parse(String(call[1]?.body)) as {
      answers: { hours: { holidayNotes: string | null; callbackWindows: Array<{ day: string; starts: string; ends: string }> | null } }
    }).at(-1)
    expect(saved?.answers.hours.holidayNotes).toBe("Closed on bank holidays.")
    expect(saved?.answers.hours.callbackWindows).toEqual([
      { day: "mon", starts: "09:00", ends: "17:00" },
      { day: "tue", starts: "09:00", ends: "17:00" },
      { day: "wed", starts: "09:00", ends: "17:00" },
      { day: "thu", starts: "09:00", ends: "17:00" },
      { day: "fri", starts: "09:00", ends: "17:00" },
    ])
  })

  it("shows a submitted questionnaire as read-only and keeps amendment separate", async () => {
    renderForm({
      draftStatus: "submitted",
      submittedAt: "2026-12-04T12:00:00.000Z",
      initialStep: "business",
    })
    expect(screen.getByRole("heading", { level: 1, name: "Your submitted setup details" })).toBeTruthy()
    expect(document.title).toBe("Your setup details")
    expect(screen.getByText(/Review the answers you submitted/i)).toBeTruthy()
    expect(screen.queryByText(/Complete what you can/i)).toBeNull()
    expect(screen.queryByText(/during your setup consultation/i)).toBeNull()
    expect(screen.queryByRole("button", { name: "Submit for review" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Edit Your business" })).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Back to Setup Centre" })).toHaveAttribute("href", "/portal/onboarding/setup")
    expect(screen.getAllByRole("button", { name: "Help me set up" })).toHaveLength(1)
    expect(screen.getByText(/Ask Telloya about the answers you submitted/i)).toBeTruthy()
    expect(screen.queryByText(/guide you through the questions/i)).toBeNull()
    expect(screen.queryByText(/We save your progress first/i)).toBeNull()
    expect(screen.queryByRole("complementary", { name: "Setup help" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Help me set up" }))
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Request an amendment" }))
    expect(screen.getByRole("button", { name: "Submit amendment" })).toBeDisabled()
    expect(screen.getByRole("heading", { level: 1, name: "Personalise your receptionist" })).toBeTruthy()
  })

  it("opens an existing submitted help request without saving the questionnaire", async () => {
    stubViewport(true)
    renderForm({
      draftStatus: "submitted",
      submittedAt: "2026-12-04T12:00:00.000Z",
      initialAssistance: {
        status: "open",
        contactMethod: "either",
        preferredDays: ["tue"],
        preferredTimeWindow: "mornings",
        timezone: "Europe/London",
        notes: null,
        updatedAt: "2026-12-04T13:00:00.000Z",
        recordVersion: 2,
      },
    })
    expect(screen.getByText(/update your contact preferences or ask about the answers you submitted/i)).toBeTruthy()
    expect(screen.queryByText(/continue answering setup questions/i)).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Update help request" }))
    expect(fetchMock).not.toHaveBeenCalled()
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Your setup help request" })).toBeTruthy()
    })
    expect(screen.getByText(/Update your contact preferences if anything has changed/i)).toBeTruthy()
    expect(screen.queryByText(/keep answering setup questions whenever you like/i)).toBeNull()
    expect(screen.getByRole("button", { name: "Update preferences" })).toBeEnabled()
  })

  it("emails verified support for submitted answers after consultation is complete", () => {
    renderForm({
      draftStatus: "submitted",
      submittedAt: "2026-12-04T12:00:00.000Z",
      consultation: {
        status: "completed",
        arrangedAt: "2026-12-05T10:30:00.000Z",
        arrangedTimezone: "Europe/London",
        contactMethod: "video",
        meetingDetails: null,
        customerNotes: null,
        completedAt: "2026-12-05T11:15:00.000Z",
      },
    })
    expect(screen.getByRole("heading", { level: 1, name: "Your submitted setup details" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Contact Telloya support" })).toHaveAttribute(
      "href",
      "mailto:contact@profilerelaunch.com",
    )
    expect(screen.queryByRole("button", { name: "Help me set up" })).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("does not tell the customer to email support when the verified mailto is missing", () => {
    enquiry.contactHref = null
    renderForm({
      draftStatus: "submitted",
      submittedAt: "2026-12-04T12:00:00.000Z",
      consultation: {
        status: "completed",
        arrangedAt: "2026-12-05T10:30:00.000Z",
        arrangedTimezone: "Europe/London",
        contactMethod: "video",
        meetingDetails: null,
        customerNotes: null,
        completedAt: "2026-12-05T11:15:00.000Z",
      },
    })
    expect(screen.queryByRole("link", { name: "Contact Telloya support" })).toBeNull()
    expect(screen.queryByText(/Email Telloya support/i)).toBeNull()
    expect(screen.getByText(/This does not restart setup or change your submitted answers/i)).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("exposes one Help me set up control at a mobile viewport and one at desktop", () => {
    renderForm({
      draftStatus: "submitted",
      submittedAt: "2026-12-04T12:00:00.000Z",
      initialStep: "business",
    })
    expect(screen.getAllByRole("button", { name: "Help me set up" })).toHaveLength(1)
    expect(screen.getByText("Need help with setup?")).toBeTruthy()
    expect(screen.getByRole("heading", { level: 2, name: "Your business. Your information." })).toBeTruthy()
    expect(screen.queryByRole("complementary", { name: "Setup help" })).toBeNull()

    cleanup()
    stubViewport(true)
    renderForm({
      draftStatus: "submitted",
      submittedAt: "2026-12-04T12:00:00.000Z",
      initialStep: "business",
    })
    expect(screen.getAllByRole("button", { name: "Help me set up" })).toHaveLength(1)
    expect(screen.getByRole("complementary", { name: "Setup help" })).toBeTruthy()
    expect(screen.queryByText("Need help with setup?")).toBeNull()
  })
})
