/**
 * Presentation order for one Telloya setup, reconciled to the commands that
 * already exist.
 *
 * The operator-facing milestones follow the backend prerequisites:
 * payment, preferences (questionnaire, consultation and confirmation),
 * receptionist configuration, number registration, forwarding instructions,
 * controlled test, customer demonstration, telephone connection verification,
 * then activation readiness.
 *
 * The pre-sale demonstration is not this journey. It is recorded on the
 * enquiry. The setup consultation is a post-payment preference step.
 * Approve activation is not an enabled command on this workspace.
 *
 * The opened command comes from the recorded setup step. A next-action
 * phrase is only a fallback while preferences are still open, and it cannot
 * skip those preferences. An unknown action opens no command.
 */

import { commercialProviderLane, type CommercialProviderLane } from "./provider-lane"
import type { SetupQueueItem } from "./setup-queue"

export const setupStageOrder = [
  "payment",
  "preferences",
  "configuration",
  "number",
  "forwarding",
  "testing",
  "demonstration",
  "connection",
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
  demonstration: "Customer demonstration and approval",
  connection: "Telephone connection verification",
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
  | "routing"
  | "test"
  | "verify"
  | "demonstrate"
  | "revise"
  | "connection"
  | "activation"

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
  "arrange customer demonstration": "demonstration",
  "complete customer demonstration": "demonstration",
  "request customer receptionist approval": "demonstration",
  "waiting for customer receptionist approval": "demonstration",
  "review customer change request": "demonstration",
  "telephone connection verification": "connection",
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
  "arrange customer demonstration": "demonstrate",
  "complete customer demonstration": "demonstrate",
  "request customer receptionist approval": "demonstrate",
  "waiting for customer receptionist approval": "demonstrate",
  "review customer change request": "revise",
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

/**
 * Stable operator actions. The English next-action phrase is display text.
 * The command comes from the queue's operational status, setup filter,
 * checklist and location progress.
 */
export const setupActionIds = [
  "begin_setup",
  "review_questionnaire",
  "review_assistance",
  "arrange_consultation",
  "complete_consultation",
  "prepare_preferences",
  "await_customer_confirmation",
  "review_preference_changes",
  "confirm_location_preferences",
  "record_receptionist",
  "register_number",
  "record_forwarding",
  "prepare_managed_routing",
  "verify_managed_routing",
  "start_controlled_test",
  "verify_controlled_test",
  "record_demonstration",
  "await_receptionist_approval",
  "review_receptionist_changes",
  "telephone_connection",
  "demonstration_unavailable",
  "activation_readiness",
  "unsupported",
] as const

export type SetupActionId = (typeof setupActionIds)[number]

export type SetupAction = {
  id: SetupActionId
  stage: SetupStageId | null
  command: SetupCommandId | "assistance" | null
  title: string
  explanation: string
  recoveryHref: string
}

const CUSTOMER_ACTION_IDS = new Set<SetupActionId>([
  "await_customer_confirmation",
  "await_receptionist_approval",
])

export function setupActionActorLabel(action: SetupAction, onboardingFinished: boolean): string {
  if (onboardingFinished) return "Telloya team — service management"
  if (CUSTOMER_ACTION_IDS.has(action.id)) return "Customer"
  if (action.id === "telephone_connection" && action.title === "Telephone connection verification") {
    return "Customer configures forwarding; Telloya verifies"
  }
  return "Telloya team"
}

type SetupActionInput = Pick<SetupQueueItem,
  | "operationalStatus"
  | "nextAction"
  | "checklist"
  | "setupFilter"
  | "questionnaireStatus"
  | "assistanceStatus"
  | "consultationStatus"
  | "preferenceReviewStatus"
  | "preferenceProgress"
  | "configurationProgress"
  | "allocationProgress"
  | "forwardingProgress"
  | "testProgress"
  | "demonstrationProgress"
  | "connectionProgress"
  | "customerDisplay"
  | "activationReadiness"
> & {
  connectionMethod?: "existing_forwarding" | "managed_business_number" | "unknown"
  managedNumberProgress?: SetupQueueItem["managedNumberProgress"]
}

const recoveryHref = "/telloya/setup"

function described(id: SetupActionId, stage: SetupStageId | null, command: SetupAction["command"], title: string, explanation: string): SetupAction {
  return { id, stage, command, title, explanation, recoveryHref }
}

function preferencesRecorded(item: SetupActionInput): boolean {
  const step = item.checklist.find(entry => entry.key === "preferences")
  if (step?.state === "complete") return true
  const progress = item.preferenceProgress
  return !!progress && progress.locationCount > 0 && progress.confirmedCount === progress.locationCount
}

function checklistComplete(item: SetupActionInput, key: SetupQueueItem["checklist"][number]["key"]): boolean {
  return item.checklist.find(entry => entry.key === key)?.state === "complete"
}

function allocationRecorded(item: SetupActionInput): boolean {
  const progress = item.allocationProgress
  if (progress) return progress.locationCount > 0 && progress.recordedCount === progress.locationCount
  return checklistComplete(item, "number")
}

function forwardingRecorded(item: SetupActionInput): boolean {
  const progress = item.forwardingProgress
  if (!progress || progress.locationCount <= 0) return false
  return progress.sharedCount === progress.locationCount
}

function managedRoutingPrepared(item: { managedNumberProgress?: SetupActionInput["managedNumberProgress"] }): boolean {
  const progress = item.managedNumberProgress
  return !!progress && progress.destinationRecorded && progress.assignedRecorded
}

export function isManagedBusinessNumber(item: { connectionMethod?: SetupActionInput["connectionMethod"] }): boolean {
  return item.connectionMethod === "managed_business_number"
}

function preferenceAction(item: SetupActionInput): SetupAction | null {
  const filter = item.setupFilter
  if (filter === "awaiting_questionnaire" || filter === "questionnaire_in_progress") {
    return described("review_questionnaire", "preferences", "questionnaire", "Review questionnaire", "The questionnaire is the current preference step.")
  }
  if (filter === "assistance_requested") {
    return described("review_assistance", "preferences", "assistance", "Review assistance request", "An assistance request is open. It does not confirm preferences.")
  }
  if (filter === "submitted_for_review" || filter === "consultation_to_arrange") {
    return described("arrange_consultation", "preferences", "consultation", "Arrange setup consultation", "The setup consultation is arranged offline. This records that arrangement.")
  }
  if (filter === "consultation_arranged") {
    return described("complete_consultation", "preferences", "consultation", "Complete setup consultation", "The consultation was arranged. Completing it does not confirm location preferences.")
  }
  if (filter === "preferences_preparing" || filter === "consultation_completed") {
    return described("prepare_preferences", "preferences", "review", "Prepare customer preferences", "Prepare the preference review. The customer has not confirmed it.")
  }
  if (filter === "preferences_ready_for_review") {
    return described("await_customer_confirmation", "preferences", null, "Waiting for the customer", "The preference review is with the customer. No confirmation command is opened while they still have it.")
  }
  if (filter === "preferences_change_requested") {
    return described("review_preference_changes", "preferences", "review", "Review requested preference changes", "The customer asked for changes. Confirming locations stays closed until the review is updated.")
  }
  if (filter === "preferences_confirmed" || filter === "preparing_receptionist") {
    return described("confirm_location_preferences", "preferences", "preferences", "Confirm location preferences", "Customer review is recorded. Each location still needs its own preference record before receptionist configuration opens.")
  }
  if (item.preferenceReviewStatus === "change_requested") {
    return described("review_preference_changes", "preferences", "review", "Review requested preference changes", "The customer asked for changes.")
  }
  if (item.preferenceReviewStatus === "ready_for_review") {
    return described("await_customer_confirmation", "preferences", null, "Waiting for the customer", "The preference review is with the customer.")
  }
  if (item.preferenceReviewStatus === "draft" || item.consultationStatus === "completed") {
    return described("prepare_preferences", "preferences", "review", "Prepare customer preferences", "The consultation is recorded. The preference review is the next command.")
  }
  if (item.consultationStatus === "arranged") {
    return described("complete_consultation", "preferences", "consultation", "Complete setup consultation", "The consultation was arranged.")
  }
  if (item.consultationStatus === "to_arrange" || item.consultationStatus === "requested" || item.consultationStatus === "reschedule_required") {
    return described("arrange_consultation", "preferences", "consultation", "Arrange setup consultation", "The setup consultation still needs to be arranged.")
  }
  if (item.assistanceStatus === "open") {
    return described("review_assistance", "preferences", "assistance", "Review assistance request", "An assistance request is open.")
  }
  if (item.questionnaireStatus === "draft" || item.questionnaireStatus === "submitted") {
    return described("review_questionnaire", "preferences", "questionnaire", "Review questionnaire", "Questionnaire progress is recorded. It is not a confirmed preference.")
  }
  return null
}

function resolvedLane(lane?: CommercialProviderLane | null): CommercialProviderLane | null {
  return lane === undefined ? commercialProviderLane() : lane
}

/**
 * Historical activation from recorded evidence, not from a suspended row or
 * generic display text. LIVE operational status, a completed activation
 * checklist, a met DEV grant or operational admission, or the post-activation
 * “Manage suspended service” overlay count. Suspension during incomplete
 * onboarding does not. “Service suspended” display text is not evidence.
 */
export function historicallyActivated(item: {
  operationalStatus?: SetupQueueItem["operationalStatus"]
  checklist?: SetupQueueItem["checklist"]
  nextAction?: string
  activationReadiness?: SetupQueueItem["activationReadiness"]
}): boolean {
  if (item.operationalStatus === "active") return true
  if (item.operationalStatus !== "suspended") return false
  if (item.checklist?.some(step => step.key === "activation" && step.state === "complete")) return true
  const grant = item.activationReadiness?.requirements.find(
    requirement => requirement.id === "dev_grant" || requirement.id === "operational_admission",
  )
  if (grant?.status === "met") return true
  return phrase(item.nextAction ?? "") === "manage suspended service"
}

function connectionVerified(item: SetupActionInput): boolean {
  const progress = item.connectionProgress
  return !!progress && progress.locationCount > 0 && progress.verifiedCount === progress.locationCount
}

function laterAction(item: SetupActionInput): SetupAction {
  if (!checklistComplete(item, "agent")) {
    return described("record_receptionist", "configuration", "configuration", "Record the receptionist configuration", "Record the manually configured Retell agent. Recording it does not provision or activate the service.")
  }
  if (isManagedBusinessNumber(item)) {
    if (!managedRoutingPrepared(item)) {
      return described(
        "prepare_managed_routing",
        "forwarding",
        "routing",
        "Prepare managed number routing",
        "Record the destination mobile and the dedicated Managed Business Number customers will call. This is not customer call forwarding, does not require a separate Retell conversation-test number, does not mark the location ready, and does not activate the receptionist.",
      )
    }
    if (item.managedNumberProgress?.testResult !== "passed") {
      return described(
        "verify_managed_routing",
        "testing",
        "routing",
        "Verify managed routing",
        "Verify VoIPline/Asterisk admission against the dedicated Managed Business Number, then open a 30-minute routing test from an authorised caller. Do not allocate a separate Retell conversation-test number. Live answering stays off.",
      )
    }
  } else if (!allocationRecorded(item)) {
    return described("register_number", "number", "number", "Register the telephone number", "Register the number that already exists. Allocation is not proof of a live service.")
  } else if (!forwardingRecorded(item)) {
    const progress = item.forwardingProgress
    const explanation = progress
      ? `${progress.sharedCount} of ${progress.locationCount} locations have shared forwarding instructions. The rest stay outstanding. Sharing them does not turn forwarding on.`
      : "Forwarding progress is missing, so this step stays outstanding. A completed number allocation is not forwarding instructions."
    return described("record_forwarding", "forwarding", "forwarding", "Record forwarding instructions", explanation)
  }
  if (!isManagedBusinessNumber(item) && !checklistComplete(item, "test")) {
    const progress = item.testProgress
    const awaiting = !!progress && ((progress.awaitingCount ?? 0) > 0 || progress.locations.some(location => location.status === "awaiting_qa"))
    if (progress && awaiting && progress.pendingCount === 0 && progress.reviewCount === 0) {
      const allowance = progress.locations.some(location => location.allowanceExhausted)
      const explanation = allowance
        ? "A completed conversation is waiting for its first assessment. Review and verify that conversation. The attempt allowance for this location is used, so another call is not opened."
        : "A completed conversation is waiting for its first assessment. Review and verify that conversation. Another call is not opened while it waits."
      return described("verify_controlled_test", "testing", "verify", "Review and verify conversation", explanation)
    }
    if (progress && (progress.pendingCount > 0 || progress.reviewCount > 0)) {
      return described("verify_controlled_test", "testing", "verify", "Verify the controlled test", "A controlled test is waiting for verification. A passed test is not customer acceptance or activation.")
    }
    const allowance = !!progress && progress.locations.some(location => location.allowanceExhausted)
    const failed = !!progress && (progress.failedCount > 0 || progress.locations.some(location => location.status === "failed"))
    const revision = !!progress && progress.locations.some(location => location.revisionRequired)
    const unconnected = !!progress && progress.locations.some(location => location.verificationStatus === "unconnected")
    if (failed && allowance) {
      return described("start_controlled_test", "testing", "test", "Start the controlled test", "The last conversation test did not pass. The earlier assessment stays on record. The attempt allowance for this location is used, so another call is not opened.")
    }
    if (failed) {
      return described("start_controlled_test", "testing", "test", "Start the controlled test", "The last conversation test did not pass. The earlier assessment stays on record. Start a new controlled test.")
    }
    if (allowance && revision) {
      return described("start_controlled_test", "testing", "test", "Start the controlled test", "This published configuration needs its own controlled test. An earlier assessment stays with the configuration it covered. The attempt allowance for this location is used, so another call is not opened.")
    }
    if (revision) {
      return described("start_controlled_test", "testing", "test", "Start the controlled test", "This published configuration needs its own controlled test. An earlier assessment stays with the configuration it covered.")
    }
    if (allowance && unconnected) {
      return described("start_controlled_test", "testing", "test", "Start the controlled test", "The earlier attempts never connected. The attempt allowance for this location is used, so another call is not opened.")
    }
    if (allowance) {
      return described("start_controlled_test", "testing", "test", "Start the controlled test", "The attempt allowance for this location is used. Another call is not opened.")
    }
    if (unconnected) {
      return described("start_controlled_test", "testing", "test", "Start the controlled test", "The earlier attempts never connected. They are not a conversation to verify. Start a controlled test when the microphone is available.")
    }
    return described("start_controlled_test", "testing", "test", "Start the controlled test", "Start the controlled internal test. It is not the customer's demonstration.")
  }
  const demonstration = item.demonstrationProgress
  if (!demonstration || demonstration.locationCount <= 0) {
    return described("demonstration_unavailable", "demonstration", null, "Customer demonstration", "Customer demonstration progress is not available. This setup is not complete, and no command is opened.")
  }
  if (!demonstration.readyForTelephoneVerification) {
    if (demonstration.changesCount > 0) {
      return described("review_receptionist_changes", "demonstration", "revise", "Review the customer change request", "The customer asked for changes to this published receptionist. The earlier configuration and its assessment stay on record. Revise the published configuration, then run the controlled test for that version.")
    }
    const waiting = demonstration.locations.some(location => location.internalQa === "passed" && location.acceptanceStatus === "awaiting" && location.demonstrationStatus === "approval_requested")
    const completed = demonstration.locations.some(location => location.internalQa === "passed" && location.acceptanceStatus === "awaiting" && location.demonstrationStatus === "completed")
    const arranged = demonstration.locations.some(location => location.internalQa === "passed" && location.acceptanceStatus === "awaiting" && location.demonstrationStatus === "arranged")
    if (waiting && !completed && !arranged && demonstration.locations.every(location => location.acceptanceStatus !== "awaiting" || location.demonstrationStatus === "approval_requested" || location.internalQa !== "passed")) {
      return described("await_receptionist_approval", "demonstration", "demonstrate", "Waiting for customer approval", "The customer can approve this receptionist in Setup Centre. Internal testing is not their acceptance, and the receptionist is not answering live calls.")
    }
    return described("record_demonstration", "demonstration", "demonstrate", "Customer demonstration", "The internal conversation test is recorded. Arrange the demonstration, record that it happened, and ask the customer to approve this published configuration.")
  }
  if (connectionVerified(item)) {
    return described(
      "activation_readiness",
      "activation",
      "activation",
      "Activation readiness",
      "Telephone connection is recorded. Authorised DEV operational testing uses a named grant, a bounded expiry, and the allocated number. It is not verified production forwarding. Do not begin setup again.",
    )
  }
  return described(
    "telephone_connection",
    "connection",
    "connection",
    isManagedBusinessNumber(item) ? "Managed routing verification" : "Telephone connection verification",
    isManagedBusinessNumber(item)
      ? "Customer approval is recorded. Verify that the assigned business number rings the destination mobile and that unaccepted calls reach the AI receptionist. Do not record a call-forwarding test. This step does not turn the receptionist on."
      : "Customer approval is recorded for the current configuration. The customer configures forwarding with their own telephone provider. That confirmation is not the technical check, and this step does not turn the receptionist on.",
  )
}

function unsupported(item: SetupActionInput, explanation: string): SetupAction {
  return described("unsupported", null, null, "No command opened", `${explanation} The recorded next action is “${item.nextAction}”.`)
}

export function resolveSetupAction(item: SetupActionInput, providerLane?: CommercialProviderLane | null): SetupAction {
  const lane = resolvedLane(providerLane)
  if (item.operationalStatus === "active") {
    return described(
      "activation_readiness",
      "activation",
      "activation",
      "Manage live service",
      lane === "dev"
        ? "Onboarding is complete. This is authorised DEV testing, not production live answering. Use activation and number controls to manage this service. Do not begin setup again."
        : "Onboarding is complete. This service is active. Use activation and number controls to manage this service. Do not begin setup again.",
    )
  }
  if (item.operationalStatus === "suspended" && historicallyActivated(item)) {
    return described(
      "activation_readiness",
      "activation",
      "activation",
      "Manage suspended service",
      lane === "dev"
        ? "This service is suspended after activation. Renew a DEV operational grant or use activation controls. Do not begin setup again."
        : "This service is suspended after activation. Use activation controls. Do not begin setup again.",
    )
  }
  if (item.operationalStatus === "not_started") {
    return described("begin_setup", "payment", "begin", "Begin setup", "Payment is verified and setup has not started.")
  }
  if (!preferencesRecorded(item)) {
    return preferenceAction(item)
      ?? ((() => {
        const command = primarySetupCommand(item.nextAction)
        const stage = currentSetupStage(item.nextAction)
        if (command && stage === "preferences") {
          return described(
            command === "questionnaire" ? "review_questionnaire"
              : command === "consultation" ? "arrange_consultation"
                : command === "review" ? "review_preference_changes"
                  : "confirm_location_preferences",
            "preferences",
            command,
            item.nextAction,
            "The recorded preference step is still open, so a later setup command stays closed.",
          )
        }
        if (command && stage && stage !== "preferences") {
          return unsupported(item, "Location preferences are not complete, so that later command is not opened.")
        }
        return unsupported(item, "This next action is not one of the recorded setup commands.")
      })())
  }
  return laterAction(item)
}

/** The same label the customer detail page uses for the current command. */
export function setupActionLabel(item: SetupActionInput, providerLane?: CommercialProviderLane | null): string {
  return resolveSetupAction(item, providerLane).title
}

/** First incomplete checklist step. Used only when the next-action phrase is not a known command. */
export function stageFromChecklist(item: Pick<SetupQueueItem, "checklist" | "forwardingProgress"> & { connectionMethod?: SetupActionInput["connectionMethod"]; managedNumberProgress?: SetupActionInput["managedNumberProgress"] }): SetupStageId | null {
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

export function setupSelectedStepEyebrow(input: {
  onboardingFinished: boolean
  selectedIndex: number
  currentIndex: number
}): "Service management" | "Current step" | "Earlier step" | "Upcoming step" {
  if (input.onboardingFinished) return "Service management"
  if (input.selectedIndex === input.currentIndex) return "Current step"
  if (input.selectedIndex >= 0 && input.currentIndex >= 0 && input.selectedIndex < input.currentIndex) {
    return "Earlier step"
  }
  return "Upcoming step"
}

export function setupJourney(
  item: SetupActionInput & Pick<SetupQueueItem, "financialStatus" | "connectionProgress">,
  providerLane?: CommercialProviderLane | null,
): {
  current: SetupStageId | null
  stages: SetupStageView[]
} {
  const lane = resolvedLane(providerLane)
  const action = resolveSetupAction(item, lane)
  const fromPhrase = action.id === "unsupported" ? null : action.stage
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
      return { id, label: stageLabel(id, item), state, note }
    }

    if (id === current) {
      state = "current"
      note = action.id === "unsupported"
        ? "First incomplete checklist step. The recorded next action is not a known command, so no form is opened from it."
        : action.explanation
    } else if (index < currentIndex) {
      if (id === "demonstration") {
        const progress = item.demonstrationProgress
        if (!progress || progress.locationCount <= 0) {
          state = "unavailable"
          note = "Customer demonstration progress is not available, so this stage is not complete."
        } else if (progress.readyForTelephoneVerification) {
          state = "complete"
          note = noteFor(id, item, "complete")
        } else {
          state = "pending"
          note = "Customer approval is still outstanding for the published configuration."
        }
      } else if (id === "connection") {
        const progress = item.connectionProgress
        const verified = !!progress && progress.locationCount > 0 && progress.verifiedCount === progress.locationCount
        state = verified ? "complete" : "pending"
        note = isManagedBusinessNumber(item)
          ? (verified ? "Managed routing is verified for every location." : "Managed routing is not verified, so this stage stays outstanding.")
          : (verified ? "Telephone forwarding is verified for every location." : "Telephone forwarding is not verified, so this stage stays outstanding.")
      } else if (checklist === "complete" || forwarding === "complete") {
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
    } else if (id === "connection") {
      state = "pending"
      note = "Telephone connection verification follows customer approval. It does not turn the receptionist on."
    } else if (id === "activation") {
      state = "pending"
      note = "Live activation stays closed. Recording forwarding, a test, or customer approval does not activate the receptionist."
    } else if (id === "forwarding" && forwarding === "unavailable") {
      state = "pending"
      note = "Forwarding instructions are recorded after a number is allocated. Nothing is recorded yet."
    } else {
      state = checklist === "complete" || forwarding === "complete" ? "complete" : "pending"
      note = noteFor(id, item, state)
    }

    return { id, label: stageLabel(id, item), state, note }
  })

  if (item.financialStatus === "verified" && current !== "payment") {
    const payment = stages[0]
    if (payment && payment.state !== "current") {
      payment.state = "complete"
      payment.note = "Initial settlement is verified."
    }
  }

  if (historicallyActivated(item)) {
    applyHistoricalOnboarding(stages, item, lane)
  }

  return { current, stages }
}

