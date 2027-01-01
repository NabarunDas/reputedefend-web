import "server-only"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const profileLogoFile = fileURLToPath(new URL("../../../public/brand/profile-relaunch-logo.png", import.meta.url))
const telloyaLogoFile = fileURLToPath(new URL("../../../public/brand/telloya-connected-t-lockup-dark.png", import.meta.url))

export function billingLogo(brandMark: "telloya" | "profilerelaunch" = "profilerelaunch"): Uint8Array {
  const logoFile = brandMark === "telloya" ? telloyaLogoFile : profileLogoFile
  try {
    return readFileSync(logoFile)
  } catch {
    throw new Error(brandMark === "telloya" ? "Telloya logo is not available" : "ProfileRelaunch logo is not available")
  }
}
