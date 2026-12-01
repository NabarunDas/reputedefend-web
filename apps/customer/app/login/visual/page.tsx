import { notFound } from "next/navigation"
import { LoginClient } from "../login-client"

/**
 * Local visual QA surface for neutral ProfileRelaunch sign-in.
 * Available only while Next is running in development. Not linked from the app.
 */
export const metadata = { title: "Sign in visual" }

type State = "email" | "code" | "ended"

export default async function LoginVisualPage({
  searchParams,
}: {
  searchParams?: Promise<{ state?: string }>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const params = searchParams ? await searchParams : {}
  const requested = params.state
  if (requested === "code") {
    return (
      <LoginClient
        preview={{
          phase: "code",
          email: "alex@example.com",
          code: "",
          resendIn: 42,
        }}
      />
    )
  }
  if (requested === "ended") {
    return <LoginClient sessionEnded preview={{ phase: "email" }} />
  }
  return <LoginClient preview={{ phase: "email" }} />
}