function applyHistoricalOnboarding(
  stages: SetupStageView[],
  item: SetupActionInput & Pick<SetupQueueItem, "financialStatus" | "connectionProgress">,
  lane: CommercialProviderLane | null,
) {
  for (const stage of stages) {
    if (stage.id === "activation") {
      stage.state = "complete"
      stage.note = activationCompleteNote(item, lane)
      continue
    }
    if (stage.id === "demonstration") {
      if (item.demonstrationProgress?.readyForTelephoneVerification) {
        stage.state = "complete"
        stage.note = noteFor(stage.id, item, "complete")
      }
      continue
    }
    if (stage.id === "connection") {
      if (connectionVerified(item)) {
        stage.state = "complete"
        stage.note = noteFor(stage.id, item, "complete")
      } else if (stage.state === "complete") {
        stage.state = "pending"
        stage.note = connectionActivatedWithoutProductionForwarding(item, lane)
      } else {
        stage.note = connectionActivatedWithoutProductionForwarding(item, lane)
      }
      continue
    }
    if (stage.state === "pending" && stage.note === "Not started.") {
      stage.note = "No verification evidence is recorded for this historical step."
    }
  }
}

function connectionActivatedWithoutProductionForwarding(
  item: Pick<SetupActionInput, "connectionMethod">,
  lane: CommercialProviderLane | null,
): string {
  if (isManagedBusinessNumber(item)) {
    return lane === "dev"
      ? "Onboarding reached activation. Authorised DEV operational testing uses a named grant. That is not verified production forwarding, and it is not a call-forwarding confirmation."
      : "Onboarding reached activation. Managed routing verification is not recorded as production forwarding."
  }
  return lane === "dev"
    ? "Onboarding reached activation. Authorised DEV operational testing uses a named grant and the allocated number. That is not verified production forwarding."
    : "Onboarding reached activation. Production forwarding verification is not recorded."
}

