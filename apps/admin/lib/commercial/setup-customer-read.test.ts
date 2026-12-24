import { describe, expect, it } from "vitest"
import { resolveTelloyaSetupCustomer, type SetupCustomerReadItem } from "./setup-customer-read"

function item(overrides: Partial<SetupCustomerReadItem> & Pick<SetupCustomerReadItem, "reference">): SetupCustomerReadItem {
  return {
    operationalStatus: "setup_started",
    nextAction: "Review questionnaire progress",
    connectionMethod: "existing_forwarding",
    ...overrides,
  }
}

describe("Telloya setup customer route", () => {
  it("opens a customer who is still on the setup queue without a managed read", () => {
    const queued = item({
      reference: "VC-26-QUEUE1",
      connectionMethod: "managed_business_number",
      nextAction: "Prepare managed number routing",
    })
    expect(resolveTelloyaSetupCustomer({
      queue: [queued],
      reference: "vc-26-queue1",
      managed: undefined,
    })).toEqual({ status: "ready", item: queued, source: "queue" })
  })

  it("keeps a Managed Business Number customer on the existing setup journey", () => {
    const queued = item({
      reference: "VC-26-MBN001",
      connectionMethod: "managed_business_number",
      operationalStatus: "setup_started",
      nextAction: "Prepare managed number routing",
    })
    const resolved = resolveTelloyaSetupCustomer({
      queue: [queued],
      reference: "VC-26-MBN001",
      managed: undefined,
    })
    expect(resolved).toMatchObject({
      status: "ready",
      source: "queue",
      item: { connectionMethod: "managed_business_number", nextAction: "Prepare managed number routing" },
    })
  })

  it("opens an active customer from the managed-service read", () => {
    const managed = item({
      reference: "VC-26-LIVE01",
      operationalStatus: "active",
      nextAction: "Manage live service",
    })
    expect(resolveTelloyaSetupCustomer({
      queue: [],
      reference: "VC-26-LIVE01",
      managed,
    })).toEqual({ status: "ready", item: managed, source: "managed" })
  })

  it("opens a suspended customer from the managed-service read", () => {
    const managed = item({
      reference: "VC-26-HOLD01",
      operationalStatus: "suspended",
      nextAction: "Manage suspended service",
    })
    expect(resolveTelloyaSetupCustomer({
      queue: [],
      reference: "VC-26-HOLD01",
      managed,
    })).toEqual({ status: "ready", item: managed, source: "managed" })
  })

  it("treats an unknown reference as not found", () => {
    expect(resolveTelloyaSetupCustomer({
      queue: [item({ reference: "VC-26-OTHER1" })],
      reference: "VC-26-MISS01",
      managed: null,
    })).toEqual({ status: "not_found" })
  })

  it("does not treat a queued customer as an unreadable managed service", () => {
    const queued = item({ reference: "VC-26-QUEUE2" })
    expect(resolveTelloyaSetupCustomer({
      queue: [queued],
      reference: "VC-26-QUEUE2",
      managed: undefined,
    }).status).toBe("ready")
    expect(resolveTelloyaSetupCustomer({
      queue: [queued],
      reference: "VC-26-QUEUE2",
      managed: null,
    })).toEqual({ status: "ready", item: queued, source: "queue" })
  })

  it("reports an unreadable managed service separately from a missing customer", () => {
    expect(resolveTelloyaSetupCustomer({
      queue: [],
      reference: "VC-26-DOWN01",
      managed: undefined,
    })).toEqual({ status: "item_unavailable" })
  })

  it("reports a queue read failure without looking up a managed service", () => {
    expect(resolveTelloyaSetupCustomer({
      queue: null,
      reference: "VC-26-QUEUE1",
      managed: undefined,
    })).toEqual({ status: "queue_unavailable" })
  })
})
