/**
 * Telloya marketing social-profile registry.
 *
 * Single source of truth for footer icons and Organization sameAs.
 * Instagram stays pending until ownership and URL are confirmed.
 * Activation is flipping `status` to "verified" and setting `href`.
 * Do not use NODE_ENV to choose visibility.
 */

export const socialPlatformIds = ["youtube", "facebook", "instagram", "linkedin", "x"] as const
export type SocialPlatformId = (typeof socialPlatformIds)[number]

export type VerifiedSocialProfile = {
  id: SocialPlatformId
  name: string
  handle: string
  status: "verified"
  href: string
}

export type PendingSocialProfile = {
  id: SocialPlatformId
  name: string
  handle: string
  status: "pending"
  href?: undefined
  proposedHref: string
}

export type TelloyaSocialProfile = VerifiedSocialProfile | PendingSocialProfile

export const telloyaSocialProfiles = [
  {
    id: "youtube",
    name: "YouTube",
    handle: "@TelloyaUK",
    status: "verified",
    href: "https://www.youtube.com/@TelloyaUK",
  },
  {
    id: "facebook",
    name: "Facebook",
    handle: "TelloyaUK",
    status: "verified",
    href: "https://www.facebook.com/TelloyaUK",
  },
  {
    id: "instagram",
    name: "Instagram",
    handle: "@TelloyaUK",
    status: "pending",
    proposedHref: "https://www.instagram.com/telloyauk/",
  },
  {
    id: "linkedin",
    name: "LinkedIn",
    handle: "telloyauk",
    status: "verified",
    href: "https://www.linkedin.com/company/telloyauk/",
  },
  {
    id: "x",
    name: "X",
    handle: "@TelloyaUK",
    status: "verified",
    href: "https://x.com/TelloyaUK",
  },
] as const satisfies readonly TelloyaSocialProfile[]

export type RegisteredSocialProfile = (typeof telloyaSocialProfiles)[number]

/**
 * Pending profiles remain in this registry until ownership is confirmed.
 * The public footer renders verified profile links only, with no placeholders.
 * Production, unset, and unknown environments fail closed for any other use.
 */
export function showPendingSocialProfiles(deploymentEnvironment?: string) {
  const lane = deploymentEnvironment?.trim()
  return lane === "preview" || lane === "development"
}

export function visibleSocialProfiles(deploymentEnvironment?: string) {
  return telloyaSocialProfiles.filter(
    (profile) => profile.status === "verified" || showPendingSocialProfiles(deploymentEnvironment),
  )
}

export function verifiedSocialProfiles() {
  return telloyaSocialProfiles.filter(
    (profile): profile is Extract<RegisteredSocialProfile, { status: "verified" }> =>
      profile.status === "verified",
  )
}

export function verifiedSocialHrefs() {
  return verifiedSocialProfiles().map((profile) => profile.href)
}

export function socialLinkLabel(name: string) {
  return `Telloya on ${name} (opens in a new tab)`
}

export function socialPendingLabel(name: string) {
  return `Telloya on ${name} (profile unavailable)`
}
