/** @vitest-environment jsdom */
import React from "react"
import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { ConnectivityNotice } from "./connectivity-notice"

afterEach(() => {
  cleanup()
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true })
})

describe("ConnectivityNotice", () => {
  it("stays silent while the browser reports online", () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true })
    render(<ConnectivityNotice />)
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("announces a non-blocking offline hint and clears it on reconnect", () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false })
    render(<ConnectivityNotice />)
    expect(screen.getByRole("status").textContent).toBe("You’re offline. Check your connection and try again.")
    act(() => {
      Object.defineProperty(navigator, "onLine", { configurable: true, value: true })
      window.dispatchEvent(new Event("online"))
    })
    expect(screen.queryByRole("status")).toBeNull()
  })
})
