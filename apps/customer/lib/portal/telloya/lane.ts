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
