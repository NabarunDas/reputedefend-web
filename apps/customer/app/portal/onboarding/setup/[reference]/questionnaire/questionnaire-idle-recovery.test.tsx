// @vitest-environment jsdom
import React from "react"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { suggestedQuestionnaireAnswers } from "@/lib/portal/onboarding/questionnaire-types"
import { clearHeldQuestionnaire, heldQuestionnaireDraft } from "@/lib/portal/onboarding/questionnaire-held-draft"

const push = vi.fn()
const refresh = vi.fn()
const replaceExpired = vi.hoisted(() => vi.fn())
const navigation = vi.hoisted(() => ({
  pathname: "/portal/onboarding/setup/VC-26-W6WUPJ/questionnaire",
}))
const enquiry = vi.hoisted(() => ({ contactHref: "mailto:contact@profilerelaunch.com" as string | null }))

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useRouter: () => ({ push, refresh }),
}))
const replaceLogin = vi.hoisted(() => vi.fn())
vi.mock("@/lib/portal/account/document", () => ({
  replaceExpiredPortalDocument: replaceExpired,
  replaceAuthenticatedDocument: replaceLogin,
}))
vi.mock("@/lib/portal/products/enquiry", async importOriginal => {
  const actual = await importOriginal<typeof import("@/lib/portal/products/enquiry")>()
  return Object.defineProperty({ ...actual }, "telloyaContactHref", {
    enumerable: true,
    configurable: true,
    get: () => enquiry.contactHref,
  })
})

import { PortalIdleGuard } from "@/app/portal/idle-guard"
import { SignOutButton } from "@/app/portal/sign-out-button"
import { QuestionnaireForm } from "./questionnaire-form"

const fetchMock = vi.fn()
const openMock = vi.fn()
const REFERENCE = "VC-26-W6WUPJ"
const MARKER = "QA-unsaved-marker-J6X4VW"
const IDENTITY_BINDING = "ab".repeat(32)

const prepopulate = {
  tradingName: "Harbour Bakery",
  contactName: "Alex Baker",
  contactEmail: "alex@example.com",
  contactPhone: null,
  locations: [{ locationId: "a033a100-0000-4000-8000-000000000021", locationName: "High Street" }],
  timezoneHint: "Europe/London",
}

function deadlines(idleInMs: number, expiresInMs = 7 * 60 * 60 * 1000) {
  const now = Date.now()
  return {
    status: "ok",
    authenticatedAt: new Date(now - 60 * 60 * 1000).toISOString(),
    expiresAt: new Date(now + expiresInMs).toISOString(),
    lastActivityAt: new Date(now - 20 * 60 * 1000).toISOString(),
    idleExpiresAt: new Date(now + idleInMs).toISOString(),
  }
}

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

function okSave(recordVersion: number) {
  return jsonResponse({
    status: "ok",
    recordVersion,
    draftStatus: "draft",
    message: "Saved.",
  })
}

type FetchMode = {
  session: () => ReturnType<typeof jsonResponse> | Promise<ReturnType<typeof jsonResponse>>
  activity: () => ReturnType<typeof jsonResponse> | Promise<ReturnType<typeof jsonResponse>>
  authority: (url: string) => ReturnType<typeof jsonResponse> | Promise<ReturnType<typeof jsonResponse>>
  save: () => ReturnType<typeof jsonResponse> | Promise<ReturnType<typeof jsonResponse>>
}

function requestPath(url: unknown) {
  return String(url)
}

function requestMethod(init?: RequestInit) {
  return init?.method ?? "GET"
}

function questionnairePosts() {
  return fetchMock.mock.calls.filter(call => requestMethod(call[1] as RequestInit) === "POST" && String(call[0]).includes("/questionnaire") && !String(call[0]).includes("/authority"))
}

function authorityCalls() {
  return fetchMock.mock.calls.filter(call => String(call[0]).includes("/questionnaire/authority"))
}

const mode: FetchMode = {
  session: () => jsonResponse(deadlines(30 * 60 * 1000)),
  activity: () => jsonResponse({ message: "ended" }, 401),
  authority: () => jsonResponse({ status: "ready", reference: REFERENCE }),
  save: () => jsonResponse({ status: "unauthenticated" }, 401),
}

