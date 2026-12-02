"use client"

import { useEffect } from "react"

const ORDER_REF = /^SO-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$/
const OFFER_REF = /^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$/
const CHECKOUT_SESSION = /^cs_[A-Za-z0-9][A-Za-z0-9_]{7,248}$/

/** Same-origin resume hop after Stripe. Selectors are not credentials. */
export function isSafePaymentReturnResume(href: string): boolean {
  if (!href.startsWith("/pay/return?")) return false
  const params = new URLSearchParams(href.slice("/pay/return?".length))
  if (params.get("resume") !== "1") return false
  const allowed = new Set(["resume", "order", "offer", "checkout", "result"])
  for (const key of params.keys()) {
    if (!allowed.has(key)) return false
  }
  const order = params.get("order")
  if (order != null && !ORDER_REF.test(order)) return false
  const offer = params.get("offer")
  if (offer != null && !OFFER_REF.test(offer)) return false
  const checkout = params.get("checkout")
  if (checkout != null && !CHECKOUT_SESSION.test(checkout)) return false
  const result = params.get("result")
  if (result != null && result !== "success" && result !== "cancelled") return false
  if (order && offer) return false
  return true
}

export function resumeSameOrigin(
  href: string,
  navigate: (next: string) => void = next => window.location.replace(next),
) {
  if (!isSafePaymentReturnResume(href)) return
  try {
    navigate(href)
  } catch {
    // The Continue link is the same same-origin URL when navigation is unavailable.
  }
}

/** Second navigation is same-origin, so a Strict portal cookie is sent. */
export function PaymentReturnResumeNavigate({ href }: { href: string }) {
  useEffect(() => {
    resumeSameOrigin(href)
  }, [href])
  return null
}
