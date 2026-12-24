/**
 * Service labels that the setup queue and the managed-service read can support.
 *
 * The setup queue still drops operationally active and suspended subscriptions.
 * Those rows appear on Services as managed services.
 */

export type SetupServiceLabel =
  | "In setup"
  | "Configured"
  | "Testing"
  | "Ready for activation"
  | "Active for DEV testing"
  | "Suspended"

export function setupServiceLabel(input: {
  operationalStatus: "not_started" | "setup_started" | "awaiting_verification" | "active" | "suspended"
  checklist: Array<{ key: string; state: "complete" | "planned" }>
}): SetupServiceLabel {
  if (input.operationalStatus === "active") return "Active for DEV testing"
  if (input.operationalStatus === "suspended") return "Suspended"
  if (input.operationalStatus === "awaiting_verification") return "Ready for activation"
  if (input.operationalStatus === "not_started") return "In setup"
  const agent = input.checklist.find(step => step.key === "agent")
  const test = input.checklist.find(step => step.key === "test")
  if (agent?.state === "complete" && test?.state !== "complete") return "Testing"
  if (agent?.state === "complete") return "Configured"
  return "In setup"
}

export function allocatedNumberLabel(agentBound: boolean): string {
  return agentBound
    ? "Number recorded · agent reference recorded"
    : "Number recorded · no agent reference"
}
