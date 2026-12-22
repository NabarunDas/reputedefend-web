"use client"

import { useEffect, useId, useRef, useState } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { SignOutButton } from "@/app/portal/sign-out-button"
import { PortalLink } from "@/components/portal-link"
import { chromeRequestedProduct, sharedLinkProduct } from "@/lib/portal/chrome-presentation"
import { parseProductContext, withProductContext } from "@/lib/portal/product-context"
import { usePortalChromeMemory } from "@/app/portal/portal-chrome-provider"

/**
 * Accessible account menu for the Customer Portal header.
 * Lives in the top-right chrome so My Products only shows welcome once.
 */
export function PortalAccountMenu({ accountName }: { accountName: string | null }) {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const root = useRef<HTMLDivElement>(null)
  const pathname = usePathname()
  const search = useSearchParams()
  const memory = usePortalChromeMemory()
  const label = accountName && accountName !== "My account" ? accountName : "Account"
  const explicit = search.has("product")
  const requested = chromeRequestedProduct({
    pathname,
    explicitQuery: explicit,
    queryProduct: parseProductContext(search.get("product")),
    snapshotProduct: memory.requestedProduct,
    snapshotPathname: memory.pathname,
  })
  const accountHref = withProductContext("/portal/account", sharedLinkProduct(
    pathname,
    requested,
    explicit,
  ))

  useEffect(() => {
    if (!open) return
    function onPointer(event: MouseEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onPointer)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onPointer)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  return (
    <div className="products-account" ref={root}>
      <button
        type="button"
        className="products-account-trigger"
        aria-expanded={open}
        aria-controls={menuId}
        aria-haspopup="menu"
        aria-label={accountName && accountName !== "My account" ? `Account menu for ${accountName}` : "Account menu"}
        onClick={() => setOpen(current => !current)}
      >
        <span className="products-account-avatar" aria-hidden="true">{label.slice(0, 1).toUpperCase()}</span>
        <span className="products-account-label">{label}</span>
        <span className="products-account-chevron" aria-hidden="true" />
      </button>
      {open ? (
        <div className="products-account-menu" id={menuId} role="menu">
          <PortalLink className="products-account-item" role="menuitem" href={accountHref} onClick={() => setOpen(false)}>Account</PortalLink>
          <a className="products-account-item" role="menuitem" href="mailto:contact@profilerelaunch.com" onClick={() => setOpen(false)}>Help</a>
          <div className="products-account-item products-account-signout" role="none">
            <SignOutButton />
          </div>
        </div>
      ) : null}
    </div>
  )
}
