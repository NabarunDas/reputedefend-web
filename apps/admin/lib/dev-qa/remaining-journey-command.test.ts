import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock("@/lib/auth/backend", async original => ({
  ...await original<typeof import("@/lib/auth/backend")>(),
  backend: () => mocks,
  tokenHash: (value: string) => `hash-${value.slice(0, 8)}`,
}))

import { remainingJourneyCommand } from "./remaining-journey-command"
import { sessionCookie } from "@/lib/auth/config"
import { remainingJourneyHistory } from "./remaining-journey"

const origin = "https://admin.profilerelaunch.com"
const caseId = "55555555-5555-4555-8555-555555555555"
const key = "33333333-3333-4333-8333-333333333333"
const fixtureDetail = {
  id: caseId,
  reference: "RV-26-MRVWQ2",
  version: 4,
  events: [],
}

function req(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`${origin}/api/dev-qa/remaining-journey`, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      "idempotency-key": key,
      cookie: `${sessionCookie}=${"a".repeat(64)}`,
      ...headers,
    },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.stubEnv("ADMIN_AUTH_ENABLED", "true")
  vi.stubEnv("ADMIN_ORIGIN", origin)
  vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
  vi.stubEnv("SUPABASE_SECRET_KEY", "test")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  mocks.rpc.mockReset()
})
afterEach(() => {
  vi.unstubAllEnvs()
})

