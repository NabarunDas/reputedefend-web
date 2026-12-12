"use client"

import { useState } from "react"
import { TELLOYA_NUMBER_PLACEHOLDER, VODAFONE_NATIONAL_PLACEHOLDER } from "@/lib/call-forwarding"
import styles from "./call-forwarding.module.css"

export function CopyCode({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)
  const placeholder = value.includes(VODAFONE_NATIONAL_PLACEHOLDER)
    ? VODAFONE_NATIONAL_PLACEHOLDER
    : TELLOYA_NUMBER_PLACEHOLDER

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className={styles.codeBlock}>
      <pre className={styles.codeValue} aria-label={label}>
        <code>{highlightPlaceholder(value)}</code>
      </pre>
      <button type="button" className={styles.copyButton} onClick={() => void copy()}>
        Copy code
      </button>
      <p className={styles.copyStatus} role="status" aria-live="polite">
        {copied ? `Copied. Replace ${placeholder} before you dial. This page does not start the call.` : ""}
      </p>
    </div>
  )
}

function highlightPlaceholder(value: string) {
  if (value.includes(VODAFONE_NATIONAL_PLACEHOLDER)) {
    return highlightToken(value, VODAFONE_NATIONAL_PLACEHOLDER)
  }
  return highlightToken(value, TELLOYA_NUMBER_PLACEHOLDER)
}

function highlightToken(value: string, token: string) {
  const parts = value.split(token)
  if (parts.length === 1) return value
  return parts.flatMap((part, index) =>
    index === parts.length - 1
      ? [part]
      : [
          part,
          <span key={`${token}-${index}`} className={styles.placeholder}>
            {token}
          </span>,
        ],
  )
}
