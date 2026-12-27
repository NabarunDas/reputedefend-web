"use client"

import { useEffect, useId, useRef, useState } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { PortalLink } from "@/components/portal-link"
import { currentProductKey, type ProductSwitchChoice } from "@/lib/portal/products/switch"

function availabilityLabel(choice: ProductSwitchChoice): string {
  if (choice.kind === "open") {
    if (choice.key === "recovery") return "Cases open"
    if (choice.statusLabel === "Suspended" || choice.statusLabel === "Active" || choice.statusLabel === "Pilot") {
      return choice.statusLabel
    }
    return "Subscribed"
  }
  if (choice.kind === "pending") return choice.statusLabel ?? "Pending"
  if (choice.kind === "unconfirmed") return "Status unavailable"
  if (choice.key === "recovery") return "Available"
  return "Not available"
}

function availabilityClass(choice: ProductSwitchChoice): string {
  if (choice.kind === "open") return "is-subscribed"
  if (choice.kind === "pending") return "is-pending"
  if (choice.kind === "unconfirmed") return "is-unconfirmed"
  return "is-unavailable"
}

const productsHome = { label: "My Products", href: "/portal/products" } as const

function external(href: string) {
  return href.startsWith("http") || href.startsWith("mailto:")
}

export function ProductSwitch({ initial, defaultOpen = false }: { initial?: ProductSwitchChoice[] | null; defaultOpen?: boolean } = {}) {
  const pathname = usePathname() ?? ""
  const search = useSearchParams()
  const menuId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const seenPath = useRef(pathname)
  const [open, setOpen] = useState(defaultOpen)
  const [choices, setChoices] = useState<ProductSwitchChoice[] | null | undefined>(initial)
  const [failed, setFailed] = useState(initial === null)
  const current = currentProductKey(pathname, search.get("product"))

  useEffect(() => {
    if (seenPath.current === pathname) return
    seenPath.current = pathname
    setOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!open) return
    const menu = menuRef.current
    const currentLink = menu?.querySelector<HTMLAnchorElement>("[aria-current='true']")
    const firstLink = menu?.querySelector<HTMLAnchorElement>("a")
    ;(currentLink ?? firstLink)?.focus()

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false)
        buttonRef.current?.focus()
        return
      }
      if (!menu) return
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return
      const links = [...menu.querySelectorAll<HTMLAnchorElement>("a")]
      if (links.length === 0) return
      const index = links.indexOf(document.activeElement as HTMLAnchorElement)
      let next = 0
      if (event.key === "Home") next = 0
      else if (event.key === "End") next = links.length - 1
      else if (event.key === "ArrowDown") next = index < 0 ? 0 : (index + 1) % links.length
      else next = index <= 0 ? links.length - 1 : index - 1
      event.preventDefault()
      links[next]?.focus()
    }

    function onPointerDown(event: PointerEvent) {
      const target = event.target
      if (!(target instanceof Node)) return
      if (menu?.contains(target) || buttonRef.current?.contains(target)) return
      setOpen(false)
    }

    document.addEventListener("keydown", onKeyDown)
    document.addEventListener("pointerdown", onPointerDown)
    return () => {
      document.removeEventListener("keydown", onKeyDown)
      document.removeEventListener("pointerdown", onPointerDown)
    }
  }, [open, choices])

  async function toggle() {
    const next = !open
    setOpen(next)
    if (!next || choices !== undefined) return
    setFailed(false)
    try {
      const action = await import("./product-switch-action")
      const loaded = await action.loadProductSwitchAction()
      setChoices(loaded)
      if (!loaded) setFailed(true)
    } catch {
      setChoices(null)
      setFailed(true)
    }
  }

  return (
    <div className="portal-switch">
      <button
        ref={buttonRef}
        type="button"
        className="portal-switch-button"
        aria-label="Switch product"
        aria-expanded={open}
        aria-haspopup="menu"
        {...(open ? { "aria-controls": menuId } : {})}
        onClick={() => void toggle()}
      >
        <span className="portal-switch-label-full" aria-hidden="true">Switch product</span>
        <span className="portal-switch-label-short" aria-hidden="true">Switch</span>
      </button>
      {open ? (
        <div ref={menuRef} id={menuId} className="portal-switch-menu" role="menu" aria-label="Products">
          {choices === undefined ? <p role="status">Checking your services…</p> : null}
          {failed ? <p>We couldn&apos;t confirm your services just now.</p> : null}
          <ul>
            {(choices ?? []).map(choice => {
              const active = choice.key === current
              if (choice.kind === "open" && choice.href) {
                return (
                  <li key={choice.key} className="portal-switch-item portal-switch-item-open">
                    <PortalLink role="menuitem" href={choice.href} {...(active ? { "aria-current": "true" as const } : {})}>
                      {choice.name}
                    </PortalLink>
                    <p className={`portal-switch-availability ${availabilityClass(choice)}`}>{availabilityLabel(choice)}</p>
                  </li>
                )
              }
              return (
                <li key={choice.key} className={`portal-switch-item portal-switch-item-${choice.kind}`} {...(active ? { "aria-current": "true" as const } : {})}>
                  <p className="portal-switch-name">{choice.name}</p>
                  <p className={`portal-switch-availability ${availabilityClass(choice)}`}>{availabilityLabel(choice)}</p>
                  {choice.note ? <p className="portal-switch-note">{choice.note}</p> : null}
                  {choice.action ? (
                    <PortalLink
                      className="portal-switch-secondary"
                      role="menuitem"
                      href={choice.action.href}
                      {...(external(choice.action.href) ? { rel: "noopener noreferrer" } : {})}
                    >
                      {choice.action.label}
                    </PortalLink>
                  ) : null}
                </li>
              )
            })}
            <li>
              <PortalLink role="menuitem" href={productsHome.href}>{productsHome.label}</PortalLink>
            </li>
          </ul>
        </div>
      ) : null}
    </div>
  )
}
