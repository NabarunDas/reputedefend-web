import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { backend, tokenHash, validToken } from "../auth/backend"
import { authConfig, sessionCookie } from "../auth/config"
import { privateResponseHeaders } from "../access"
import { isUuid } from "../records/model"
import {
  APPROVED_TELLOYA_BODY_SHA256,
  HOSTED_TELLOYA_AGREEMENT,
  assertApprovedTelloyaPackage,
  loadApprovedTelloyaPackage,
} from "./approved-catalogue-package"
import { cleanDevCatalogueRestoreBlock } from "./dev-clean-r2-restore-gate"

const reply = (message: string, status: number, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ message, ...extra }, { status, headers: privateResponseHeaders })

export const RESTORE_RPC = "admin_ops_dev_r2_restore_approved_catalogue_v1"

type RestoreRpcResult = {
  status?: string
  contentHash?: string
  bodySha?: string
  snapshot?: Record<string, unknown>
  statuses?: string[]
  field?: string
}

/**
 * Authenticated Admin restore of the approved clean-DEV catalogue.
 * Requires isolated clean-DEV Preview opt-in. Uses the bound Admin session and
 * existing approval RPCs via the operator-installed restore function. Does not
 * invent solicitor approval or impersonate a session.
 */
export async function cleanDevCatalogueRestoreCommand(request: NextRequest): Promise<NextResponse> {
  const blocked = cleanDevCatalogueRestoreBlock()
  if (blocked) return reply("Clean DEV catalogue restore is not available in this environment.", 403, { reason: blocked })

  const config = authConfig()
  if (!config) return reply("Admin authentication is unavailable.", 503)
  const requestOrigin = request.nextUrl.origin
  if (request.headers.get("origin") !== requestOrigin || !config.allowedOrigins.includes(requestOrigin)) {
    return reply("Reload this Admin page and try again.", 403)
  }
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return reply("Invalid request type.", 415)
  }

  const token = request.cookies.get(sessionCookie)?.value
  const requestId = request.headers.get("idempotency-key")
  if (!validToken(token)) return reply("Sign in to the Admin portal first.", 401)
  if (!isUuid(requestId)) return reply("Reload this form and try again.", 400)

  const reader = request.body?.getReader()
  const decoder = new TextDecoder()
  let raw = "", size = 0
  if (reader) for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > 2048) { await reader.cancel(); return reply("Request too large.", 413) }
    raw += decoder.decode(value, { stream: true })
  }
  raw += decoder.decode()
  let body: unknown
  try { body = raw.trim() ? JSON.parse(raw) : {} } catch { return reply("Invalid request.", 400) }
  if (!body || typeof body !== "object" || Array.isArray(body)) return reply("Invalid request.", 400)
  const fields = body as Record<string, unknown>
  if (fields.confirm !== true || fields.targetProjectRef !== "zxrpyhqjlkkyjphctiam") {
    return reply("Confirm the clean DEV project ref before restoring the approved catalogue.", 400)
  }

  const pack = loadApprovedTelloyaPackage()
  const packageFailures = assertApprovedTelloyaPackage(pack)
  if (packageFailures.length > 0) {
    return reply("Approved Telloya package fingerprints failed. Restore refused.", 503, { failures: packageFailures })
  }

  try {
    // Hashes are pinned inside the RPC. Caller-supplied expected hashes are not trusted alone.
    const result = await backend().rpc<RestoreRpcResult>(RESTORE_RPC, {
      p_token: tokenHash(token),
      p_request: requestId,
      p_body: pack.body,
      p_cancellation: pack.cancellation,
      p_confirmations: pack.confirmations,
    })
    if (result.status === "unauthorised") return reply("Admin session not authorised.", 401)
    if (result.status === "invalid") return reply("Restore request was not accepted.", 400)
    if (result.status === "busy") return reply("Another catalogue restore is already in progress. Retry shortly.", 409)
    if (result.status === "conflict") return reply("Restore request differs from an earlier request.", 409)
    if (result.status === "ledger_mismatch" || result.status === "baseline_not_empty") {
      return reply("Clean DEV baseline is not ready for catalogue restore. Nothing was restored.", 409, { status: result.status })
    }
    if (result.status === "partial_state" || result.status === "stale_config") {
      return reply("Catalogue is incomplete or inconsistent with the approved configuration. Restore refused until an operator remediates.", 409, {
        status: result.status,
        field: result.field,
      })
    }
    if (result.status === "hash_mismatch" || result.status === "forbidden_fixture") {
      return reply("Approved catalogue fingerprints could not be verified. Nothing was restored.", 409, { field: result.field })
    }
    if (!["restored", "already_restored", "replay"].includes(result.status || "")) {
      return reply("Catalogue restore is not installed or could not complete. Apply scripts/ops/ops-dev-r2-restore-rpc.sql on clean DEV, then retry.", 503)
    }
    if (result.contentHash !== HOSTED_TELLOYA_AGREEMENT.contentHash || result.bodySha !== APPROVED_TELLOYA_BODY_SHA256) {
      return reply("Restore completed without matching Telloya fingerprints. Inspect the clean DEV catalogue before retrying.", 503)
    }
    return reply(
      result.status === "already_restored" || result.status === "replay"
        ? "Approved catalogue was already restored for this Admin session request."
        : "Approved Telloya catalogue and shared agreement attributions are restored on clean DEV.",
      200,
      {
        status: result.status,
        versionRef: HOSTED_TELLOYA_AGREEMENT.versionRef,
        contentHash: result.contentHash,
        bodySha: result.bodySha,
        snapshot: result.snapshot ?? null,
        statuses: result.statuses ?? null,
      },
    )
  } catch {
    return reply("Could not restore the approved catalogue. Check that the restore RPC is installed and the Admin session is valid.", 503)
  }
}
