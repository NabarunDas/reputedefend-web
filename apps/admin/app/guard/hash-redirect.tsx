"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"

const destinations: Record<string, string> = {
  "#guard-enquiries": "/guard/enquiries",
  "#guard-onboarding": "/guard/onboarding",
  "#guard-businesses": "/guard/businesses",
}

/** Older links used section anchors on /guard. Those anchors now have their own pages. */
export function GuardHashRedirect() {
  const router = useRouter()
  useEffect(() => {
    const href = destinations[window.location.hash]
    if (href) router.replace(href)
  }, [router])
  return null
}
