// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { createRef } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  TURNSTILE_ACTIONS,
  TURNSTILE_CHALLENGE_WAIT_MS,
  TURNSTILE_SCRIPT_SRC,
  TURNSTILE_USER_MESSAGE,
} from "./turnstile-public"
import { resetTurnstileLoader, TurnstileField, type TurnstileFieldHandle } from "./turnstile-widget"

function mockApi() {
  return {
    render: vi.fn().mockReturnValue("widget-1"),
    reset: vi.fn(),
    remove: vi.fn(),
    execute: vi.fn(),
    getResponse: vi.fn().mockReturnValue(""),
  }
}

function interceptScripts(onCreate: (script: HTMLScriptElement, index: number) => void) {
  const originalCreate = document.createElement.bind(document)
  let index = 0
  vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
    const element = originalCreate(tag)
    if (tag === "script") {
      onCreate(element as HTMLScriptElement, index)
      index += 1
    }
    return element
  })
}

afterEach(() => {
  cleanup()
  resetTurnstileLoader()
  document.head.replaceChildren()
  delete window.turnstile
  vi.restoreAllMocks()
})

describe("TurnstileField", () => {
  it("does not use a 15-second cut-off for interactive challenges", () => {
    expect(TURNSTILE_CHALLENGE_WAIT_MS).toBeGreaterThanOrEqual(60_000)
  })

  it("loads only the explicit Cloudflare script and executes Managed mode on demand", async () => {
    const api = mockApi()
    window.turnstile = api
    const ref = createRef<TurnstileFieldHandle>()
    render(<TurnstileField ref={ref} siteKey="site-telloya-live" action={TURNSTILE_ACTIONS.telloyaEnquiry} />)
    await waitFor(() => expect(api.render).toHaveBeenCalled())
    expect(api.render.mock.calls[0][1]).toMatchObject({
      sitekey: "site-telloya-live",
      action: TURNSTILE_ACTIONS.telloyaEnquiry,
      appearance: "interaction-only",
      execution: "execute",
    })
    expect(api.render.mock.calls[0][1]).not.toHaveProperty("cdata")
    const pending = ref.current?.waitForToken()
    expect(api.execute).toHaveBeenCalledWith("widget-1")
    api.render.mock.calls[0][1].callback("issued-token")
    await expect(pending).resolves.toBe("issued-token")
    expect(document.querySelectorAll(`script[src="${TURNSTILE_SCRIPT_SRC}"]`)).toHaveLength(0)
  })

  it("registers the waiter before execute so the first click can succeed before the script loads", async () => {
    const api = mockApi()
    interceptScripts(script => {
      queueMicrotask(() => {
        window.turnstile = api
        script.dispatchEvent(new Event("load"))
      })
    })
    const ref = createRef<TurnstileFieldHandle>()
    render(<TurnstileField ref={ref} siteKey="site-telloya-live" action={TURNSTILE_ACTIONS.telloyaEnquiry} />)
    const pending = ref.current?.waitForToken()
    expect(api.execute).not.toHaveBeenCalled()
    await waitFor(() => expect(api.execute).toHaveBeenCalledWith("widget-1"))
    api.render.mock.calls[0][1].callback("first-click-token")
    await expect(pending).resolves.toBe("first-click-token")
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe(""))
  })

  it("retries a blocked script and then completes the challenge", async () => {
    const api = mockApi()
    interceptScripts((script, index) => {
      queueMicrotask(() => {
        if (index === 0) {
          script.dispatchEvent(new Event("error"))
          return
        }
        window.turnstile = api
        script.dispatchEvent(new Event("load"))
      })
    })
    const ref = createRef<TurnstileFieldHandle>()
    render(<TurnstileField ref={ref} siteKey="site-telloya-live" action={TURNSTILE_ACTIONS.telloyaEnquiry} />)
    const pending = ref.current?.waitForToken()
    await waitFor(() => expect(api.execute).toHaveBeenCalled())
    api.render.mock.calls[0][1].callback("after-retry")
    await expect(pending).resolves.toBe("after-retry")
  })

  it("surfaces a blocked-script failure without throwing", async () => {
    interceptScripts(script => {
      queueMicrotask(() => script.dispatchEvent(new Event("error")))
    })
    render(<TurnstileField siteKey="site-telloya-live" action={TURNSTILE_ACTIONS.telloyaEnquiry} />)
    expect((await screen.findByRole("status")).textContent).toBe(TURNSTILE_USER_MESSAGE.unavailable)
  })

  it("expires a waiting challenge and ignores a stale callback after reset", async () => {
    const api = mockApi()
    window.turnstile = api
    const ref = createRef<TurnstileFieldHandle>()
    render(<TurnstileField ref={ref} siteKey="site-telloya-live" action={TURNSTILE_ACTIONS.telloyaEnquiry} />)
    await waitFor(() => expect(api.render).toHaveBeenCalledTimes(1))
    const pending = ref.current?.waitForToken()
    api.render.mock.calls[0][1]["expired-callback"]()
    await expect(pending).resolves.toBe("")
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe(TURNSTILE_USER_MESSAGE.expired))
    await waitFor(() => expect(api.render).toHaveBeenCalledTimes(2))
    const next = ref.current?.waitForToken()
    await waitFor(() => expect(api.execute).toHaveBeenCalledTimes(2))
    api.render.mock.calls[1][1].callback("fresh-token")
    await expect(next).resolves.toBe("fresh-token")
  })

  it("does not resolve a later waitForToken from a delayed callback after expire or reset", async () => {
    const api = mockApi()
    window.turnstile = api
    const ref = createRef<TurnstileFieldHandle>()
    render(<TurnstileField ref={ref} siteKey="site-telloya-live" action={TURNSTILE_ACTIONS.telloyaEnquiry} />)
    await waitFor(() => expect(api.render).toHaveBeenCalledTimes(1))

    const expiredWait = ref.current?.waitForToken()
    const expiredChallenge = api.render.mock.calls[0][1]
    expiredChallenge["expired-callback"]()
    await expect(expiredWait).resolves.toBe("")
    await waitFor(() => expect(api.render).toHaveBeenCalledTimes(2))

    const afterExpire = ref.current?.waitForToken()
    let afterExpireToken: string | undefined
    void afterExpire?.then(token => { afterExpireToken = token })
    await waitFor(() => expect(api.execute).toHaveBeenCalledTimes(2))
    expiredChallenge.callback("delayed-expired-token")
    await act(async () => { await Promise.resolve() })
    expect(afterExpireToken).toBeUndefined()
    api.render.mock.calls[1][1].callback("fresh-after-expire")
    await expect(afterExpire).resolves.toBe("fresh-after-expire")

    const resetWait = ref.current?.waitForToken()
    const resetChallenge = api.render.mock.calls[1][1]
    ref.current?.reset()
    await expect(resetWait).resolves.toBe("")
    await waitFor(() => expect(api.render).toHaveBeenCalledTimes(3))

    const afterReset = ref.current?.waitForToken()
    let afterResetToken: string | undefined
    void afterReset?.then(token => { afterResetToken = token })
    await waitFor(() => expect(api.execute).toHaveBeenCalledTimes(4))
    resetChallenge.callback("delayed-reset-token")
    await act(async () => { await Promise.resolve() })
    expect(afterResetToken).toBeUndefined()
    api.render.mock.calls[2][1].callback("fresh-after-reset")
    await expect(afterReset).resolves.toBe("fresh-after-reset")
  })

  it("cancels pending waiters on unmount so a late callback cannot reuse a token", async () => {
    const api = mockApi()
    window.turnstile = api
    const ref = createRef<TurnstileFieldHandle>()
    const view = render(<TurnstileField ref={ref} siteKey="site-telloya-live" action={TURNSTILE_ACTIONS.telloyaEnquiry} />)
    await waitFor(() => expect(api.render).toHaveBeenCalled())
    const pending = ref.current?.waitForToken()
    view.unmount()
    await expect(pending).resolves.toBe("")
    api.render.mock.calls[0][1].callback("late-token")
    await expect(pending).resolves.toBe("")
  })

  it("coalesces rapid waitForToken calls into a single execute", async () => {
    const api = mockApi()
    window.turnstile = api
    const ref = createRef<TurnstileFieldHandle>()
    render(<TurnstileField ref={ref} siteKey="site-telloya-live" action={TURNSTILE_ACTIONS.telloyaEnquiry} />)
    await waitFor(() => expect(api.render).toHaveBeenCalled())
    let first: Promise<string> | undefined
    let second: Promise<string> | undefined
    act(() => {
      first = ref.current?.waitForToken()
      second = ref.current?.waitForToken()
    })
    expect(api.execute).toHaveBeenCalledTimes(1)
    api.render.mock.calls[0][1].callback("shared-token")
    await expect(first).resolves.toBe("shared-token")
    await expect(second).resolves.toBe("shared-token")
  })
})