function activationCompleteNote(
  item: Pick<SetupActionInput, "operationalStatus">,
  lane: CommercialProviderLane | null,
): string {
  if (item.operationalStatus === "suspended") {
    return lane === "dev"
      ? "Onboarding is complete. This service is suspended after activation. Authorised DEV testing is not production live answering. Do not begin setup again."
      : "Onboarding is complete. This service is suspended after activation. Do not begin setup again."
  }
  return lane === "dev"
    ? "Onboarding is complete. This is authorised DEV testing, not production live answering. Do not begin setup again."
    : "Onboarding is complete. This service is active. Do not begin setup again."
}

export function activationLocationDetail(input: {
  operationalStatus: SetupQueueItem["operationalStatus"]
  historicallyActivated: boolean
  outstanding: number | null | undefined
  providerLane: CommercialProviderLane | null
}): string {
  const outstanding = input.outstanding
  if (input.operationalStatus === "active") {
    if (outstanding == null) return "Activation readiness is not recorded"
    if (outstanding === 0) {
      return input.providerLane === "dev"
        ? "Requirements met. Authorised DEV testing is active."
        : "Requirements met. This service is active."
    }
    return `${outstanding} operational requirements outstanding.`
  }
  if (input.historicallyActivated && input.operationalStatus === "suspended") {
    if (outstanding == null) return "Service is suspended. Activation readiness is not recorded"
    if (outstanding === 0) return "Service is suspended. Historical onboarding is complete."
    return `Service is suspended. ${outstanding} reactivation requirements outstanding.`
  }
  if (outstanding == null) return "Activation readiness is not recorded"
  if (outstanding === 0) return "Requirements met. Activation stays closed."
  return `${outstanding} requirements outstanding. Activation stays closed.`
}

