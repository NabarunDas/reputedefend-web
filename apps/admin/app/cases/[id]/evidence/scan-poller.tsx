"use client"

import { useEffect, useRef } from "react"
import { useRouter } from "next/navigation"

const INTERVAL_MS = 8000
const MAX_POLLS = 12

/**
 * Bounded scan refresh while a pending malware scan is on the open page.
 * Manual refresh remains available. This does not open a file.
 */
export function EvidenceScanPoller({ pending }: { pending: boolean }) {
  const router = useRouter()
  const polls = useRef(0)
  useEffect(() => {
    if (!pending) {
      polls.current = 0
      return
    }
    const timer = window.setInterval(() => {
      polls.current += 1
      router.refresh()
      if (polls.current >= MAX_POLLS) window.clearInterval(timer)
    }, INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [pending, router])
  return null
}
