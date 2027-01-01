"use client"
import { useState } from "react"
import { replaceAuthenticatedDocument } from "@/lib/portal/account/document"

export function SignOutButton({ menuItem = false }: { menuItem?: boolean } = {}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function signOut() {
    setBusy(true)
    setError("")
    try {
      const response = await fetch("/api/portal/auth/sign-out", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
        credentials: "same-origin",
      })
      if (!response.ok) {
        setError("We couldn't sign you out. Try again.")
        return
      }
      replaceAuthenticatedDocument("login")
    } catch {
      setError("We couldn't sign you out. Try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={menuItem ? undefined : "portal-sign-out"}>
      {error ? <p className="notice-danger" role="alert">{error}</p> : null}
      <button
        type="button"
        className={menuItem ? "products-account-item" : "secondary"}
        role={menuItem ? "menuitem" : undefined}
        tabIndex={menuItem ? -1 : undefined}
        onClick={signOut}
        disabled={busy}
      >
        {busy ? "Signing out…" : "Sign out"}
      </button>
    </div>
  )
}