describe("remaining journey command", () => {
  it("refuses Meadow, production, and an outcome before pending is recorded", async () => {
    mocks.rpc.mockResolvedValue({ ...fixtureDetail, reference: "RV-26-KVCR8E" })
    const meadow = await remainingJourneyCommand(req({
      caseId, version: 4, step: "case_preparation", note: "Isolated rehearsal note.", confirmed: true,
    }))
    expect(meadow.status).toBe(403)
    expect(await meadow.json()).toMatchObject({ message: expect.stringMatching(/Meadow/) })

    mocks.rpc.mockResolvedValue({ ...fixtureDetail, reference: "RV-26-QATEST" })
    const qatest = await remainingJourneyCommand(req({
      caseId, version: 4, step: "case_preparation", note: "Isolated rehearsal note.", confirmed: true,
    }))
    expect(qatest.status).toBe(403)
    expect(await qatest.json()).toMatchObject({ message: expect.stringMatching(/designated isolated Managed Review/) })

    mocks.rpc.mockResolvedValue({ ...fixtureDetail, reference: "RV-26-ZEPMNB" })
    const harbour = await remainingJourneyCommand(req({
      caseId, version: 4, step: "case_preparation", note: "Isolated rehearsal note.", confirmed: true,
    }))
    expect(harbour.status).toBe(403)

    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("SUPABASE_URL", "https://cxwwekdzkkjjbiyofrov.supabase.co")
    mocks.rpc.mockResolvedValue(fixtureDetail)
    const production = await remainingJourneyCommand(req({
      caseId, version: 4, step: "case_preparation", note: "Isolated rehearsal note.", confirmed: true,
    }))
    expect(production.status).toBe(403)
    expect(await production.json()).toMatchObject({ message: expect.stringMatching(/production/) })
    vi.stubEnv("VERCEL_ENV", "")
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")

    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_case_detail_v1") return fixtureDetail
      throw new Error(`unexpected rpc ${name}`)
    })
    const skipAccess = await remainingJourneyCommand(req({
      caseId, version: 4, step: "case_preparation", note: "Prepared the isolated pack.", confirmed: true,
    }))
    expect(skipAccess.status).toBe(409)
    expect(await skipAccess.json()).toMatchObject({ message: expect.stringMatching(/manager_access_prerequisite/) })

    const premature = await remainingJourneyCommand(req({
      caseId, version: 4, step: "successful_outcome", note: "Claiming success too early.", confirmed: true,
    }))
    expect(premature.status).toBe(409)
    expect(await premature.json()).toMatchObject({ message: expect.stringMatching(/pending stage/) })
    expect(mocks.rpc.mock.calls.some(call => call[0] === "admin_case_command_v1")).toBe(false)
    expect(mocks.rpc.mock.calls.some(call => call[0] === "admin_manager_access_command_v1")).toBe(false)
  })

  it("records a labelled internal note and does not call Google, payment or authorisation RPCs", async () => {
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_case_detail_v1") return fixtureDetail
      if (name === "admin_case_command_v1") return { status: "success", id: "note-1" }
      throw new Error(`unexpected rpc ${name}`)
    })
    const response = await remainingJourneyCommand(req({
      caseId, version: 4, step: "manager_access_prerequisite", note: "Rehearsed manager access only.", confirmed: true,
    }))
    expect(response.status).toBe(200)
    const payload = await response.json() as { message: string; events: Array<{ step: string; simulated: true }>; blocks: string[] }
    expect(payload.message).toMatch(/No live Google submission/)
    expect(payload.events[0]).toMatchObject({ step: "manager_access_prerequisite", simulated: true })
    expect(payload.blocks).toEqual(expect.arrayContaining([
      "No live Google submission.",
      "No live payment collection.",
      "Simulated manager access is not genuine Google verification and does not write a VERIFIED location_manager_access row.",
    ]))
    const noteCall = mocks.rpc.mock.calls.find(call => call[0] === "admin_case_command_v1")
    expect(noteCall?.[1]).toMatchObject({
      p_operation: "note",
      p_data: { visibility: "INTERNAL", note: expect.stringContaining("SIMULATED / DEV QA ONLY remaining-journey") },
    })
    expect(JSON.stringify(noteCall?.[1])).not.toMatch(/writes a VERIFIED/)
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual([
      "admin_case_detail_v1",
      "admin_case_command_v1",
      "admin_case_detail_v1",
    ])
  })

  it("records an unsuccessful outcome only after pending, still without live Google or payment RPCs", async () => {
    const pendingNotes = [
      "manager_access_prerequisite",
      "case_preparation",
      "internal_review_and_approval",
      "simulated_submission",
      "pending_outcome",
    ].map(step => ({
      note: `SIMULATED / DEV QA ONLY remaining-journey | step=${step} | Isolated rehearsal. This does not submit to Google, activate a service, or create a collectible payment.`,
      createdAt: "2026-06-01T12:00:00.000Z",
    }))
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_case_detail_v1") return { ...fixtureDetail, events: pendingNotes }
      if (name === "admin_case_command_v1") return { status: "success", id: "note-2" }
      throw new Error(`unexpected rpc ${name}`)
    })
    const response = await remainingJourneyCommand(req({
      caseId, version: 4, step: "unsuccessful_outcome", note: "Simulated Google refusal recorded.", confirmed: true,
    }))
    expect(response.status).toBe(200)
    const payload = await response.json() as { events: Array<{ step: string; simulated: true }> }
    expect(payload.events.map(event => event.step)).toEqual([
      "manager_access_prerequisite",
      "case_preparation",
      "internal_review_and_approval",
      "simulated_submission",
      "pending_outcome",
      "unsuccessful_outcome",
    ])
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual([
      "admin_case_detail_v1",
      "admin_case_command_v1",
      "admin_case_detail_v1",
    ])
    expect(mocks.rpc.mock.calls.find(call => call[0] === "admin_case_command_v1")?.[1]).toMatchObject({
      p_operation: "note",
    })
  })

  it("persists history from case audit notes across a later read, not from process memory", async () => {
    const stored: Array<{ note: string; createdAt: string }> = []
    mocks.rpc.mockImplementation(async (name: string, args?: { p_data?: { note?: string } }) => {
      if (name === "admin_case_detail_v1") return { ...fixtureDetail, events: [...stored] }
      if (name === "admin_case_command_v1") {
        stored.push({
          note: args?.p_data?.note ?? "",
          createdAt: "2026-06-01T12:00:00.000Z",
        })
        return { status: "success", id: "note-3" }
      }
      throw new Error(`unexpected rpc ${name}`)
    })
    const response = await remainingJourneyCommand(req({
      caseId, version: 4, step: "manager_access_prerequisite", note: "Rehearsed manager access only.", confirmed: true,
    }))
    expect(response.status).toBe(200)
    const first = await response.json() as { events: Array<{ step: string; note: string }> }
    expect(first.events).toHaveLength(1)
    expect(remainingJourneyHistory(caseId, [])).toEqual([])
    expect(remainingJourneyHistory(caseId, stored)).toEqual(first.events)
  })
})
