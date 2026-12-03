import { isUuid } from "../records/model"

export const ASSISTANCE_OPERATIONS = ["resolve", "cancel"] as const
export type AssistanceOperation = (typeof ASSISTANCE_OPERATIONS)[number]

export type AdminSetupAssistanceCommand = {
  subscriptionId: string
  expectedVersion: number
  operation: AssistanceOperation
  payload: Record<string, never>
}

export function parseAdminSetupAssistanceCommand(value: unknown): AdminSetupAssistanceCommand | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const body = value as Record<string, unknown>
  if (typeof body.subscriptionId !== "string" || !isUuid(body.subscriptionId)) return null
  if (typeof body.expectedVersion !== "number" || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 1) {
    return null
  }
  if (body.operation !== "resolve" && body.operation !== "cancel") return null
  if (body.payload === undefined) {
    return {
      subscriptionId: body.subscriptionId,
      expectedVersion: body.expectedVersion,
      operation: body.operation,
      payload: {},
    }
  }
  if (!body.payload || typeof body.payload !== "object" || Array.isArray(body.payload)) return null
  return {
    subscriptionId: body.subscriptionId,
    expectedVersion: body.expectedVersion,
    operation: body.operation,
    payload: {},
  }
}
