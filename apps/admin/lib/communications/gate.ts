import {
  identifiesProductionEvidenceBucket,
  productionDeploymentIdentityHolds,
} from "../../../../lib/isolation/resources"
import { devAdminOutgoingMailLane, devPreviewMailConfigured } from "./dev-lane"
import {
  parseWorkerCadenceSeconds,
  resolveProviderMode,
  type EnvMap,
} from "../jobs/config"

function configuredFromAddress(raw: string | undefined): boolean {
  return !!raw && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw) && raw.length <= 254
}

/** The From address snapshotted on a queued customer email. Null when it is not a mailbox. */
export function outgoingFromAddress(env: EnvMap = process.env): string | null {
  const raw = env.COMMUNICATIONS_FROM_EMAIL?.trim().toLowerCase() ?? ""
  return configuredFromAddress(raw) ? raw : null
}

/** Live customer mail requires a worker at least this frequent. Daily Hobby cadence is not enough. */
export const MAX_LIVE_MAIL_CADENCE_SECONDS = 300
export const PROVIDER_IDEMPOTENCY_SAFETY_WINDOW_MS = 23 * 60 * 60 * 1000

export function communicationsSendEnabled(env: EnvMap = process.env): boolean {
  if (env.COMMUNICATIONS_SEND_ENABLED !== "true") return false
  if (env.JOB_PROVIDER_MODE !== "production") return false
  if (!env.RESEND_API_KEY || env.RESEND_API_KEY.length < 8) return false
  if (!configuredFromAddress(env.COMMUNICATIONS_FROM_EMAIL)) return false
  if (env.VERCEL_ENV === "production") {
    if (!productionDeploymentIdentityHolds({
      vercelEnv: env.VERCEL_ENV,
      supabaseUrl: env.SUPABASE_URL,
    })) return false
    if (!identifiesProductionEvidenceBucket(env.AWS_EVIDENCE_BUCKET)) return false
    if (env.JOB_WORKER_ENABLED !== "true") return false
    if (resolveProviderMode(env) !== "production") return false
    if (parseWorkerCadenceSeconds(env) > MAX_LIVE_MAIL_CADENCE_SECONDS) return false
    return true
  }
  return devPreviewMailConfigured(env)
}

export function sendDisabledReason(env: EnvMap = process.env): string {
  if (communicationsSendEnabled(env)) return ""
  if (devAdminOutgoingMailLane(env)) {
    return "Outgoing customer email is not enabled on this development preview. Reviewed drafts are preserved until the development sender, customer portal, and evidence bucket are configured."
  }
  return "Outgoing customer email is not enabled yet. Reviewed drafts are preserved, but sending will be enabled only after the production worker runs at the required cadence."
}

export function acceptanceWindowExpired(firstAttemptAt: string | Date | null | undefined, now = Date.now()): boolean {
  if (!firstAttemptAt) return false
  const started = typeof firstAttemptAt === "string" ? Date.parse(firstAttemptAt) : firstAttemptAt.getTime()
  if (!Number.isFinite(started)) return true
  return now - started >= PROVIDER_IDEMPOTENCY_SAFETY_WINDOW_MS
}