function renderTogether() {
  const baseline = suggestedQuestionnaireAnswers(prepopulate)
  const answers = {
    ...baseline,
    business: {
      ...baseline.business,
      description: "Local bakery for the neighbourhood.",
    },
  }
  return render(
    <>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <header className="customer-header">
        <p className="customer-header-context">Mina Cole</p>
        <SignOutButton />
      </header>
      <main className="customer-main" id="main-content">
        <div className="portal-private">
          <QuestionnaireForm
            reference={REFERENCE}
            identityBinding={IDENTITY_BINDING}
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
          />
        </div>
      </main>
      <footer className="customer-footer">Footer</footer>
      <PortalIdleGuard />
    </>,
  )
}

async function dirtyThenExpire() {
  await waitFor(() => expect(document.documentElement.dataset.portalSession).toBeUndefined())
  fireEvent.change(screen.getByLabelText("Trading name"), { target: { value: MARKER } })
  expect(screen.getByLabelText("Trading name")).toHaveValue(MARKER)
  expect(screen.getByText(/Unsaved changes/i)).toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Save and continue" }))
  await waitFor(() => {
    expect(screen.getByRole("dialog", { name: "Your sign-in expired" })).toBeInTheDocument()
  })
  const locked = document.querySelector(".setup-questionnaire")
  expect(locked?.getAttribute("aria-hidden")).toBe("true")
  expect(locked?.hasAttribute("inert")).toBe(true)
  expect(screen.getByRole("dialog", { name: "Your sign-in expired" }).textContent).not.toContain(MARKER)
}

function expectParkedChrome() {
  expect(document.querySelector(".customer-header")?.hasAttribute("inert")).toBe(true)
  expect(document.querySelector(".customer-main")?.hasAttribute("inert")).toBe(true)
  expect(document.querySelector(".customer-footer")?.hasAttribute("inert")).toBe(true)
  expect(document.querySelector(".skip-link")?.hasAttribute("inert")).toBe(true)
  expect(document.querySelector(".portal-private")?.getAttribute("aria-hidden")).toBe("true")
}

beforeEach(() => {
  push.mockReset()
  refresh.mockReset()
  replaceExpired.mockReset()
  replaceLogin.mockReset()
  fetchMock.mockReset()
  openMock.mockReset()
  clearHeldQuestionnaire()
  navigation.pathname = `/portal/onboarding/setup/${REFERENCE}/questionnaire`
  enquiry.contactHref = "mailto:contact@profilerelaunch.com"
  mode.session = () => jsonResponse(deadlines(30 * 60 * 1000))
  mode.activity = () => jsonResponse({ message: "ended" }, 401)
  mode.authority = () => jsonResponse({ status: "ready", reference: REFERENCE })
  mode.save = () => jsonResponse({ status: "unauthenticated" }, 401)
  fetchMock.mockImplementation(async (url: unknown, init?: RequestInit) => {
    const path = requestPath(url)
    const method = requestMethod(init)
    if (path === "/api/portal/auth/session") return mode.session()
    if (path === "/api/portal/auth/activity") return mode.activity()
    if (path === "/api/portal/auth/sign-out" && method === "POST") return jsonResponse({ status: "ok" })
    if (path.includes("/questionnaire/authority")) return mode.authority(path)
    if (path.includes("/questionnaire") && method === "POST") return mode.save()
    return jsonResponse({ message: "unhandled" }, 500)
  })
  vi.stubGlobal("fetch", fetchMock)
  vi.stubGlobal("open", openMock)
  delete document.documentElement.dataset.portalSession
  delete document.documentElement.dataset.questionnaireRecovery
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" })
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
  clearHeldQuestionnaire()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  delete document.documentElement.dataset.portalSession
  delete document.documentElement.dataset.questionnaireRecovery
})

