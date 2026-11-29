import { createHash } from "node:crypto"
import { isUuid } from "../records/model"

/** Stable child idempotency keys for post-demo sales-context / membership writes. */
export function telloyaDemoDerivedRequestId(demoRequestId: string, label: string): string {
  const hex = createHash("sha256").update(`${demoRequestId}:${label}`).digest("hex").slice(0, 32)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

export const TELLOYA_DEMO_AUTHORITY_EVIDENCE_PREFIX =
  "Admin-attested business authority after completed offline demonstration."

export type TelloyaDemoHandoffInput = {
  locationName: string
  country: string
  representativeName: string
  representativeRole: string
  authorityAttested: boolean
  authorityEvidence: string
}

export function parseTelloyaDemoHandoff(body: Record<string, unknown>, status: string): TelloyaDemoHandoffInput | null | undefined {
  if (status !== "COMPLETED") return undefined
  const locationName = typeof body.locationName === "string" ? body.locationName.trim() : ""
  const country = typeof body.country === "string" ? body.country.trim() : ""
  const representativeName = typeof body.representativeName === "string" ? body.representativeName.trim() : ""
  const representativeRole = typeof body.representativeRole === "string" ? body.representativeRole.trim() : ""
  const authorityAttested = body.authorityAttested === true
  const authorityEvidence = typeof body.authorityEvidence === "string" ? body.authorityEvidence.trim() : ""
  if (locationName.length < 1 || locationName.length > 200) return null
  if (country.length < 1 || country.length > 100) return null
  if (representativeName.length < 1 || representativeName.length > 200) return null
  if (representativeRole.length < 1 || representativeRole.length > 120) return null
  if (authorityAttested) {
    if (authorityEvidence.length < 10 || authorityEvidence.length > 1000) return null
  } else if (authorityEvidence.length > 1000) {
    return null
  }
  return {
    locationName,
    country,
    representativeName,
    representativeRole,
    authorityAttested,
    authorityEvidence: authorityAttested ? authorityEvidence : "",
  }
}

export function telloyaAuthorityEvidenceText(handoff: TelloyaDemoHandoffInput): string {
  return [
    TELLOYA_DEMO_AUTHORITY_EVIDENCE_PREFIX,
    `Representative: ${handoff.representativeName} (${handoff.representativeRole}).`,
    handoff.authorityEvidence,
  ].join(" ").slice(0, 1000)
}

export function isTelloyaDemoAuthorityEvidence(evidence: string | null | undefined): boolean {
  return typeof evidence === "string" && evidence.startsWith(TELLOYA_DEMO_AUTHORITY_EVIDENCE_PREFIX)
}

export function telloyaMembershipVersion(
  businesses: { id: string; membershipVersion?: number }[],
  businessId: string,
): number | null {
  if (!isUuid(businessId)) return null
  const row = businesses.find(item => item.id === businessId)
  if (!row || !Number.isInteger(row.membershipVersion) || (row.membershipVersion as number) < 0) return null
  return row.membershipVersion as number
}

/** Matches admin_private.telloya_sales_context_norm_v1. */
export function telloyaSalesContextNorm(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ")
}

export type TelloyaLocationCandidate = { id: string; name: string; country: string; selected: boolean }

export type TelloyaLocationHandoffDecision =
  | { action: "already_selected" }
  | { action: "confirm"; locationId: string }
  | { action: "create" }
  | { action: "choose"; reason: "ambiguous" | "country_mismatch" | "existing_unmatched" }

/**
 * Prefer confirming a unique existing location over creating a duplicate.
 * Never auto-select a sole location without a name match.
 */
export function decideTelloyaLocationHandoff(
  locations: TelloyaLocationCandidate[],
  handoff: Pick<TelloyaDemoHandoffInput, "locationName" | "country">,
): TelloyaLocationHandoffDecision {
  if (locations.some(item => item.selected)) return { action: "already_selected" }
  if (locations.length === 0) return { action: "create" }

  const wantedName = telloyaSalesContextNorm(handoff.locationName)
  const wantedCountry = telloyaSalesContextNorm(handoff.country) || "united kingdom"
  const nameMatches = locations.filter(item => telloyaSalesContextNorm(item.name) === wantedName)
  if (nameMatches.length > 1) return { action: "choose", reason: "ambiguous" }
  if (nameMatches.length === 1) {
    if (telloyaSalesContextNorm(nameMatches[0].country) === wantedCountry) {
      return { action: "confirm", locationId: nameMatches[0].id }
    }
    return { action: "choose", reason: "country_mismatch" }
  }
  return { action: "choose", reason: "existing_unmatched" }
}
