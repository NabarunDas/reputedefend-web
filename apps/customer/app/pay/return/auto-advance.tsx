"use client"

import { useEffect } from "react"

const SETUP_HREF = "/portal/onboarding/setup"

/** Quietly continue to service setup after a verified commercial settlement. */
export function CommercialReturnAutoAdvance({ href }: { href: string | null }) {
  useEffect(() => {
    if (href !== SETUP_HREF) return
    const timer = window.setTimeout(() => {
      try {
        window.location.assign(href)
      } catch {
        // Continue link remains available.
      }
    }, 4500)
    return () => window.clearTimeout(timer)
  }, [href])
  return null
}
