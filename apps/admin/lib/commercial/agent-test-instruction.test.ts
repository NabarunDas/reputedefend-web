import { describe, expect, it } from "vitest"
import { agentTestInstructionFromPlace, parseAgentTestInstruction } from "./agent-test-instruction"

describe("agent test instruction payload", () => {
  it("keeps a shared forwarding instruction for standard customer forwarding", () => {
    expect(parseAgentTestInstruction({
      instructionId: "a033a000-0000-4000-8000-000000000081",
      instructionVersion: 1,
    })).toEqual({
      instructionId: "a033a000-0000-4000-8000-000000000081",
      instructionVersion: 1,
    })
    expect(agentTestInstructionFromPlace({
      instructionId: "a033a000-0000-4000-8000-000000000081",
      instructionVersion: 1,
    }, "existing_forwarding")).toEqual({
      instructionId: "a033a000-0000-4000-8000-000000000081",
      instructionVersion: 1,
    })
    expect(agentTestInstructionFromPlace({
      instructionId: null,
      instructionVersion: 0,
    }, "existing_forwarding")).toBeNull()
  })

  it("allows a managed-number test without a customer forwarding instruction", () => {
    expect(parseAgentTestInstruction({
      instructionId: null,
      instructionVersion: 0,
    })).toEqual({ instructionId: null, instructionVersion: 0 })
    expect(agentTestInstructionFromPlace({
      instructionId: null,
      instructionVersion: 0,
    }, "managed_business_number")).toEqual({
      instructionId: null,
      instructionVersion: 0,
    })
    expect(parseAgentTestInstruction({
      instructionId: null,
      instructionVersion: 1,
    })).toBeNull()
  })
})
