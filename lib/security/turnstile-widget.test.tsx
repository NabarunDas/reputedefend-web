// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { createRef } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { TURNSTILE_ACTIONS, TURNSTILE_SCRIPT_SRC, TURNSTILE_USER_MESSAGE } from "./turnstile-public"
import { TurnstileField, type TurnstileFieldHandle } from "./turnstile-widget"

afterEach(() => {
  cleanup()
  document.head.replaceChildren()
  delete window.turnstile
})

describe("TurnstileField", () => {
  it("loads only the explicit Cloudflare script and executes Managed mode on demand", async () => {
    const renderWidget = vi.fn().mockReturnValue("widget-1")
    const execute = vi.fn()
    const getResponse = vi.fn().mockReturnValue("")
    window.turnstile = {
      render: renderWidget,
      reset: vi.fn(),
      remove: vi.fn(),
      execute,
      getResponse,
    }
    const ref = createRef<TurnstileFieldHandle>()
    render(<TurnstileField ref={ref} siteKey="site-telloya-live" action={TURNSTILE_ACTIONS.telloyaEnquiry} />)
    await waitFor(() => expect(renderWidget).toHaveBeenCalled())
    expect(renderWidget.mock.calls[0][1]).toMatchObject({
      sitekey: "site-telloya-live",
      action: TURNSTILE_ACTIONS.telloyaEnquiry,
      appearance: "interaction-only",
      execution: "execute",
    })
    const pending = ref.current?.waitForToken()
    expect(execute).toHaveBeenCalledWith("widget-1")
    renderWidget.mock.calls[0][1].callback("issued-token")
    await expect(pending).resolves.toBe("issued-token")
    expect(document.querySelectorAll(`script[src="${TURNSTILE_SCRIPT_SRC}"]`)).toHaveLength(0)
  })

  it("surfaces a blocked-script failure without throwing", async () => {
    const originalCreate = document.createElement.bind(document)
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      const element = originalCreate(tag)
      if (tag === "script") {
        queueMicrotask(() => element.dispatchEvent(new Event("error")))
      }
      return element
    })
    render(<TurnstileField siteKey="site-telloya-live" action={TURNSTILE_ACTIONS.telloyaEnquiry} />)
    expect((await screen.findByRole("status")).textContent).toBe(TURNSTILE_USER_MESSAGE.unavailable)
  })
})
