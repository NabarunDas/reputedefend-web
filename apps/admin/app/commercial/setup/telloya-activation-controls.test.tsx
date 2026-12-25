// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import type { SetupQueueItem } from "@/lib/commercial/setup-queue"
import { TelloyaActivationControls } from "./connection-verification"

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }))

const subscriptionId = "e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1"
const locationId = "d1d1d1d1-d1d1-41d1-81d1-d1d1d1d1d1d1"

const item = {
  subscriptionId,
  subscriptionVersion: 1,
  locations: [{ locationId, locationName: "High Street" }],
} as SetupQueueItem

function posted(call: unknown): { operation?: string; environment?: string; locationId?: string } {
  if (!Array.isArray(call) || call[1] == null || typeof call[1] !== "object") throw new Error("missing request")
  return JSON.parse(String((call[1] as RequestInit).body)) as { operation?: string; environment?: string; locationId?: string }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("Telloya activation controls", () => {
  it("checks development and production readiness and does not release either", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => {
      const body = JSON.parse(String(_init?.body)) as { environment?: string }
      const production = body.environment === "production"
      return new Response(JSON.stringify({
        message: "Live activation stays closed.",
        status: "closed",
        requirements: [{
          id: "provider_configuration",
          label: "Provider configuration",
          status: production ? "outstanding" : "met",
          explanation: production
            ? "Production provider configuration is unverified."
            : "A current dev configuration matches this location.",
        }],
      }), { status: 200, headers: { "content-type": "application/json" } })
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<TelloyaActivationControls item={item} />)
    fireEvent.click(screen.getByRole("button", { name: "Check readiness for High Street" }))
    await waitFor(() => expect(screen.getByRole("heading", { name: "Production" })).toBeInTheDocument())
    expect(screen.getByRole("heading", { name: "Development" })).toBeInTheDocument()
    expect(screen.getAllByText(/Production provider configuration is unverified/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Production forwarding stays unverified/).length).toBeGreaterThan(0)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls.map(posted).map(body => body.environment).sort()).toEqual(["dev", "production"])
    expect(posted(fetchMock.mock.calls[0])).toMatchObject({ operation: "evaluate", locationId })
    expect(screen.queryByRole("button", { name: "Customer release stays closed" })).toBeNull()
    expect(screen.getByText(/DEV operational testing and verified production forwarding are separate/)).toBeInTheDocument()
    expect(fetchMock.mock.calls.map(posted).some(body => body.operation === "release")).toBe(false)
  })

  it("suspends one location only after readiness shows the hold is closed", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => {
      const body = JSON.parse(String(_init?.body)) as { operation?: string }
      if (body.operation === "suspend") {
        return new Response(JSON.stringify({
          message: "This location is suspended. A new customer call is not admitted. An admitted call can still finish. Live answering stays off.",
          status: "suspended",
          live: false,
          activationPermitted: false,
        }), { status: 200, headers: { "content-type": "application/json" } })
      }
      return new Response(JSON.stringify({
        message: "Live activation stays closed.",
        status: "closed",
        requirements: [{ id: "controls", label: "Privacy and operational controls", status: "outstanding", explanation: "Live activation stays closed." }],
      }), { status: 200, headers: { "content-type": "application/json" } })
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<TelloyaActivationControls item={item} />)
    expect(screen.queryByRole("button", { name: "Suspend High Street" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Check readiness for High Street" }))
    await waitFor(() => expect(screen.getByRole("button", { name: "Suspend High Street" })).toBeInTheDocument())
    expect(screen.getByRole("button", { name: "Suspend High Street" })).toBeDisabled()
    fireEvent.click(screen.getByRole("checkbox", { name: /Confirm suspend for High Street/ }))
    fireEvent.click(screen.getByRole("button", { name: "Suspend High Street" }))
    await waitFor(() => expect(screen.getByText(/A new customer call is not admitted/)).toBeInTheDocument())
    const suspendCall = fetchMock.mock.calls.find(call => posted(call).operation === "suspend")
    expect(posted(suspendCall)).toMatchObject({
      operation: "suspend",
      environment: "dev",
      subscriptionId,
      locationId,
      subscriptionVersion: 1,
    })
    const headers = suspendCall?.[1]?.headers
    const key = headers && typeof headers === "object" && "idempotency-key" in headers
      ? String(headers["idempotency-key"])
      : ""
    expect(key).toMatch(/^[0-9a-f-]{36}$/)
  })

  it("shows outstanding managed verification as a readiness report, not a loading failure", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      message: "Live activation stays closed. The receptionist is not answering calls.",
      status: "closed",
      live: false,
      activationPermitted: false,
      reason: "managed_connection_unverified",
      nextAction: "Complete managed routing verification. Do not record a forwarding test as a substitute. Live answering stays off.",
      requirements: [{
        id: "managed_connection",
        label: "Managed routing verification",
        status: "outstanding",
        explanation: "Managed Business Number verification is outstanding. A forwarding test is not a substitute. Live answering stays off.",
      }],
    }), { status: 200, headers: { "content-type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)
    render(<TelloyaActivationControls item={item} />)
    fireEvent.click(screen.getByRole("button", { name: "Check readiness for High Street" }))
    await waitFor(() => expect(screen.getByRole("heading", { name: "Development" })).toBeInTheDocument())
    expect(screen.getByText(/Complete managed routing verification/)).toBeInTheDocument()
    expect(screen.getAllByText(/Managed Business Number verification is outstanding/).length).toBeGreaterThan(0)
    expect(screen.queryByRole("alert")).toBeNull()
    expect(screen.queryByRole("button", { name: "Customer release stays closed" })).toBeNull()
  })

  it("treats a genuine non-success readiness response as a loading failure even when requirements are present", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      message: "Managed Business Number verification is outstanding. Do not record a forwarding test as a substitute. Live answering stays off.",
      status: "denied",
      live: false,
      activationPermitted: false,
      reason: "managed_connection_unverified",
      requirements: [{
        id: "managed_connection",
        label: "Managed routing verification",
        status: "outstanding",
        explanation: "Managed Business Number verification is outstanding. A forwarding test is not a substitute. Live answering stays off.",
      }],
    }), { status: 403, headers: { "content-type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)
    render(<TelloyaActivationControls item={item} />)
    fireEvent.click(screen.getByRole("button", { name: "Check readiness for High Street" }))
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/not an empty successful report/))
    expect(screen.queryByRole("heading", { name: "Development" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Customer release stays closed" })).toBeNull()
  })

  it("shows a failed readiness request instead of an empty report", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({
      message: "Activation stays closed.",
    }), { status: 503, headers: { "content-type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)
    render(<TelloyaActivationControls item={item} />)
    fireEvent.click(screen.getByRole("button", { name: "Check readiness for High Street" }))
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/not an empty successful report/))
    expect(screen.queryByRole("heading", { name: "Development" })).toBeNull()
  })

  it("previews the activation note and does not queue it", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({
      message: "This is a preview of the draft activation note. It was not queued and it was not sent. Live answering stays off.",
      html: "<p>TELLOYA_ACTIVATION_CONFIRMATION</p>",
      queued: false,
      delivered: false,
      templateStatus: "DRAFT",
    }), { status: 200, headers: { "content-type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)
    render(<TelloyaActivationControls item={item} />)
    fireEvent.click(screen.getByRole("button", { name: "Preview the activation note for High Street" }))
    await waitFor(() => expect(screen.getByTitle("Activation note preview for High Street")).toBeInTheDocument())
    expect(posted(fetchMock.mock.calls[0])).toMatchObject({ operation: "welcome" })
    expect(screen.getByText(/was not queued and it was not sent/)).toBeInTheDocument()
    expect(screen.getByText(/Draft/)).toBeInTheDocument()
    expect(screen.getByText(/Not sent/)).toBeInTheDocument()
  })

  it("clears a location hold when a later readiness check fails", async () => {
    let fail = false
    const fetchMock = vi.fn(async () => fail
      ? new Response(JSON.stringify({ message: "Activation stays closed." }), { status: 503, headers: { "content-type": "application/json" } })
      : new Response(JSON.stringify({
        message: "Live activation stays closed.",
        status: "closed",
        requirements: [{ id: "controls", label: "Controls", status: "outstanding", explanation: "Live activation stays closed." }],
      }), { status: 200, headers: { "content-type": "application/json" } }))
    vi.stubGlobal("fetch", fetchMock)
    render(<TelloyaActivationControls item={item} />)
    fireEvent.click(screen.getByRole("button", { name: "Check readiness for High Street" }))
    await waitFor(() => expect(screen.getByRole("button", { name: "Suspend High Street" })).toBeInTheDocument())
    fail = true
    fireEvent.click(screen.getByRole("button", { name: "Check readiness for High Street" }))
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/not an empty successful report/))
    expect(screen.queryByRole("button", { name: "Suspend High Street" })).toBeNull()
  })

  it("shows grant revocation while the hold is closed and a DEV grant is open", async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { operation?: string; environment?: string }
      if (body.operation === "revoke") {
        return new Response(JSON.stringify({
          message: "The DEV operational grant is revoked. New calls are not admitted. An admitted call can still finish.",
          status: "revoked",
          live: false,
        }), { status: 200, headers: { "content-type": "application/json" } })
      }
      return new Response(JSON.stringify({
        message: "Live activation stays closed.",
        status: "closed",
        grantOpen: true,
        nextAction: "No valid named DEV operational grant is open. Unsuccessful and expired grants cannot admit calls.",
        requirements: [{
          id: "dev_grant",
          label: "DEV operational grant",
          status: "met",
          explanation: "A current authorised DEV operational grant is open for this location.",
        }],
      }), { status: 200, headers: { "content-type": "application/json" } })
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<TelloyaActivationControls item={item} />)
    fireEvent.click(screen.getByRole("button", { name: "Check readiness for High Street" }))
    await waitFor(() => expect(screen.getByRole("button", { name: "Revoke DEV grant for High Street" })).toBeInTheDocument())
    expect(screen.getByRole("button", { name: "Expire DEV grant for High Street" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("checkbox", { name: /Confirm revoke for High Street/ }))
    fireEvent.click(screen.getByRole("button", { name: "Revoke DEV grant for High Street" }))
    await waitFor(() => expect(screen.getByText(/The DEV operational grant is revoked/)).toBeInTheDocument())
    expect(posted(fetchMock.mock.calls.find(call => posted(call).operation === "revoke"))).toMatchObject({
      operation: "revoke",
      environment: "dev",
      locationId,
    })
  })

  it("does not expose one location's hold on another location", async () => {
    const dock = "d2d2d2d2-d2d2-42d2-82d2-d2d2d2d2d2d2"
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { locationId?: string }
      if (body.locationId === dock) {
        return new Response(JSON.stringify({ message: "Activation stays closed." }), { status: 503, headers: { "content-type": "application/json" } })
      }
      return new Response(JSON.stringify({
        message: "Live activation stays closed.",
        status: "closed",
        requirements: [{ id: "controls", label: "Controls", status: "outstanding", explanation: "Live activation stays closed." }],
      }), { status: 200, headers: { "content-type": "application/json" } })
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<TelloyaActivationControls item={{
      ...item,
      locations: [
        { locationId, locationName: "High Street" },
        { locationId: dock, locationName: "Dock" },
      ],
    } as SetupQueueItem} />)
    fireEvent.click(screen.getByRole("button", { name: "Check readiness for High Street" }))
    await waitFor(() => expect(screen.getByRole("button", { name: "Suspend High Street" })).toBeInTheDocument())
    fireEvent.click(screen.getByRole("button", { name: "Check readiness for Dock" }))
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/not an empty successful report/))
    expect(screen.getByRole("button", { name: "Suspend High Street" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Suspend Dock" })).toBeNull()
    expect(fetchMock.mock.calls.map(posted).some(body => body.locationId === dock && body.operation === "suspend")).toBe(false)
  })
})
