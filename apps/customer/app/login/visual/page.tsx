import { notFound } from "next/navigation"
import { LoginClient } from "../login-client"

/**
 * Local visual QA surface for the premium ProfileRelaunch sign-in gateway.
 * Available only while Next is running in development. Not linked from the app.
 */
export const metadata = { title: "Sign in visual" }

type State = "email" | "code" | "ended" | "error" | "done" | "busy"

export default async function LoginVisualPage({
  searchParams,
}: {
  searchParams?: Promise<{ state?: string }>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const params = searchParams ? await searchParams : {}
  const requested = params.state as State | undefined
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
  if (requested === "error") {
    return (
      <LoginClient
        preview={{
          phase: "code",
          email: "alex@example.com",
          code: "1234567",
          error: "We couldn't verify that code. Check it and try again, or request a new code.",
          resendIn: 0,
        }}
      />
    )
  }
  if (requested === "busy") {
    return (
      <LoginClient
        preview={{
          phase: "email",
          email: "alex@example.com",
          pending: "send",
        }}
      />
    )
  }
  if (requested === "done") {
    return <LoginClient preview={{ phase: "done" }} />
  }
  if (requested === "ended") {
    return <LoginClient sessionEnded preview={{ phase: "email" }} />
  }
  return <LoginClient preview={{ phase: "email" }} />
}
