/**
 * Bounded Telloya enquiry request reading.
 * Enforces the byte limit before buffering the whole body, and never logs raw
 * personal data from an exception.
 */

export const ENQUIRY_MAX_BODY_BYTES = 100_000
export const ENQUIRY_FETCH_TIMEOUT_MS = 20_000

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type EnquiryBodyRead =
  | { ok: true; value: unknown; requestId: string }
  | { ok: false; status: 400 | 413; requestId: string }

export function telloyaEnquiryRequestId(headerValue: string | null) {
  const candidate = headerValue?.trim() ?? ""
  if (UUID_PATTERN.test(candidate)) return candidate
  return crypto.randomUUID()
}

export function classifyEnquiryException(error: unknown) {
  if (error instanceof SyntaxError) return "malformed_json"
  if (error instanceof TypeError) return "type"
  if (error instanceof Error && error.name === "AbortError") return "aborted"
  return "unhandled"
}

export function logEnquiryFailure(input: {
  requestId: string
  category: string
  status?: number
}) {
  console.error("[telloya-enquiry]", {
    requestId: input.requestId,
    category: input.category,
    status: input.status,
  })
}

/** Cheap pre-body guard: Content-Length only. Does not read or log the body. */
export function peekEnquiryBodyLimit(
  request: Request,
  requestId: string,
): { ok: true } | { ok: false; status: 413; requestId: string } {
  const declared = Number(request.headers.get("content-length") ?? "")
  if (Number.isFinite(declared) && declared > ENQUIRY_MAX_BODY_BYTES) {
    return { ok: false, status: 413, requestId }
  }
  return { ok: true }
}

export async function readBoundedJsonBody(request: Request, requestId: string): Promise<EnquiryBodyRead> {
  const declared = peekEnquiryBodyLimit(request, requestId)
  if (!declared.ok) return declared

  const reader = request.body?.getReader()
  if (!reader) {
    return { ok: false, status: 400, requestId }
  }

  const decoder = new TextDecoder()
  let raw = ""
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > ENQUIRY_MAX_BODY_BYTES) {
        await reader.cancel()
        return { ok: false, status: 413, requestId }
      }
      raw += decoder.decode(value, { stream: true })
    }
    raw += decoder.decode()
  } catch {
    return { ok: false, status: 400, requestId }
  }

  if (!raw.trim()) return { ok: false, status: 400, requestId }

  try {
    return { ok: true, value: JSON.parse(raw), requestId }
  } catch {
    return { ok: false, status: 400, requestId }
  }
}

export function enquiryFetchTimedOut(error: unknown) {
  return (
    (error instanceof DOMException && (error.name === "AbortError" || error.name === "TimeoutError")) ||
    (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError"))
  )
}
