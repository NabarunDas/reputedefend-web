/**
 * Service labels that the setup queue and the operations read can support.
 *
 * Live, Suspended and Ended are provision states. Neither read carries them:
 * the setup queue drops a subscription once it is active, and an allocated
 * number is not a live receptionist.
 */

export type SetupServiceLabel = "Awaiting setup" | "Configured" | "Testing" | "Ready for activation"

export function setupServiceLabel(input: {
  operationalStatus: "not_started" | "setup_started" | "awaiting_verification"
  checklist: Array<{ key: string; state: "complete" | "planned" }>
}): SetupServiceLabel {
  if (input.operationalStatus === "awaiting_verification") return "Ready for activation"
  if (input.operationalStatus === "not_started") return "Awaiting setup"
  const agent = input.checklist.find(step => step.key === "agent")
  const test = input.checklist.find(step => step.key === "test")
  if (agent?.state === "complete" && test?.state !== "complete") return "Testing"
  if (agent?.state === "complete") return "Configured"
  return "Awaiting setup"
}

export function allocatedNumberLabel(agentBound: boolean): string {
  return agentBound
    ? "Number recorded · agent reference recorded"
    : "Number recorded · no agent reference"
}
