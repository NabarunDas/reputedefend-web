import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "../access"
import { backend, tokenHash, validToken } from "../auth/backend"
import { adminCommandOriginError } from "../auth/command-origin"
import { authConfig, sessionCookie } from "../auth/config"
import { isUuid } from "../records/model"

const reply = (message: string, status: number) =>
  NextResponse.json({ message }, { status, headers: privateResponseHeaders })

export async function telloyaConnectionDiscussionCommand(request: NextRequest) {
  const config = authConfig()
  if (!config) return reply("The workspace is unavailable. Please try again shortly.", 503)
  const originMessage = adminCommandOriginError(
    request.headers.get("origin"),
    request.nextUrl.origin,
    config,
    "Reload this page and try again.",
  )
  if (originMessage) return reply(originMessage, 403)
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply("Reload this page and try again.", 415)
  const token = request.cookies.get(sessionCookie)?.value
  const key = request.headers.get("idempotency-key")
  if (!validToken(token)) return reply("Please sign in again.", 401)
  if (!isUuid(key)) return reply("Reload the form and try again.", 400)
  let body: Record<string, unknown>
  try {
    body = await request.json() as Record<string, unknown>
  } catch {
    return reply("Check the discussion record and try again.", 400)
  }
  if (!isUuid(body.enquiryId) || !Number.isInteger(body.version) || (body.version as number) < 1) {
    return reply("Check the discussion record and try again.", 400)
  }
  const method = body.agreedConnectionMethod
  if (method !== "existing_forwarding" && method !== "managed_business_number" && method !== "unknown") {
    return reply("Check the discussion record and try again.", 400)
  }
  try {
    const result = await backend().rpc<{ status?: string }>("telloya_enquiry_connection_discussion_v1", {
      p_token: tokenHash(token),
      p_request: key,
      p_enquiry: body.enquiryId,
      p_version: body.version,
      p_method: method,
    })
    if (result?.status === "unauthorized") return reply("Please sign in again.", 401)
    if (result?.status === "conflict") return reply("This enquiry has changed. Reload it before trying again.", 409)
    if (result?.status === "denied") return reply("This discussion record is only available on Telloya enquiries.", 403)
    if (result?.status !== "success") return reply("Check the discussion record and try again.", 400)
    return NextResponse.json({
      message: "The discussion record was saved. It is not a commercial selection and it does not add a charge.",
    }, { headers: privateResponseHeaders })
  } catch {
    return reply("The discussion record is unavailable until the source-only migration is applied.", 503)
  }
}
