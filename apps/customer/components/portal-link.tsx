"use client"

import Link from "next/link"
import type { ReactNode } from "react"

type PortalLinkProps = {
  href: string
  children: ReactNode
  className?: string
  onClick?: () => void
  role?: string
  rel?: string
  "aria-current"?: "page" | "true" | "false" | "step" | "location" | "date" | "time"
  "aria-label"?: string
  "data-state"?: string
  tabIndex?: number
}

/** In-app portal navigation. External addresses stay ordinary links. */
export function PortalLink({ href, children, onClick, ...rest }: PortalLinkProps) {
  if (/^(https?:|mailto:|tel:)/.test(href)) {
    return <a href={href} onClick={onClick} {...rest}>{children}</a>
  }
  return (
    <Link href={href} prefetch={false} onClick={onClick} {...rest}>
      {children}
    </Link>
  )
}
