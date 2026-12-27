import type { GoogleAccess, GoogleAccessStatus } from "./parse"

export type PresentedGoogleAccess =
  | "not_applicable"
  | "not_yet_required"
  | "unverified"
  | "verified"
  | "revoked"
  | "unavailable"
  | "unknown"

export function presentGoogleAccess(options: {
  serviceTrack: string
  loaded: boolean
  locationName: string | null
  permissionRecorded: boolean
  historicalActivation?: boolean
  google?: GoogleAccess | null
}): PresentedGoogleAccess {
  if (options.serviceTrack !== "MANAGED") return "not_applicable"
  if (!options.loaded) return "unknown"
  if (options.google) {
    if (
      options.google.status === "unverified"
      && !options.permissionRecorded
      && !options.historicalActivation
    ) {
      return "not_yet_required"
    }
    return options.google.status
  }
  if (options.historicalActivation) return "unknown"
  if (!options.locationName) return "unavailable"
  if (!options.permissionRecorded) return "not_yet_required"
  return "unknown"
}

export function googleAccessStatusLabel(status: PresentedGoogleAccess): string {
  if (status === "verified") return "Verified"
  if (status === "revoked") return "Revoked"
  if (status === "unavailable") return "Not available"
  if (status === "not_yet_required") return "Not required yet"
  if (status === "unverified") return "Not verified"
  if (status === "not_applicable") return "Not applicable"
  return "Status not yet confirmed"
}

export function googleAccessSetupPending(status: GoogleAccessStatus | PresentedGoogleAccess | null | undefined): string {
  if (status === "verified") return "Google Manager access verified"
  if (status === "revoked") return "Google Manager access revoked"
  if (status === "unavailable") return "Google Manager access not available"
  if (status === "not_yet_required") return "Google Manager access not required yet"
  if (status === "unverified") return "Google Manager access not verified"
  return "Google Manager access — status not yet confirmed"
}
