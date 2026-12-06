/**
 * Presentation order for one Telloya setup, reconciled to the commands that
 * already exist.
 *
 * The operator-facing milestones follow the backend prerequisites:
 * payment, preferences (questionnaire, consultation and confirmation),
 * receptionist configuration, number registration, forwarding instructions,
 * controlled test, then activation readiness.
 *
 * The pre-sale demonstration is not this journey. It is recorded on the
 * enquiry. The setup consultation is a post-payment preference step.
 * Approve activation is not an enabled command on this workspace.
 *
 * A known next-action phrase selects the stage. Anything else falls back to
 * the first incomplete checklist step, and does not open a command.
 */

import type { SetupQueueItem } from "./setup-queue"

export const setupStageOrder = [
  "payment",
  "preferences",
  "configuration",
  "number",
  "forwarding",
  "testing",
  "activation",
] as const

export type SetupStageId = (typeof setupStageOrder)[number]

export type SetupStageState = "complete" | "current" | "pending" | "unavailable" | "unknown"

export type SetupStageView = {
  id: SetupStageId
  label: string
  state: SetupStageState
  note: string
}

const labels: Record<SetupStageId, string> = {
  payment: "Payment verification",
  preferences: "Customer business preferences",
  configuration: "Manual receptionist configuration",
  number: "Telephone number registration",
  forwarding: "Forwarding instructions",
  testing: "Controlled internal testing",
  activation: "Activation readiness",
}

const checklistKey: Partial<Record<SetupStageId, SetupQueueItem["checklist"][number]["key"]>> = {
  payment: "payment",
  preferences: "preferences",
  configuration: "agent",
  number: "number",
  testing: "test",
  activation: "activation",
}

export type SetupCommandId =
  | "begin"
  | "preferences"
  | "review"
  | "questionnaire"
  | "consultation"
  | "configuration"
  | "number"
  | "forwarding"
  | "test"
  | "verify"

const stageByPhrase: Record<string, SetupStageId> = {
  "begin setup": "payment",
  "confirm business preferences": "preferences",
  "review requested preference changes": "preferences",
  "review questionnaire progress": "preferences",
  "arrange setup consultation": "preferences",
  "complete setup consultation": "preferences",
  "confirm ai configuration": "configuration",
  "record provider and number allocation": "number",
  "record forwarding instructions": "forwarding",
  "start controlled receptionist test": "testing",
  "verify ai receptionist test call": "testing",
}

const commandByPhrase: Record<string, SetupCommandId> = {
  "begin setup": "begin",
  "confirm business preferences": "preferences",
  "review requested preference changes": "review",
  "review questionnaire progress": "questionnaire",
  "arrange setup consultation": "consultation",
  "complete setup consultation": "consultation",
  "confirm ai configuration": "configuration",
  "record provider and number allocation": "number",
  "record forwarding instructions": "forwarding",
  "start controlled receptionist test": "test",
  "verify ai receptionist test call": "verify",
}

function phrase(nextAction: string): string {
  return nextAction.trim().toLowerCase()
}

export function currentSetupStage(nextAction: string): SetupStageId | null {
  return stageByPhrase[phrase(nextAction)] ?? null
}

export function primarySetupCommand(nextAction: string): SetupCommandId | null {
  return commandByPhrase[phrase(nextAction)] ?? null
}

/** First incomplete checklist step. Used only when the next-action phrase is not a known command. */
export function stageFromChecklist(item: Pick<SetupQueueItem, "checklist" | "forwardingProgress">): SetupStageId | null {
  for (const id of setupStageOrder) {
    if (id === "forwarding") {
      if (checklistState(item, "number") !== "complete") continue
      if (forwardingState(item) === "complete") continue
      return "forwarding"
    }
    if (checklistState(item, id) === "planned") return id
  }
  return null
}

export function isSetupStage(value: string | null | undefined): value is SetupStageId {
  return !!value && (setupStageOrder as readonly string[]).includes(value)
}