describe("dirty questionnaire idle-guard recovery", () => {
  it("keeps a parked dirty questionnaire through autosave 401 then visibility 401 while reauth is open", async () => {
    renderTogether()
    await dirtyThenExpire()
    expect(replaceExpired).not.toHaveBeenCalled()
    expectParkedChrome()
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Sign in without leaving this page" }))
    expect(screen.getByRole("status").textContent).toMatch(/sign-in expired|paused until you retry/i)

    fireEvent.click(screen.getByRole("button", { name: "Sign in without leaving this page" }))
    expect(openMock).toHaveBeenCalledWith("/login", "telloya-setup-reauth", expect.stringContaining("noopener"))

    mode.session = () => jsonResponse({ message: "ended" }, 401)
    document.dispatchEvent(new Event("visibilitychange"))
    await waitFor(() => {
      expect(fetchMock.mock.calls.filter(call => call[0] === "/api/portal/auth/session").length).toBeGreaterThan(1)
    })
    expect(screen.getByRole("dialog", { name: "Your sign-in expired" })).toBeInTheDocument()
    expect(replaceExpired).not.toHaveBeenCalled()
    expect(fetchMock.mock.calls.filter(call => call[0] === "/api/portal/auth/activity")).toHaveLength(0)
    expect(questionnairePosts()).toHaveLength(1)
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
    expect(window.location.search).not.toContain(MARKER)
  })

  it("does not autosave after a successful reauth until explicit Retry, including after waiting past the debounce", async () => {
    renderTogether()
    await dirtyThenExpire()
    const originalKey = questionnairePosts()[0]?.[1]?.headers?.["idempotency-key"]
    const moved = {
      ...deadlines(30 * 60 * 1000),
      expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(),
    }
    mode.session = () => jsonResponse(moved)
    mode.save = () => okSave(2)
    document.dispatchEvent(new Event("visibilitychange"))
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Your sign-in expired" })).not.toBeInTheDocument()
    })
    expect(replaceExpired).not.toHaveBeenCalled()
    expect(screen.getByLabelText("Trading name")).toHaveValue(MARKER)
    expect(authorityCalls().some(call => String(call[0]).includes(`binding=${IDENTITY_BINDING}`))).toBe(true)
    expect(JSON.stringify(authorityCalls())).not.toMatch(/QA-unsaved-marker|tradingName|customerId|authUserId/)
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 1300))
    })
    expect(questionnairePosts()).toHaveLength(1)
    fireEvent.click(screen.getByRole("button", { name: "Retry save" }))
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Your working hours" })).toBeInTheDocument()
    })
    expect(document.querySelector(".setup-questionnaire-save--panel")).toHaveTextContent(/^Saved$/)
    expect(questionnairePosts()).toHaveLength(2)
    expect(questionnairePosts()[1]?.[1]?.headers?.["idempotency-key"]).toBe(originalKey)
  })

  it("runs the same coordinator on Retry without a visibility event before any write", async () => {
    renderTogether()
    await dirtyThenExpire()
    mode.session = () => jsonResponse(deadlines(30 * 60 * 1000))
    mode.save = () => okSave(2)
    expect(questionnairePosts()).toHaveLength(1)
    fireEvent.click(screen.getByRole("button", { name: "Retry save" }))
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Your working hours" })).toBeInTheDocument()
    })
    expect(fetchMock.mock.calls.some(call => call[0] === "/api/portal/auth/session")).toBe(true)
    expect(authorityCalls().some(call => String(call[0]).includes(`binding=${IDENTITY_BINDING}`))).toBe(true)
    expect(questionnairePosts()).toHaveLength(2)
  })

  it("fail-closes when the original binding is denied for the same selector", async () => {
    renderTogether()
    await dirtyThenExpire()
    mode.session = () => jsonResponse(deadlines(30 * 60 * 1000))
    mode.authority = (url: string) => {
      expect(url).toContain(`selector=${REFERENCE}`)
      expect(url).toContain(`binding=${IDENTITY_BINDING}`)
      expect(url).not.toMatch(/customerId|authUserId/)
      return jsonResponse({ status: "forbidden", message: "This sign-in does not match the customer who started these answers." }, 403)
    }
    document.dispatchEvent(new Event("visibilitychange"))
    await waitFor(() => expect(replaceExpired).toHaveBeenCalledTimes(1))
    expect(questionnairePosts()).toHaveLength(1)
    expect(document.querySelector(".setup-questionnaire")?.getAttribute("aria-hidden")).toBe("true")
  })

  it("fail-closes on explicit abandon and ignores a late ready response", async () => {
    renderTogether()
    await dirtyThenExpire()
    let releaseAuthority: ((value: ReturnType<typeof jsonResponse>) => void) | null = null
    mode.session = () => jsonResponse(deadlines(30 * 60 * 1000))
    mode.authority = () => new Promise(resolve => {
      releaseAuthority = resolve
    })
    document.dispatchEvent(new Event("visibilitychange"))
    await waitFor(() => expect(fetchMock.mock.calls.some(call => String(call[0]).includes("/authority"))).toBe(true))
    fireEvent.click(screen.getByRole("button", { name: "Discard unsaved answers" }))
    expect(replaceExpired).toHaveBeenCalledTimes(1)
    expect(heldQuestionnaireDraft()).toBeNull()
    await act(async () => {
      releaseAuthority?.(jsonResponse({ status: "ready", reference: REFERENCE }))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(document.querySelector(".setup-questionnaire")?.getAttribute("aria-hidden")).toBe("true")
    expect(questionnairePosts()).toHaveLength(1)
  })

  it("fail-closes when navigating away from a parked questionnaire", async () => {
    const view = renderTogether()
    await dirtyThenExpire()
    navigation.pathname = "/portal"
    view.rerender(
      <>
        <a className="skip-link" href="#main-content">Skip to content</a>
        <header className="customer-header">
          <p className="customer-header-context">Mina Cole</p>
          <button type="button">Sign out</button>
        </header>
        <main className="customer-main" id="main-content">
          <div className="portal-private">Private case note</div>
        </main>
        <footer className="customer-footer">Footer</footer>
        <PortalIdleGuard />
      </>,
    )
    await waitFor(() => expect(replaceExpired).toHaveBeenCalledTimes(1))
  })

  it("keeps a stale 409 after reauth for explicit resolution and does not overwrite", async () => {
    renderTogether()
    await dirtyThenExpire()
    mode.session = () => jsonResponse(deadlines(30 * 60 * 1000))
    mode.save = () => jsonResponse({
      status: "stale",
      recordVersion: 4,
      message: "This page is out of date. Refresh it and try again. Your answers have not been overwritten.",
    }, 409)
    fireEvent.click(screen.getByRole("button", { name: "Retry save" }))
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Save my answers over the other changes" })).toBeInTheDocument()
    })
    expect(screen.getByLabelText("Trading name")).toHaveValue(MARKER)
    expect(replaceExpired).not.toHaveBeenCalled()
    expect(questionnairePosts()[0]?.[1]?.headers?.["idempotency-key"]).toBe(questionnairePosts()[1]?.[1]?.headers?.["idempotency-key"])
  })

  it("still hard-redirects a clean portal route on session 401", async () => {
    navigation.pathname = "/portal"
    render(
      <>
        <p className="customer-header-context">Mina Cole</p>
        <div className="portal-private">Private case note</div>
        <PortalIdleGuard />
      </>,
    )
    await waitFor(() => expect(document.documentElement.dataset.portalSession).toBeUndefined())
    mode.session = () => jsonResponse({ message: "ended" }, 401)
    document.dispatchEvent(new Event("visibilitychange"))
    await waitFor(() => expect(replaceExpired).toHaveBeenCalledTimes(1))
  })

  it("does not park a clean questionnaire or leak into storage", async () => {
    renderTogether()
    await waitFor(() => expect(document.documentElement.dataset.portalSession).toBeUndefined())
    mode.session = () => jsonResponse({ message: "ended" }, 401)
    document.dispatchEvent(new Event("visibilitychange"))
    await waitFor(() => expect(replaceExpired).toHaveBeenCalledTimes(1))
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })

  it("does not send queued work or release the hold when an older save succeeds during recovery", async () => {
    let releaseSave: ((value: ReturnType<typeof jsonResponse>) => void) | null = null
    mode.save = () => new Promise(resolve => {
      releaseSave = resolve
    })
    renderTogether()
    await waitFor(() => expect(document.documentElement.dataset.portalSession).toBeUndefined())
    fireEvent.change(screen.getByLabelText("Trading name"), { target: { value: MARKER } })
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }))
    await waitFor(() => expect(questionnairePosts()).toHaveLength(1))
    fireEvent.change(screen.getByLabelText("Trading name"), { target: { value: `${MARKER}-newer` } })
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }))
    mode.session = () => jsonResponse({ message: "ended" }, 401)
    document.dispatchEvent(new Event("visibilitychange"))
    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "Your sign-in expired" })).toBeInTheDocument()
    })
    await act(async () => {
      releaseSave?.(okSave(2))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(questionnairePosts()).toHaveLength(1)
    expect(heldQuestionnaireDraft()?.writesHeld).toBe(true)
    expect(heldQuestionnaireDraft()?.phase).toBe("expired")
    expect(replaceExpired).not.toHaveBeenCalled()
    expectParkedChrome()
    mode.session = () => jsonResponse(deadlines(30 * 60 * 1000))
    mode.save = () => okSave(3)
    fireEvent.click(screen.getByRole("button", { name: "Retry save" }))
    await waitFor(() => expect(questionnairePosts()).toHaveLength(2))
    const body = JSON.parse(String(questionnairePosts()[1]?.[1]?.body)) as {
      answers: { business: { tradingName: string } }
      expectedVersion: number
    }
    expect(body.answers.business.tradingName).toBe(`${MARKER}-newer`)
    expect(body.expectedVersion).toBe(2)
    expect(heldQuestionnaireDraft()).toBeNull()
  })

  it("does not release or reveal when an in-flight save returns 200 or 409 during a hold with no queued snapshot", async () => {
    for (const outcome of [
      { response: () => okSave(2), label: "200" },
      {
        response: () => jsonResponse({
          status: "stale",
          recordVersion: 4,
          message: "This page is out of date. Refresh it and try again. Your answers have not been overwritten.",
        }, 409),
        label: "409",
      },
    ] as const) {
      let releaseSave: ((value: ReturnType<typeof jsonResponse>) => void) | null = null
      mode.save = () => new Promise(resolve => {
        releaseSave = resolve
      })
      const view = renderTogether()
      await waitFor(() => expect(document.documentElement.dataset.portalSession).toBeUndefined())
      fireEvent.change(screen.getByLabelText("Trading name"), { target: { value: MARKER } })
      fireEvent.click(screen.getByRole("button", { name: "Save and continue" }))
      await waitFor(() => expect(questionnairePosts()).toHaveLength(1))
      mode.session = () => jsonResponse({ message: "ended" }, 401)
      document.dispatchEvent(new Event("visibilitychange"))
      await waitFor(() => {
        expect(screen.getByRole("dialog", { name: "Your sign-in expired" })).toBeInTheDocument()
      })
      await act(async () => {
        releaseSave?.(outcome.response())
        await Promise.resolve()
        await Promise.resolve()
      })
      expect(questionnairePosts()).toHaveLength(1)
      expect(heldQuestionnaireDraft()?.writesHeld).toBe(true)
      expect(replaceExpired).not.toHaveBeenCalled()
      expectParkedChrome()
      expect(screen.getByRole("dialog", { name: "Your sign-in expired" })).toBeInTheDocument()
      view.unmount()
      clearHeldQuestionnaire()
      fetchMock.mockClear()
      replaceExpired.mockClear()
      mode.session = () => jsonResponse(deadlines(30 * 60 * 1000))
      mode.save = () => jsonResponse({ status: "unauthenticated" }, 401)
    }
  })

  it("keeps private UI concealed during a second session check after reauth and fail-closes on a different identity", async () => {
    renderTogether()
    await dirtyThenExpire()
    mode.session = () => jsonResponse(deadlines(30 * 60 * 1000))
    document.dispatchEvent(new Event("visibilitychange"))
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Your sign-in expired" })).not.toBeInTheDocument()
    })
    expect(questionnairePosts()).toHaveLength(1)
    expect(heldQuestionnaireDraft()?.writesHeld).toBe(true)
    let releaseSession: ((value: ReturnType<typeof jsonResponse>) => void) | null = null
    let releaseAuthority: ((value: ReturnType<typeof jsonResponse>) => void) | null = null
    mode.session = () => new Promise(resolve => {
      releaseSession = resolve
    })
    mode.authority = () => new Promise(resolve => {
      releaseAuthority = resolve
    })
    document.dispatchEvent(new Event("visibilitychange"))
    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "Your sign-in expired" })).toBeInTheDocument()
      expect(screen.getByRole("status").textContent).toMatch(/Checking your sign-in/i)
    })
    expectParkedChrome()
    expect(document.querySelector(".setup-questionnaire")?.getAttribute("aria-hidden")).toBe("true")
    expect(questionnairePosts()).toHaveLength(1)
    await act(async () => {
      releaseSession?.(jsonResponse(deadlines(30 * 60 * 1000)))
      await Promise.resolve()
    })
    await waitFor(() => expect(releaseAuthority).not.toBeNull())
    expectParkedChrome()
    expect(questionnairePosts()).toHaveLength(1)
    await act(async () => {
      releaseAuthority?.(jsonResponse({
        status: "forbidden",
        message: "This sign-in does not match the customer who started these answers.",
      }, 403))
      await Promise.resolve()
    })
    await waitFor(() => expect(replaceExpired).toHaveBeenCalledTimes(1))
    expect(questionnairePosts()).toHaveLength(1)
  })

  it("stays concealed for unknown and expired second checks and ignores a late ready after discard", async () => {
    renderTogether()
    await dirtyThenExpire()
    mode.session = () => jsonResponse(deadlines(30 * 60 * 1000))
    document.dispatchEvent(new Event("visibilitychange"))
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Your sign-in expired" })).not.toBeInTheDocument()
    })
    let releaseSession: ((value: ReturnType<typeof jsonResponse>) => void) | null = null
    mode.session = () => new Promise(resolve => {
      releaseSession = resolve
    })
    document.dispatchEvent(new Event("visibilitychange"))
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toMatch(/Checking your sign-in/i)
    })
    expectParkedChrome()
    await act(async () => {
      releaseSession?.(jsonResponse({ message: "unavailable" }, 503))
      await Promise.resolve()
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(heldQuestionnaireDraft()?.phase).toBe("expired")
    })
    expect(replaceExpired).not.toHaveBeenCalled()
    expect(questionnairePosts()).toHaveLength(1)
    expectParkedChrome()

    mode.session = () => jsonResponse({ message: "ended" }, 401)
    document.dispatchEvent(new Event("visibilitychange"))
    await waitFor(() => {
      expect(heldQuestionnaireDraft()?.phase).toBe("expired")
    })
    expect(replaceExpired).not.toHaveBeenCalled()
    expect(questionnairePosts()).toHaveLength(1)

    let releaseAuthority: ((value: ReturnType<typeof jsonResponse>) => void) | null = null
    mode.session = () => jsonResponse(deadlines(30 * 60 * 1000))
    mode.authority = () => new Promise(resolve => {
      releaseAuthority = resolve
    })
    document.dispatchEvent(new Event("visibilitychange"))
    await waitFor(() => expect(releaseAuthority).not.toBeNull())
    fireEvent.click(screen.getByRole("button", { name: "Discard unsaved answers" }))
    expect(replaceExpired).toHaveBeenCalledTimes(1)
    expect(heldQuestionnaireDraft()).toBeNull()
    await act(async () => {
      releaseAuthority?.(jsonResponse({ status: "ready", reference: REFERENCE }))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(questionnairePosts()).toHaveLength(1)
  })

  it("purges the held draft through the sign-out path and fail-closes", async () => {
    renderTogether()
    await dirtyThenExpire()
    fireEvent.click(screen.getByRole("button", { name: "Sign out", hidden: true }))
    await waitFor(() => expect(replaceExpired).toHaveBeenCalledTimes(1))
    expect(replaceLogin).not.toHaveBeenCalled()
    expect(heldQuestionnaireDraft()).toBeNull()
    expect(questionnairePosts()).toHaveLength(1)
    expect(fetchMock.mock.calls.some(call => call[0] === "/api/portal/auth/sign-out")).toBe(true)
  })
})

