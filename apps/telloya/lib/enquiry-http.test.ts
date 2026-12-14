import { describe, expect, it, vi } from "vitest"
import {
  ENQUIRY_MAX_BODY_BYTES,
  classifyEnquiryException,
  logEnquiryFailure,
  peekEnquiryBodyLimit,
  readBoundedJsonBody,
  telloyaEnquiryRequestId,
} from "./enquiry-http"

function jsonRequest(body: string, headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/telloya/enquiry", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  })
}

describe("bounded enquiry body", () => {
  it("rejects a declared Content-Length before the body is read", () => {
    const request = jsonRequest("{}", { "content-length": String(ENQUIRY_MAX_BODY_BYTES + 1) })
    expect(peekEnquiryBodyLimit(request, "req-0")).toEqual({ ok: false, status: 413, requestId: "req-0" })
    expect(peekEnquiryBodyLimit(jsonRequest("{}"), "req-0")).toEqual({ ok: true })
  })

  it("rejects a declared Content-Length over the limit without reading the rest as success JSON", async () => {
    const request = jsonRequest("{}", { "content-length": String(ENQUIRY_MAX_BODY_BYTES + 1) })
    const result = await readBoundedJsonBody(request, "req-1")
    expect(result).toEqual({ ok: false, status: 413, requestId: "req-1" })
  })

  it("rejects an oversized streamed body", async () => {
    const request = jsonRequest(`{"trade":"${"x".repeat(ENQUIRY_MAX_BODY_BYTES)}"}`)
    const result = await readBoundedJsonBody(request, "req-2")
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.status).toBe(413)
  })

  it("parses a normal JSON object", async () => {
    const request = jsonRequest(JSON.stringify({ businessName: "Harbour Plumbing" }))
    const result = await readBoundedJsonBody(request, "req-3")
    expect(result).toEqual({
      ok: true,
      requestId: "req-3",
      value: { businessName: "Harbour Plumbing" },
    })
  })

  it("rejects malformed JSON", async () => {
    const request = jsonRequest("{ not json")
    const result = await readBoundedJsonBody(request, "req-4")
    expect(result).toEqual({ ok: false, status: 400, requestId: "req-4" })
  })

  it("reuses a valid incoming request id and mints one otherwise", () => {
    const id = "11111111-1111-4111-8111-111111111111"
    expect(telloyaEnquiryRequestId(id)).toBe(id)
    expect(telloyaEnquiryRequestId("not-a-uuid")).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    )
  })

  it("logs only a category and request id", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    logEnquiryFailure({
      requestId: "req-5",
      category: classifyEnquiryException(new Error("john@testplumbing.co.uk TY-26-ABCDEF")),
      status: 500,
    })
    expect(spy).toHaveBeenCalledWith("[telloya-enquiry]", {
      requestId: "req-5",
      category: "unhandled",
      status: 500,
    })
    expect(JSON.stringify(spy.mock.calls)).not.toMatch(/john@|TY-26|ABCDEF/)
    spy.mockRestore()
  })
})
