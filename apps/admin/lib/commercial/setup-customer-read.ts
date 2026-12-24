/**
 * Route-level lookup for /telloya/setup/[reference].
 *
 * Customers still on the paid setup queue open from that queue, including
 * Managed Business Number journeys. Active and suspended customers are not
 * on the queue; they open from the managed-service read so onboarding is
 * not restarted. A failed managed read is distinct from a missing customer.
 */

export type SetupCustomerReadItem = {
  reference: string
  operationalStatus: "not_started" | "setup_started" | "awaiting_verification" | "active" | "suspended"
  connectionMethod?: "existing_forwarding" | "managed_business_number" | "unknown" | null
  nextAction: string
}

export type SetupCustomerRead<T extends SetupCustomerReadItem = SetupCustomerReadItem> =
  | { status: "queue_unavailable" }
  | { status: "item_unavailable" }
  | { status: "not_found" }
  | { status: "ready"; item: T; source: "queue" | "managed" }

export function findQueuedSetupCustomer<T extends { reference: string }>(
  queue: readonly T[],
  reference: string,
): T | undefined {
  const needle = reference.toLowerCase()
  return queue.find(entry => entry.reference.toLowerCase() === needle)
}

export function resolveTelloyaSetupCustomer<T extends SetupCustomerReadItem>(input: {
  queue: readonly T[] | null
  reference: string
  managed: T | null | undefined
}): SetupCustomerRead<T> {
  if (input.queue === null) return { status: "queue_unavailable" }
  const queued = findQueuedSetupCustomer(input.queue, input.reference)
  if (queued) return { status: "ready", item: queued, source: "queue" }
  if (input.managed === undefined) return { status: "item_unavailable" }
  if (!input.managed) return { status: "not_found" }
  return { status: "ready", item: input.managed, source: "managed" }
}
