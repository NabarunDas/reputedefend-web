"use client"

import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { SignOutButton } from "@/app/portal/sign-out-button"
import { PortalLink } from "@/components/portal-link"
import { chromeRequestedProduct, sharedLinkProduct } from "@/lib/portal/chrome-presentation"
import { parseProductContext, withProductContext } from "@/lib/portal/product-context"
import { usePortalChromeMemory } from "@/app/portal/portal-chrome-provider"
import { telloyaContactHref } from "@/lib/portal/products/enquiry"

/**
 * Accessible account menu for the Customer Portal header.
 * Lives in the top-right chrome so My Products only shows welcome once.
 * Arrow/Escape behaviour matches the product switcher: open focuses an item,
 * Escape restores the trigger, Tab leaves without trapping, outside click
 * closes without stealing destination focus.
 */
export function PortalAccountMenu({ accountName }: { accountName: string | null }) {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const root = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const openFocus = useRef<"first" | "last">("first")
  const pathname = usePathname()
  const seenPath = useRef(pathname)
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
    if (seenPath.current === pathname) return
    seenPath.current = pathname
    setOpen(false)
  }, [pathname])

  function enabledItems() {
    const menu = menuRef.current
    if (!menu) return [] as HTMLElement[]
    return [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')].filter(item => {
      if (item.hasAttribute("disabled") || item.getAttribute("aria-disabled") === "true") return false
      return true
    })
  }

  function pageTabbables() {
    const menu = menuRef.current
    return [...document.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )].filter(item => {
      if (menu?.contains(item)) return false
      if (item.hasAttribute("disabled") || item.getAttribute("aria-disabled") === "true") return false
      if (item.closest("[inert], [hidden], [aria-hidden='true']")) return false
      if (item.getAttribute("tabindex") === "-1") return false
      const style = window.getComputedStyle(item)
      if (style.display === "none" || style.visibility === "hidden") return false
      return true
    })
  }

  useEffect(() => {
    if (!open) return
    const list = enabledItems()
    const target = openFocus.current === "last" ? list[list.length - 1] : list[0]
    target?.focus()

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault()
        setOpen(false)
        buttonRef.current?.focus()
        return
      }
      if (event.key === "Tab") {
        const items = pageTabbables()
        const index = buttonRef.current ? items.indexOf(buttonRef.current) : -1
        const target = event.shiftKey ? items[index - 1] : items[index + 1]
        setOpen(false)
        if (target) {
          event.preventDefault()
          target.focus()
        }
        return
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return
      const items = enabledItems()
      if (items.length === 0) return
      const index = items.indexOf(document.activeElement as HTMLElement)
      let next = 0
      if (event.key === "Home") next = 0
      else if (event.key === "End") next = items.length - 1
      else if (event.key === "ArrowDown") next = index < 0 ? 0 : (index + 1) % items.length
      else next = index <= 0 ? items.length - 1 : index - 1
      event.preventDefault()
      items[next]?.focus()
    }

    function onPointerDown(event: PointerEvent) {
      const target = event.target
      if (!(target instanceof Node)) return
      if (root.current?.contains(target)) return
      setOpen(false)
    }

    document.addEventListener("keydown", onKeyDown)
    document.addEventListener("pointerdown", onPointerDown)
    return () => {
      document.removeEventListener("keydown", onKeyDown)
      document.removeEventListener("pointerdown", onPointerDown)
    }
  }, [open])

  function openMenu(focus: "first" | "last") {
    openFocus.current = focus
    setOpen(true)
  }

  function onTriggerKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
      event.preventDefault()
      openMenu("first")
    } else if (event.key === "ArrowUp") {
      event.preventDefault()
      openMenu("last")
    }
  }

  return (
    <div className="products-account" ref={root}>
      <button
        ref={buttonRef}
        type="button"
        className="products-account-trigger"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={accountName && accountName !== "My account" ? `Account menu for ${accountName}` : "Account menu"}
        {...(open ? { "aria-controls": menuId } : {})}
        onClick={() => {
          if (open) setOpen(false)
          else openMenu("first")
        }}
        onKeyDown={onTriggerKeyDown}
      >
        <span className="products-account-avatar" aria-hidden="true">{label.slice(0, 1).toUpperCase()}</span>
        <span className="products-account-label">{label}</span>
        <span className="products-account-chevron" aria-hidden="true" />
      </button>
      {open ? (
        <div ref={menuRef} className="products-account-menu" id={menuId} role="menu" aria-label="Account">
          <PortalLink
            className="products-account-item"
            role="menuitem"
            tabIndex={-1}
            href={accountHref}
            onClick={() => setOpen(false)}
          >
            Account
          </PortalLink>
          {telloyaContactHref ? (
            <a
              className="products-account-item"
              role="menuitem"
              tabIndex={-1}
              href={telloyaContactHref}
              onClick={() => setOpen(false)}
            >
              Help
            </a>
          ) : null}
          <div className="products-account-signout" role="none">
            <SignOutButton menuItem />
          </div>
        </div>
      ) : null}
    </div>
  )
}
