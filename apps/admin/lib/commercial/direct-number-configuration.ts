import "server-only"

import { telloyaVoiceApiKey } from "./agent-test-call-provider"

const phone = /^\+[1-9][0-9]{7,14}$/
const agent = /^[A-Za-z0-9_-]{8,128}$/
const webhook = /^https:\/\/[^ "<>]+\/api\/webhooks\/retell$/
const lookupTimeoutMs = 4_000

export type DirectNumberProviderRead = {
  phone_number: string
  phone_number_type: "custom"
  inbound_agent_id: null
  inbound_agents: null
  outbound_agent_id: null
  outbound_agents: null
  inbound_webhook_url: string
  inbound_fallback_enabled: false
  fallback_number: null
  agent_id: string
  version: number
}

export type DirectNumberConfiguration =
  | { availability: "safe"; providerRead: DirectNumberProviderRead }
  | { availability: "unsafe"; reason: "default_inbound_agent" | "outbound_agent" | "webhook" | "telephony" | "agent" | "rejected" | "uncertain" }

function record(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function absent(value: unknown): boolean {
  return value == null || value === ""
}

function agentList(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0
}

export async function readDevImportedNumber(input: {
  e164: string
  agentRef: string
  agentVersion: number
  fetchImpl?: typeof fetch
}): Promise<DirectNumberConfiguration> {
  if (!phone.test(input.e164) || !agent.test(input.agentRef)) return { availability: "unsafe", reason: "rejected" }
  if (!Number.isSafeInteger(input.agentVersion) || input.agentVersion < 0) return { availability: "unsafe", reason: "agent" }
  const apiKey = telloyaVoiceApiKey("dev")
  if (!apiKey) return { availability: "unsafe", reason: "rejected" }
  const fetchImpl = input.fetchImpl ?? fetch
  try {
    const numberResponse = await fetchImpl(`https://api.retellai.com/get-phone-number/${encodeURIComponent(input.e164)}`, {
      method: "GET",
      headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(lookupTimeoutMs),
    })
    if (numberResponse.status === 408 || numberResponse.status === 429 || numberResponse.status >= 500) {
      return { availability: "unsafe", reason: "uncertain" }
    }
    if (numberResponse.status !== 200) return { availability: "unsafe", reason: "rejected" }
    const numberBody = record(await numberResponse.json())
    if (!numberBody || numberBody.phone_number !== input.e164) return { availability: "unsafe", reason: "rejected" }
    if (numberBody.phone_number_type !== "custom") return { availability: "unsafe", reason: "telephony" }
    if (!absent(numberBody.inbound_agent_id) || agentList(numberBody.inbound_agents)) {
      return { availability: "unsafe", reason: "default_inbound_agent" }
    }
    if (!absent(numberBody.outbound_agent_id) || agentList(numberBody.outbound_agents)) {
      return { availability: "unsafe", reason: "outbound_agent" }
    }
    if (numberBody.inbound_fallback_enabled === true || !absent(numberBody.fallback_number)) {
      return { availability: "unsafe", reason: "default_inbound_agent" }
    }
    if (typeof numberBody.inbound_webhook_url !== "string" || !webhook.test(numberBody.inbound_webhook_url)) {
      return { availability: "unsafe", reason: "webhook" }
    }
    const agentResponse = await fetchImpl(
      `https://api.retellai.com/get-agent/${encodeURIComponent(input.agentRef)}?version=${input.agentVersion}`,
      {
        method: "GET",
        headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(lookupTimeoutMs),
      },
    )
    if (agentResponse.status === 408 || agentResponse.status === 429 || agentResponse.status >= 500) {
      return { availability: "unsafe", reason: "uncertain" }
    }
    if (agentResponse.status !== 200) return { availability: "unsafe", reason: "agent" }
    const agentBody = record(await agentResponse.json())
    if (!agentBody || agentBody.agent_id !== input.agentRef || agentBody.version !== input.agentVersion) {
      return { availability: "unsafe", reason: "agent" }
    }
    return {
      availability: "safe",
      providerRead: {
        phone_number: input.e164,
        phone_number_type: "custom",
        inbound_agent_id: null,
        inbound_agents: null,
        outbound_agent_id: null,
        outbound_agents: null,
        inbound_webhook_url: numberBody.inbound_webhook_url,
        inbound_fallback_enabled: false,
        fallback_number: null,
        agent_id: input.agentRef,
        version: input.agentVersion,
      },
    }
  } catch {
    return { availability: "unsafe", reason: "uncertain" }
  }
}
