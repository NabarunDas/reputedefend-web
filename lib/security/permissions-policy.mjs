export const blockedBrowserPermissions = "camera=(), microphone=(), geolocation=()"

/** Same-origin microphone only. Camera and geolocation stay blocked. */
export const controlledTestBrowserPermissions = "camera=(), microphone=(self), geolocation=()"

/**
 * Routes that render the authorised Telloya controlled test. A full document
 * load of one of these routes is what applies microphone=(self). Other Admin
 * screens keep the blocked policy.
 */
export const controlledTestPermissionSources = [
  "/telloya/setup",
  "/telloya/setup/:path*",
  "/commercial/setup",
  "/commercial/setup/:path*",
  "/workspace/preview/telloya/setup",
  "/workspace/preview/telloya/setup/:path*",
]
