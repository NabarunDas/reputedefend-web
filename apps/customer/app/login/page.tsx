import { portalAvailable } from "@/lib/portal/config"
import { turnstileBrowserConfig } from "../../../../lib/security/turnstile"
import { LoginClient } from "./login-client"

export const metadata = { title: "Sign in" }

export default async function LoginPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  if (!portalAvailable()) {
    return <section>
      <h1>Customer portal unavailable</h1>
      <p>The customer portal is not available right now. Contact ProfileRelaunch if you need access.</p>
    </section>
  }
  const query = searchParams ? await searchParams : {}
  const ended = query.ended
  const sessionEnded = ended === "security" || (Array.isArray(ended) && ended.includes("security"))
  const turnstile = turnstileBrowserConfig("customer")
  return <LoginClient sessionEnded={sessionEnded} turnstile={turnstile.enabled ? { siteKey: turnstile.siteKey } : undefined} />
}
