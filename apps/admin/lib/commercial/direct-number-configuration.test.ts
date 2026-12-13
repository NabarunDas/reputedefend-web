import { afterEach, describe, expect, it, vi } from "vitest"

import { readDevImportedNumber } from "./direct-number-configuration"

const e164 = "+447380328705"
const agentRef = "agent_suzzane_1"

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("readDevImportedNumber", () => {
  it("reads the imported number and the named agent version, and refuses a default inbound agent", async () => {
    vi.stubEnv("TELLOYA_RETELL_DEV_API_KEY", "synthetic_retell_dev_key")
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      if (String(input).includes("get-phone-number")) {
        return jsonResponse({
          phone_number: e164,
          phone_number_type: "custom",
          inbound_agent_id: null,
          outbound_agent_id: null,
          inbound_webhook_url: "https://dev-hooks.profilerelaunch.com/api/webhooks/retell",
        })
      }
      return jsonResponse({ agent_id: agentRef, version: 0 })
    })
    const safe = await readDevImportedNumber({ e164, agentRef, agentVersion: 0, fetchImpl: fetchImpl as typeof fetch })
    expect(safe).toMatchObject({
      availability: "safe",
      providerRead: { phone_number: e164, inbound_agent_id: null, agent_id: agentRef, version: 0 },
    })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(String(fetchImpl.mock.calls[0][0])).toContain("get-phone-number")
    expect(fetchImpl.mock.calls[0][1]?.method).toBe("GET")

    const blocked = await readDevImportedNumber({
      e164,
      agentRef,
      agentVersion: 0,
      fetchImpl: vi.fn(async () => jsonResponse({
        phone_number: e164,
        phone_number_type: "custom",
        inbound_agent_id: "agent_still_assigned",
        outbound_agent_id: null,
        inbound_webhook_url: "https://dev-hooks.profilerelaunch.com/api/webhooks/retell",
      })) as typeof fetch,
    })
    expect(blocked).toEqual({ availability: "unsafe", reason: "default_inbound_agent" })

    const wrongHost = await readDevImportedNumber({
      e164,
      agentRef,
      agentVersion: 0,
      fetchImpl: vi.fn(async () => jsonResponse({
        phone_number: e164,
        phone_number_type: "custom",
        inbound_agent_id: null,
        outbound_agent_id: null,
        inbound_webhook_url: "https://evil.example/api/webhooks/retell",
      })) as typeof fetch,
    })
    expect(wrongHost).toEqual({ availability: "unsafe", reason: "webhook" })
  })
})
