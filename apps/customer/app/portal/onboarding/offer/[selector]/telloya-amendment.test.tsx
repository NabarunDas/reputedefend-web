// @vitest-environment jsdom
import React from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { TelloyaAmendmentRequest } from "./telloya-amendment"

afterEach(() => cleanup())

describe("Telloya amendment request", () => {
  it("stays closed until a customer revision is explicitly enabled", () => {
    render(<TelloyaAmendmentRequest enabled={false} />)
    expect(screen.getByText(/original offer and its agreement stay as they are until that replacement is successfully issued/)).toBeTruthy()
    expect(screen.getByText(/This request is not saved until you send it/)).toBeTruthy()
    expect(screen.getByText(/Extra-minute choices and confirmations are never stored here/)).toBeTruthy()
    expect(screen.getByRole("button", { name: "Request changes" })).toHaveProperty("disabled", true)
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })

  it("warns before leaving with unsent amendment text and does not persist it", () => {
    render(<TelloyaAmendmentRequest enabled selector={"ab".repeat(32)} />)
    fireEvent.change(screen.getByLabelText("What should change?"), {
      target: { value: "Please add Relaunch Guard." },
    })
    const event = new Event("beforeunload", { cancelable: true }) as BeforeUnloadEvent
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })
})
