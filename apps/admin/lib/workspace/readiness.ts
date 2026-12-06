/**
 * Read-only integration readiness.
 *
 * States come from switches the Admin app already reads. Values are never
 * copied onto the page. Nothing here enables a provider.
 */

import { communicationsSendEnabled, sendDisabledReason } from "../communications/gate"
import { communicationsInboundEnabled, inboundDisabledReason } from "../conversations/gate"
import { commercialProviderLane } from "../commercial/provider-lane"
import { inboundAdmissionEnabled } from "../commercial/inbound-admission-flag"
import { retellVoiceWebhookEnabled } from "../commercial/retell-webhook-flag"
import { commercialSetupQueueEnabled } from "../commercial/setup-queue-flag"
import { usageEventsEnabled } from "../commercial/usage-events-flag"
import { loadGoogleIntegrationHealth } from "../integrations/queries"

export type ReadinessState =
  | "enabled"
  | "intentionally_disabled"
  | "missing_configuration"
  | "missing_prerequisites"
  | "unknown"
  | "operational_failure"

export type ReadinessRow = {
  id: string
  label: string
  state: ReadinessState
  detail: string
}

export const readinessLabels: Record<ReadinessState, string> = {
  enabled: "Enabled and available",
  intentionally_disabled: "Intentionally disabled",
  missing_configuration: "Missing configuration",
  missing_prerequisites: "Missing prerequisites",
  unknown: "Unknown health",
  operational_failure: "Operational failure",
}

export function classifySwitch(raw: string | undefined, enabled: boolean, prerequisitesMet = true): ReadinessState {
  const value = raw?.trim()
  if (!value) return "missing_configuration"
  if (value === "false") return "intentionally_disabled"
  if (value !== "true") return "unknown"
  if (!prerequisitesMet) return "missing_prerequisites"
  return enabled ? "enabled" : "missing_prerequisites"
}

export async function loadIntegrationReadiness(): Promise<ReadinessRow[]> {
  const lane = commercialProviderLane()
  const rows: ReadinessRow[] = [
    {
      id: "provider-lane",
      label: "Telloya evidence lane",
      state: lane ? "enabled" : "missing_configuration",
      detail: lane
        ? `Operator-attested evidence uses the ${lane} lane. A configured lane is not a connected provider, and it does not buy a number or make a receptionist live.`
        : "No evidence lane is configured. Recording a receptionist, number, forwarding note or controlled test stays closed.",
    },
    row("setup-queue", "Paid setup queue", process.env.ADMIN_COMMERCIAL_SETUP_QUEUE_ENABLED, commercialSetupQueueEnabled(), "The queue reads paid subscriptions that are not yet active."),
    row("usage", "Call usage events", process.env.TELLOYA_USAGE_EVENTS_ENABLED, usageEventsEnabled(), "Usage events stay closed unless the switch is exactly on."),
    row("webhook", "Retell call webhook", process.env.TELLOYA_VOICE_WEBHOOK_ENABLED, retellVoiceWebhookEnabled(), "The switch being on is not proof that calls are processed. The webhook stays closed unless it is exactly on."),
    row("admission", "Inbound call admission", process.env.TELLOYA_INBOUND_ADMISSION_ENABLED, inboundAdmissionEnabled(), "An enabled switch is not provider connectivity. Inbound admission stays closed unless the switch is exactly on."),
    {
      id: "outbound-mail",
      label: "Outgoing customer email",
      state: classifySwitch(process.env.COMMUNICATIONS_SEND_ENABLED, communicationsSendEnabled(), communicationsSendEnabled()),
      detail: communicationsSendEnabled() ? "Reviewed outbound email can be sent under the existing gate." : sendDisabledReason() || "Outgoing email is not enabled.",
    },
    {
      id: "inbound-mail",
      label: "Inbound customer email",
      state: classifySwitch(process.env.COMMUNICATIONS_INBOUND_ENABLED, communicationsInboundEnabled(), communicationsInboundEnabled()),
      detail: communicationsInboundEnabled() ? "Inbound mail is enabled under the existing gate." : inboundDisabledReason(),
    },
    {
      id: "stripe",
      label: "Card payments",
      state: "unknown",
      detail: "This page does not read payment credentials and cannot enable a charge, refund, or subscription change. Use Finance for the existing payment commands.",
    },
  ]

  try {
    const google = await loadGoogleIntegrationHealth()
    rows.push({
      id: "google",
      label: google.label,
      state: google.connectAvailable ? "enabled" : google.lastErrorText ? "operational_failure" : google.blockers.length > 0 ? "missing_prerequisites" : "intentionally_disabled",
      detail: google.connectAvailable ? google.capabilityText : google.notice,
    })
  } catch (error) {
    if (isRedirect(error)) throw error
    rows.push({
      id: "google",
      label: "Google Business Profile",
      state: "unknown",
      detail: "Integration health could not be read. No connection was attempted.",
    })
  }

  return rows
}

function isRedirect(error: unknown): boolean {
  return typeof error === "object" && error !== null && "digest" in error && String((error as { digest?: unknown }).digest).includes("NEXT_REDIRECT")
}

function row(id: string, label: string, raw: string | undefined, enabled: boolean, detail: string): ReadinessRow {
  return { id, label, state: classifySwitch(raw, enabled), detail }
}