export function setupJourney(item: Pick<SetupQueueItem, "nextAction" | "checklist" | "forwardingProgress" | "financialStatus">): {
  current: SetupStageId | null
  stages: SetupStageView[]
} {
  const fromPhrase = currentSetupStage(item.nextAction)
  const current = fromPhrase ?? stageFromChecklist(item)
  const currentIndex = current ? setupStageOrder.indexOf(current) : -1
  const stages = setupStageOrder.map((id, index): SetupStageView => {
    const checklist = checklistState(item, id)
    const forwarding = id === "forwarding" ? forwardingState(item) : null
    let state: SetupStageState = checklist === "complete" || forwarding === "complete"
      ? "complete"
      : forwarding === "unavailable"
        ? "unavailable"
        : "pending"
    let note = noteFor(id, item, state)

    if (current === null) {
      state = checklist === "complete" || forwarding === "complete" ? "complete" : checklist === null && forwarding === null && id === "forwarding" ? "unavailable" : "unknown"
      note = id === current ? note : `${item.nextAction} is not one of the recorded setup stages.`
      if (checklist === "complete" || forwarding === "complete") note = noteFor(id, item, "complete")
      return { id, label: labels[id], state, note }
    }

    if (id === current) {
      state = "current"
      note = fromPhrase
        ? item.nextAction
        : "First incomplete checklist step. The recorded next action is not a known command, so no form is opened from it."
    } else if (index < currentIndex) {
      if (checklist === "complete" || forwarding === "complete") {
        state = "complete"
        note = noteFor(id, item, "complete")
      } else if (id === "forwarding" && forwarding === "unavailable") {
        state = "unavailable"
        note = "Forwarding has not been recorded."
      } else if (checklist === "planned" || forwarding === "pending") {
        state = "pending"
        note = "This stage is still outstanding, ahead of the recorded next action."
      } else {
        state = "unknown"
        note = "This stage has no checklist entry."
      }
    } else if (id === "activation") {
      state = checklist === "complete" ? "complete" : "pending"
      note = "Approve activation is not offered here. Recording forwarding or a test does not activate the receptionist."
    } else if (id === "forwarding" && forwarding === "unavailable") {
      state = "pending"
      note = "Forwarding instructions are recorded after a number is allocated. Nothing is recorded yet."
    } else {
      state = checklist === "complete" || forwarding === "complete" ? "complete" : "pending"
      note = noteFor(id, item, state)
    }

    return { id, label: labels[id], state, note }
  })

  if (item.financialStatus === "verified" && current !== "payment") {
    const payment = stages[0]
    if (payment && payment.state !== "current") {
      payment.state = "complete"
      payment.note = "Initial settlement is verified."
    }
  }

  return { current, stages }
}

function checklistState(item: Pick<SetupQueueItem, "checklist">, id: SetupStageId): "complete" | "planned" | null {
  const key = checklistKey[id]
  if (!key) return null
  const step = item.checklist.find(entry => entry.key === key)
  if (!step) return null
  return step.state === "complete" ? "complete" : "planned"
}

function forwardingState(item: Pick<SetupQueueItem, "forwardingProgress">): "complete" | "pending" | "unavailable" {
  const progress = item.forwardingProgress
  if (!progress) return "unavailable"
  if (progress.locationCount > 0 && progress.sharedCount === progress.locationCount) return "complete"
  return "pending"
}

function noteFor(id: SetupStageId, item: Pick<SetupQueueItem, "forwardingProgress">, state: SetupStageState): string {
  if (id === "payment" && state === "complete") return "Initial settlement is verified."
  if (id === "preferences" && state === "complete") return "Business preferences are confirmed."
  if (id === "configuration" && state === "complete") return "Receptionist configuration is recorded."
  if (id === "number" && state === "complete") return "A telephone number is recorded. It is not yet the live answering number."
  if (id === "forwarding") {
    if (state === "complete") return "Forwarding instructions are shared. Sharing them does not turn forwarding on."
    if (!item.forwardingProgress) return "Forwarding has not been recorded."
    return `${item.forwardingProgress.sharedCount} of ${item.forwardingProgress.locationCount} locations have shared instructions.`
  }
  if (id === "testing" && state === "complete") return "The controlled internal test is recorded. That is not the customer’s demonstration or acceptance of the configured service."
  if (id === "activation") return "Approve activation is not offered here."
  if (state === "pending") return "Not started."
  return "Recorded on the setup queue."
}
