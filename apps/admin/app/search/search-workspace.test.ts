import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { setupServiceLabel } from "@/lib/commercial/telloya-service-status"
import {
  collectSearchSources,
  isControlFlowError,
  parseGuardList,
  parseSearchIndex,
  parseSetupRows,
  presentSearch,
  retrySearchHref,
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
const setup = {
  reference: "VC-26-AAAAAA",
  businessName: "Harbour",
  customerName: "Alex",
  product: "Telloya",
  locations: [{ locationName: "High Street" }],
  operationalStatus: "setup_started" as const,
  checklist: [{ key: "agent", state: "complete" as const }, { key: "test", state: "planned" as const }],
}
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
    expect(view.allSourcesUnavailable).toBe(false)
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
    expect(view.allSourcesUnavailable).toBe(false)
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
    expect(view.allSourcesUnavailable).toBe(false)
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
    expect(view.allSourcesUnavailable).toBe(true)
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
    expect(view.setupRows[0]?.serviceLabel).toBe("Testing")
    expect(view.operationRows).toHaveLength(1)
    expect(view.guardSubscriptions).toEqual([])
    expect(view.sourcesUnavailable).toBe(true)
    expect(view.allSourcesUnavailable).toBe(false)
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
    expect(view.allSourcesUnavailable).toBe(true)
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

describe("setup status labels and required nested fields", () => {
  it("keeps the trusted setupServiceLabel values and does not claim a live service", () => {
    const parsed = parseSetupRows([
      { ...setup, operationalStatus: "not_started", checklist: [] },
      { ...setup, operationalStatus: "setup_started", checklist: [{ key: "agent", state: "complete" }, { key: "test", state: "planned" }] },
      { ...setup, operationalStatus: "setup_started", checklist: [{ key: "agent", state: "complete" }, { key: "test", state: "complete" }] },
      { ...setup, operationalStatus: "awaiting_verification", checklist: [] },
      { ...setup, operationalStatus: "active", checklist: [], providerLane: "dev" },
      { ...setup, operationalStatus: "suspended", checklist: [] },
    ])
    expect(parsed?.map(row => row.serviceLabel)).toEqual([
      "In setup",
      "Testing",
      "Configured",
      "Ready for activation",
      "Active for DEV testing",
      "Suspended",
    ])
    expect(parsed?.some(row => /live answering|is live/i.test(row.serviceLabel))).toBe(false)
    expect(setupServiceLabel({ operationalStatus: "active", checklist: [], providerLane: "dev" })).toBe("Active for DEV testing")
    expect(setupServiceLabel({ operationalStatus: "active", checklist: [], providerLane: "production" })).toBe("Active")
  })

  it("rejects malformed setup locations and missing operational fields instead of dropping them", () => {
    expect(parseSetupRows([{ ...setup, locations: [{ locationName: 1 }] }])).toBeNull()
    expect(parseSetupRows([{ ...setup, locations: "High Street" }])).toBeNull()
    expect(parseSetupRows([{ ...setup, operationalStatus: "live" }])).toBeNull()
    expect(parseSetupRows([{ ...setup, checklist: "done" }])).toBeNull()
    expect(parseSetupRows([{ ...setup, checklist: [{ key: "agent", state: "ready" }] }])).toBeNull()
  })

  it("rejects shared-index pagination that claims more results without a cursor", () => {
    expect(parseSearchIndex({ status: "success", results: [], hasMore: true })).toBeNull()
    expect(parseSearchIndex({ status: "success", results: [], hasMore: true, nextCursor: "" })).toBeNull()
    expect(parseSearchIndex({ status: "success", results: [], hasMore: true, nextCursor: "abc" })).toEqual({
      status: "success",
      results: [],
      hasMore: true,
      nextCursor: "abc",
    })
  })

  it("accepts the real admin_global_search_v1 success shape, including a null nextCursor", () => {
    expect(parseSearchIndex({
      status: "success",
      results: [{
        id: "a033a000-0000-4000-8000-0000000000c1",
        label: "North Harbour",
        category: "client",
        href: "/records/client/a033a000-0000-4000-8000-0000000000c1",
        rank: 2,
      }],
      hasMore: false,
      nextCursor: null,
    })).toEqual({
      status: "success",
      results: [{
        id: "a033a000-0000-4000-8000-0000000000c1",
        label: "North Harbour",
        category: "client",
        href: "/records/client/a033a000-0000-4000-8000-0000000000c1",
      }],
      hasMore: false,
      nextCursor: undefined,
    })
  })

  it("accepts a real setup-queue item contract and labels it from operationalStatus and checklist", () => {
    const parsed = parseSetupRows([{
      reference: "VC-26-HND2AB",
      customerName: "Alex Baker",
      businessName: "Harbour Bakery",
      product: "Telloya",
      locations: [{ locationId: "a033a000-0000-4000-8000-000000000021", locationName: "High Street" }],
      operationalStatus: "setup_started",
      checklist: [
        { key: "payment", label: "Payment confirmed", state: "complete" },
        { key: "agent", label: "AI receptionist configuration", state: "planned" },
        { key: "test", label: "Test call and verification", state: "planned" },
      ],
      subscriptionId: "a033a000-0000-4000-8000-000000000031",
    }])
    expect(parsed).toEqual([expect.objectContaining({
      reference: "VC-26-HND2AB",
      businessName: "Harbour Bakery",
      customerName: "Alex Baker",
      product: "Telloya",
      operationalStatus: "setup_started",
      serviceLabel: "In setup",
    })])
  })
})

describe("guard search adapter boundary", () => {
  it("treats a missing or non-array subscriptions field as unavailable, not an empty match set", () => {
    expect(parseGuardList(null)).toBeNull()
    expect(parseGuardList({})).toBeNull()
    expect(parseGuardList({ subscriptions: undefined })).toBeNull()
    expect(parseGuardList({ requests: [], subscriptions: "nope" })).toBeNull()
    expect(parseGuardList({ subscriptions: [{ businessName: "Harbour" }] })).toBeNull()
    expect(parseGuardList({ subscriptions: [] })).toEqual({ subscriptions: [] })
  })

  it("does not let loadGuard empty-array fallbacks run on the search path", () => {
    const queries = readFileSync(new URL("../../lib/guard/queries.ts", import.meta.url), "utf8")
    const page = readFileSync(new URL("./page.tsx", import.meta.url), "utf8")
    expect(queries).toContain("export async function loadGuardSearch")
    expect(queries).toMatch(/export async function loadGuardSearch[\s\S]*return result/)
    expect(page).toContain("loadGuardSearch")
    expect(page).not.toMatch(/guard: \(\) => loadGuard\(\)/)
    expect(queries).toMatch(/export async function loadGuard\(\)[\s\S]*subscriptions: result\.subscriptions \|\| \[\]/)
  })
})

describe("search retry href", () => {
  it("preserves the query and a valid cursor, and drops an invalid cursor", () => {
    expect(retrySearchHref("Harbour bakery", "abc", true)).toBe("/search?q=Harbour+bakery&cursor=abc")
    expect(retrySearchHref("Harbour bakery", "abc", false)).toBe("/search?q=Harbour+bakery")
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
    expect(presentSearch("zz", sources).allSourcesUnavailable).toBe(false)
  })
})
