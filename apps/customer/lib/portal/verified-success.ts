const VERIFIED_RESTORATION = "the contractually defined and verified successful restoration"
const VERIFIED_REMOVAL = "the contractually defined and verified successful removal"

export function verifiedSuccessPhrase(serviceCode?: string | null, serviceName?: string | null): string {
  if (serviceCode === "MANAGED_RELAUNCH" || serviceCode === "GUIDED_RELAUNCH") return VERIFIED_RESTORATION
  if (serviceCode === "MANAGED_REVIEW" || serviceCode === "GUIDED_REVIEW") return VERIFIED_REMOVAL
  const name = (serviceName ?? "").trim().toLowerCase()
  if (name === "managed relaunch" || name === "guided relaunch" || name === "managed profile recovery") {
    return VERIFIED_RESTORATION
  }
  return VERIFIED_REMOVAL
}