function checklistState(item: Pick<SetupQueueItem, "checklist"> & { connectionMethod?: SetupActionInput["connectionMethod"]; managedNumberProgress?: SetupActionInput["managedNumberProgress"] }, id: SetupStageId): "complete" | "planned" | null {
  if (isManagedBusinessNumber(item)) {
    if (id === "number") return item.managedNumberProgress?.assignedRecorded ? "complete" : "planned"
    if (id === "testing") return item.managedNumberProgress?.testResult === "passed" ? "complete" : "planned"
  }
  const key = checklistKey[id]
  if (!key) return null
  const step = item.checklist.find(entry => entry.key === key)
  if (!step) return null
  return step.state === "complete" ? "complete" : "planned"
}

function forwardingState(item: Pick<SetupQueueItem, "forwardingProgress"> & { connectionMethod?: SetupActionInput["connectionMethod"]; managedNumberProgress?: SetupActionInput["managedNumberProgress"] }): "complete" | "pending" | "unavailable" {
  if (isManagedBusinessNumber(item)) {
    return managedRoutingPrepared(item) ? "complete" : "pending"
  }
  const progress = item.forwardingProgress
  if (!progress) return "unavailable"
  if (progress.locationCount > 0 && progress.sharedCount === progress.locationCount) return "complete"
  return "pending"
}

