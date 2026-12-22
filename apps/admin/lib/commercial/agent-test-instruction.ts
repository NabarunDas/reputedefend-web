import { isUuid } from "../records/model"

export type AgentTestInstruction = {
  instructionId: string | null
  instructionVersion: number
}

export function parseAgentTestInstruction(body: Record<string, unknown>): AgentTestInstruction | null {
  const id = body.instructionId
  const version = body.instructionVersion
  if (typeof version !== "number" || !Number.isInteger(version) || version < 0) return null
  if (id == null) {
    return version === 0 ? { instructionId: null, instructionVersion: 0 } : null
  }
  if (typeof id !== "string" || !isUuid(id) || version < 1) return null
  return { instructionId: id, instructionVersion: version }
}

export function agentTestInstructionFromPlace(
  place: { instructionId: string | null; instructionVersion: number },
  connectionMethod?: "existing_forwarding" | "managed_business_number" | "unknown",
): AgentTestInstruction | null {
  if (place.instructionId) {
    if (place.instructionVersion < 1) return null
    return { instructionId: place.instructionId, instructionVersion: place.instructionVersion }
  }
  if (connectionMethod === "managed_business_number") {
    return { instructionId: null, instructionVersion: 0 }
  }
  return null
}
