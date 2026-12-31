import { describe, expect, it } from "vitest"
import {
  collectSearchSources,
  isControlFlowError,
  presentSearch,
  settleSource,
  type SearchLoaders,
  type SettledSearch,
} from "./search-workspace"

function redirectError() {
  return Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login" })
}

const indexHit = {
  status: "success" as const,
  results: [{ id: "c1", label: "North Harbour", category: "customer", href: "/records/customer/c1" }],
}

const enquiry = { id: "e1", name: "Alex", business: "Harbour", enquiryRef: "TY-26-AAAAAA", status: "new", source: "telloya" }
const setup = { reference: "VC-26-AAAAAA", businessName: "Harbour", customerName: "Alex", product: "Telloya", locations: [{ locationName: "High Street" }] }
const guard = { subscriptions: [{ id: "g1", businessName: "Harbour", customerName: "Alex", locationName: "High Street", lifecycleState: "active" }] }
const operation = { subscriptionId: "s1", environment: "dev", e164: "+441632960441", businessName: "Harbour", locationName: "High Street", agentBound: false }

function loaders(patch: Partial<SearchLoaders> = {}): SearchLoaders {
  return {
    search: async () => ({ status: "success", results: [] }),
    enquiries: async () => [],
    setup: async () => [],
    guard: async () => ({ subscriptions: [] }),
    operations: async () => [],
    ...patch,
  }
}

async function viewFor(q: string, setupEnabled: boolean, patch: Partial<SearchLoaders> = {}) {
  return presentSearch(q, await collectSearchSources(q.length >= 2, setupEnabled, loaders(patch)))
}

