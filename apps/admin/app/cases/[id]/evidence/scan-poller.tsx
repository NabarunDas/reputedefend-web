"use client"

import { useEffect, useRef } from "react"
import { useRouter } from "next/navigation"

const INTERVAL_MS = 8000
const MAX_POLLS = 12

function pageHasUnsavedEdits(): boolean {
  if (typeof document === "undefined") return false
  return [...document.querySelectorAll("form")].some(form =>
    [...form.querySelectorAll("input, textarea, select")].some(field => {
      if (field instanceof HTMLInputElement) {
        if (field.type === "checkbox" || field.type === "radio") return field.checked !== field.defaultChecked
        if (field.type === "file") return field.files != null && field.files.length > 0
        return field.value !== field.defaultValue
      }
      if (field instanceof HTMLTextAreaElement) return field.value !== field.defaultValue
      if (field instanceof HTMLSelectElement) {
        return [...field.options].some(option => option.selected !== option.defaultSelected)
      }
      return false
    }),
  )
}

/**
 * Bounded scan refresh while a pending malware scan is on the open page.
 * Manual refresh remains available. Unsaved form edits skip a poll so drafts
 * are not wiped. This does not open a file.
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
      if (!pageHasUnsavedEdits()) router.refresh()
      if (polls.current >= MAX_POLLS) window.clearInterval(timer)
    }, INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [pending, router])
  return null
}
