import "server-only"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { TELLOYA_EMAIL_LOGO_PNG_BASE64 } from "../../../../../lib/email/telloya-email-logo-png"

const logoFile = fileURLToPath(new URL("../../../public/brand/profile-relaunch-logo.png", import.meta.url))

export function billingLogo(brandMark: "telloya" | "profilerelaunch" = "profilerelaunch"): Uint8Array {
  if (brandMark === "telloya") {
    return Uint8Array.from(Buffer.from(TELLOYA_EMAIL_LOGO_PNG_BASE64, "base64"))
  }
  try {
    return readFileSync(logoFile)
  } catch {
    throw new Error("ProfileRelaunch logo is not available")
  }
}
