/**
 * Trusted Telloya commercial/voice environment for Customer Portal RPCs.
 *
 * VERCEL_ENV is set by the deployment, not the browser.
 * production → production lane; preview/development → dev lane.
 * Any other value (including missing) keeps workspace reads closed.
 */
export type TelloyaProviderLane = "dev" | "production"

export function telloyaProviderLane(): TelloyaProviderLane | null {
  const lane = process.env.VERCEL_ENV
  if (lane === "production") return "production"
  if (lane === "preview" || lane === "development") return "dev"
  return null
}

/** Shown only when the trusted lane is DEV. Production-lane active services stay ordinary. */
export const TELLOYA_DEV_TESTING_NOTICE =
  "Authorised DEV operational testing. This is not an unrestricted production telephone service."

export function telloyaDevTestingNotice(lane: TelloyaProviderLane | null = telloyaProviderLane()): string | null {
  return lane === "dev" ? TELLOYA_DEV_TESTING_NOTICE : null
}