function stageLabel(id: SetupStageId, item: { connectionMethod?: SetupActionInput["connectionMethod"] }): string {
  if (id === "forwarding" && isManagedBusinessNumber(item)) return "Managed number routing"
  return labels[id]
}

function noteFor(id: SetupStageId, item: Pick<SetupQueueItem, "forwardingProgress"> & { connectionMethod?: SetupActionInput["connectionMethod"]; managedNumberProgress?: SetupActionInput["managedNumberProgress"] }, state: SetupStageState): string {
  if (id === "payment" && state === "complete") return "Initial settlement is verified."
  if (id === "preferences" && state === "complete") return "Business preferences are confirmed."
  if (id === "configuration" && state === "complete") return "Receptionist configuration is recorded."
  if (id === "number" && state === "complete") {
    return isManagedBusinessNumber(item)
      ? "The dedicated Managed Business Number is recorded. It is the customer-facing DID, not a separate Retell conversation-test number, and it is not live answering."
      : "A telephone number is recorded. It is not yet the live answering number."
  }
  if (id === "forwarding") {
    if (isManagedBusinessNumber(item)) {
      if (state === "complete") return "Destination mobile and dedicated Managed Business Number are recorded. Routing tests are still required. That is not telephone verification and does not activate the receptionist."
      return "Prepare Telloya-managed routing. Customer call-forwarding instructions are not used. Telephone verification stays outstanding until the routing tests pass."
    }
    if (state === "complete") return "Preliminary forwarding guidance is shared. Sharing it does not verify the connection or turn forwarding on."
    if (!item.forwardingProgress) return "Forwarding has not been recorded."
    return `${item.forwardingProgress.sharedCount} of ${item.forwardingProgress.locationCount} locations have shared instructions.`
  }
  if (id === "testing" && state === "complete") {
    return isManagedBusinessNumber(item)
      ? "The 30-minute managed routing test is recorded. That is not the customer’s demonstration, acceptance, or live answering."
      : "The controlled internal test is recorded. That is not the customer’s demonstration or acceptance of the configured service."
  }
  if (id === "demonstration" && state === "complete") return "Customer approval is recorded for the current configuration."
  if (id === "demonstration") return "The customer demonstration follows the internal test."
  if (id === "connection" && state === "complete") {
    return isManagedBusinessNumber(item)
      ? "Managed routing is verified for every location."
      : "Telephone forwarding is verified for every location."
  }
  if (id === "connection") return "Telephone connection verification follows customer approval. It does not turn the receptionist on."
  if (id === "activation" && state === "complete") {
    return "Onboarding is complete."
  }
  if (id === "activation") return "Live activation stays closed."
  if (state === "pending") return "Not started."
  return "Recorded on the setup queue."
}
