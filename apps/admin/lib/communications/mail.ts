import "server-only"
import { applyTelloyaInlineLogo, type TelloyaEmailInlineLogoAttachment } from "../../../../lib/email/telloya-inline-logo"
import { communicationsSendEnabled } from "./gate"
import { canRegisterLiveProvider, resolveProviderMode, type EnvMap } from "../jobs/config"

export type OutgoingMailMessage = {
  idempotencyKey: string
  from?: string
  to: string
  subject: string
  text: string
  html?: string | null
  replyTo?: string | null
  inReplyTo?: string | null
  referencesHeader?: string | null
}

export type OutgoingMailResult =
  | { ok: true; providerMessageId: string; replay: boolean }
  | { ok: false; retryable: boolean; error: string; acceptanceUnknown?: boolean }

export type OutgoingMailProvider = {
  send(message: OutgoingMailMessage): Promise<OutgoingMailResult>
}

export type ResendEmailPayload = {
  from: string
  to: string
  subject: string
  text: string
  html?: string
  replyTo?: string
  headers?: Record<string, string>
  attachments?: [TelloyaEmailInlineLogoAttachment]
}

export type ResendSendOptions = {
  idempotencyKey: string
}

export type ResendMailClient = {
  emails: {
    send: (
      payload: ResendEmailPayload,
      options?: ResendSendOptions,
    ) => Promise<{ data?: { id?: string } | null; error?: { message?: string } | null }>
  }
}

export function createIdempotentMailProvider(): OutgoingMailProvider & {
  effects: number
  calls: number
  payloads: OutgoingMailMessage[]
} {
  const processed = new Map<string, string>()
  const payloads: OutgoingMailMessage[] = []
  let effects = 0
  let calls = 0
  return {
    get effects() { return effects },
    get calls() { return calls },
    payloads,
    async send(message) {
      calls += 1
      payloads.push({
        idempotencyKey: message.idempotencyKey,
        from: message.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html ?? null,
        replyTo: message.replyTo ?? null,
        inReplyTo: message.inReplyTo ?? null,
        referencesHeader: message.referencesHeader ?? null,
      })
      const existing = processed.get(message.idempotencyKey)
      if (existing) return { ok: true, providerMessageId: existing, replay: true }
      const providerMessageId = crypto.randomUUID()
      processed.set(message.idempotencyKey, providerMessageId)
      effects += 1
      return { ok: true, providerMessageId, replay: false }
    },
  }
}

export function mailFromAddress(env: EnvMap = process.env): string | null {
  const raw = env.COMMUNICATIONS_FROM_EMAIL
  if (!raw || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw) || raw.length > 254) return null
  return raw
}

export function resolveMailProvider(env: EnvMap = process.env): OutgoingMailProvider | "disabled" {
  const mode = resolveProviderMode(env)
  if (mode === "mock") return createIdempotentMailProvider()
  const from = mailFromAddress(env)
  const apiKey = env.RESEND_API_KEY
  if (mode === "production" && canRegisterLiveProvider(mode, env)) {
    if (!from || !apiKey) return "disabled"
    return createResendMailProvider(apiKey, from)
  }
  // The scheduled provider mode stays disabled on Preview. The develop DEV
  // lane still uses the same Resend adapter once its own gate is open.
  if (mode !== "production" && communicationsSendEnabled(env)) {
    if (!from || !apiKey) return "disabled"
    return createResendMailProvider(apiKey, from)
  }
  return "disabled"
}

export function createResendMailProvider(
  apiKey: string,
  from: string,
  client?: ResendMailClient,
): OutgoingMailProvider {
  return {
    async send(message) {
      const headers: Record<string, string> = {}
      if (message.inReplyTo) headers["In-Reply-To"] = message.inReplyTo
      if (message.referencesHeader) headers.References = message.referencesHeader
      const logo = applyTelloyaInlineLogo(message.html || "")
      const payload: ResendEmailPayload = {
        from: message.from || from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: logo.html || undefined,
        ...(message.replyTo ? { replyTo: message.replyTo } : {}),
        ...(Object.keys(headers).length ? { headers } : {}),
        ...(logo.attachments ? { attachments: logo.attachments } : {}),
      }
      const options: ResendSendOptions = { idempotencyKey: message.idempotencyKey }
      try {
        const resend = client ?? new (await import("resend")).Resend(apiKey)
        const { data, error } = await resend.emails.send(payload, options)
        if (error || !data?.id) {
          const text = error?.message || ""
          if (/timeout|temporar|unavailable|unable to fetch|network|econnreset|etimedout/i.test(text)) {
            return { ok: false, retryable: true, acceptanceUnknown: true, error: "Email provider acceptance is unknown" }
          }
          const retryable = /rate|429|5\d\d/i.test(text)
          return { ok: false, retryable, error: "Email provider rejected the message" }
        }
        return { ok: true, providerMessageId: data.id, replay: false }
      } catch {
        return { ok: false, retryable: true, acceptanceUnknown: true, error: "Email provider acceptance is unknown" }
      }
    },
  }
}