describe("idle and absolute expiry during a dirty edit", () => {
  it("parks instead of tearing down when the idle deadline passes on a dirty questionnaire", async () => {
    vi.useFakeTimers()
    const body = deadlines(5_000)
    mode.session = () => jsonResponse(body)
    renderTogether()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(document.documentElement.dataset.portalSession).toBeUndefined()
    fireEvent.change(screen.getByLabelText("Trading name"), { target: { value: MARKER } })
    mode.session = () => jsonResponse({ message: "ended" }, 401)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(screen.getByRole("dialog", { name: "Your sign-in expired" })).toBeInTheDocument()
    expect(replaceExpired).not.toHaveBeenCalled()
    expectParkedChrome()
    expect(fetchMock.mock.calls.filter(call => call[0] === "/api/portal/auth/activity")).toHaveLength(0)
  })

  it("parks instead of tearing down when the absolute deadline passes on a dirty questionnaire", async () => {
    vi.useFakeTimers()
    const body = deadlines(30 * 60 * 1000, 5_000)
    mode.session = () => jsonResponse(body)
    renderTogether()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    fireEvent.change(screen.getByLabelText("Trading name"), { target: { value: MARKER } })
    mode.session = () => jsonResponse({ message: "ended" }, 401)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(screen.getByRole("dialog", { name: "Your sign-in expired" })).toBeInTheDocument()
    expect(replaceExpired).not.toHaveBeenCalled()
    expect(fetchMock.mock.calls.filter(call => call[0] === "/api/portal/auth/activity")).toHaveLength(0)
  })
})