describe("admin search source settling", () => {
  it("rethrows authentication redirects and does not swallow them as unavailable", async () => {
    expect(isControlFlowError(redirectError())).toBe(true)
    await expect(settleSource(() => Promise.reject(redirectError()), () => [])).rejects.toMatchObject({ digest: expect.stringContaining("NEXT_REDIRECT") })
    await expect(collectSearchSources(true, true, loaders({
      search: async () => { throw redirectError() },
    }))).rejects.toMatchObject({ digest: expect.stringContaining("NEXT_REDIRECT") })
    const notFound = Object.assign(new Error("NEXT_NOT_FOUND"), { digest: "NEXT_NOT_FOUND" })
    await expect(settleSource(() => Promise.reject(notFound), () => [])).rejects.toMatchObject({ digest: "NEXT_NOT_FOUND" })
  })

  it("treats all-success zero matches as a complete miss", async () => {
    const view = await viewFor("zz", true)
    expect(view.completeMiss).toBe(true)
    expect(view.searchedOnlyEmpty).toBe(false)
    expect(view.sourcesUnavailable).toBe(false)
  })

  it("keeps matches when one ordinary source throws", async () => {
    const view = await viewFor("Harbour", true, {
      search: async () => indexHit,
      enquiries: async () => { throw new Error("timeout") },
    })
    expect(view.index?.results).toEqual(indexHit.results)
    expect(view.enquiryRows).toEqual([])
    expect(view.completeMiss).toBe(false)
    expect(view.sourcesUnavailable).toBe(true)
  })

  it("keeps matches when the shared index returns unavailable and enquiries succeed", async () => {
    const view = await viewFor("Harbour", true, {
      search: async () => ({ status: "error" }),
      enquiries: async () => [enquiry],
    })
    expect(view.index).toBeNull()
    expect(view.enquiryRows).toEqual([expect.objectContaining({ id: "e1" })])
    expect(view.completeMiss).toBe(false)
    expect(view.sourcesUnavailable).toBe(true)
  })

  it("marks each enabled source unavailable for thrown and invalid shapes", async () => {
    const thrown = await collectSearchSources(true, true, loaders({
      search: async () => { throw new Error("PostgREST") },
      enquiries: async () => ({ not: "an array" }),
      setup: async () => "nope",
      guard: async () => null,
      operations: async () => ({ items: [] }),
    }))
    expect(thrown.index.kind).toBe("unavailable")
    expect(thrown.enquiries.kind).toBe("unavailable")
    expect(thrown.setup.kind).toBe("unavailable")
    expect(thrown.guard.kind).toBe("unavailable")
    expect(thrown.operations.kind).toBe("unavailable")
    const view = presentSearch("Harbour", thrown)
    expect(view.completeMiss).toBe(false)
    expect(view.sourcesUnavailable).toBe(true)
    expect(view.setupUnavailable).toBe(true)
  })

  it("treats disabled setup as not searched, not failed, and qualifies empty results", async () => {
    let setupCalls = 0
    const view = await viewFor("zz", false, {
      setup: async () => { setupCalls += 1; return [] },
    })
    expect(setupCalls).toBe(0)
    expect(view.setupNotSearched).toBe(true)
    expect(view.setupUnavailable).toBe(false)
    expect(view.completeMiss).toBe(false)
    expect(view.searchedOnlyEmpty).toBe(true)
    expect(view.sourcesUnavailable).toBe(false)
  })

  it("shows partial matches across surviving sources", async () => {
    const view = await viewFor("Harbour", true, {
      search: async () => indexHit,
      enquiries: async () => [enquiry],
      setup: async () => [setup],
      guard: async () => { throw new Error("timeout") },
      operations: async () => [operation],
    })
    expect(view.index?.results).toHaveLength(1)
    expect(view.enquiryRows).toHaveLength(1)
    expect(view.setupRows).toHaveLength(1)
    expect(view.operationRows).toHaveLength(1)
    expect(view.guardSubscriptions).toEqual([])
    expect(view.sourcesUnavailable).toBe(true)
    expect(view.completeMiss).toBe(false)
  })

  it("does not claim a complete miss when every enabled source is unavailable", async () => {
    const view = await viewFor("Harbour", true, {
      search: async () => { throw new Error("down") },
      enquiries: async () => { throw new Error("down") },
      setup: async () => { throw new Error("down") },
      guard: async () => { throw new Error("down") },
      operations: async () => { throw new Error("down") },
    })
    expect(view.sourcesUnavailable).toBe(true)
    expect(view.completeMiss).toBe(false)
    expect(view.searchedOnlyEmpty).toBe(false)
  })

  it("surfaces invalid query and cursor without treating them as a complete miss", async () => {
    const invalidQuery = await viewFor("Harbour", true, {
      search: async () => ({ status: "invalid", reason: "invalid_query" }),
    })
    expect(invalidQuery.indexInvalid?.reason).toBe("invalid_query")
    expect(invalidQuery.completeMiss).toBe(false)
    const invalidCursor = await viewFor("Harbour", true, {
      search: async () => ({ status: "invalid", reason: "invalid_cursor" }),
    })
    expect(invalidCursor.indexInvalid?.reason).toBe("invalid_cursor")
    expect(invalidCursor.completeMiss).toBe(false)
  })

  it("does not call loaders until the query is ready", async () => {
    let called = 0
    const sources = await collectSearchSources(false, true, loaders({
      search: async () => { called += 1; return indexHit },
    }))
    expect(called).toBe(0)
    expect(presentSearch("a", sources).ready).toBe(false)
  })
})

describe("presentSearch copy guards", () => {
  it("never sets completeMiss when an enabled source failed", () => {
    const sources: SettledSearch = {
      index: { kind: "success", value: { status: "success", results: [] } },
      enquiries: { kind: "unavailable" },
      setup: { kind: "success", value: [] },
      guard: { kind: "success", value: { subscriptions: [] } },
      operations: { kind: "success", value: [] },
    }
    expect(presentSearch("zz", sources).completeMiss).toBe(false)
    expect(presentSearch("zz", sources).sourcesUnavailable).toBe(true)
  })
})
