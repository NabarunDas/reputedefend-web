"use client"

import Image from "next/image"
import { useEffect, useId, useRef, useState } from "react"
import { SignOutButton } from "../sign-out-button"
import { hubPriorityActions, type ProductAction, type ProductCard } from "@/lib/portal/products/present"

function ProductMark({ mark }: { mark: ProductCard["mark"] }) {
  if (mark === "telloya") {
    return (
      <Image
        className="products-mark products-mark-telloya"
        src="/brand/telloya-connected-t-icon.webp"
        alt=""
        width={96}
        height={96}
        sizes="48px"
      />
    )
  }
  const paths = {
    recovery: "M6 7h12v12H6zM9 7V5h6v2M9 12h6M9 15h4",
    guard: "M12 3.5l6.5 2.8v5.4c0 4.2-2.7 6.6-6.5 8.8-3.8-2.2-6.5-4.6-6.5-8.8V6.3L12 3.5z",
  } as const
  return (
    <svg className="products-mark" viewBox="0 0 24 24" aria-hidden="true">
      <path d={paths[mark]} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

function badgeClass(product: ProductCard): string {
  if (product.statusLabel === "Active" || product.statusLabel === "Partially active" || product.statusLabel === "Cases open") {
    return "products-status products-status-live"
  }
  if (product.status === "unavailable" || product.statusLabel === "Status temporarily unavailable") {
    return "products-status products-status-unavailable"
  }
  return "products-status products-status-exploring"
}

function ActionLink({ action, emphasis = "primary" }: { action: ProductAction; emphasis?: "primary" | "secondary" }) {
  const external = action.href.startsWith("http") || action.href.startsWith("mailto:")
  const className = emphasis === "secondary" || action.kind === "discover" || action.kind === "enquire" || action.kind === "track_progress"
    ? "products-action products-action-secondary"
    : "products-action"
  return (
    <a
      className={className}
      href={action.href}
      {...(external ? { rel: "noopener noreferrer" } : {})}
    >
      {action.label}
    </a>
  )
}

function ServiceTile({ product }: { product: ProductCard }) {
  const primary = product.actions[0]
  const rest = product.actions.slice(1)
  return (
    <article
      className={`products-tile products-tile-${product.status} products-tile-${product.key} products-tile-${product.group}`}
      aria-labelledby={`product-${product.key}`}
    >
      <div className="products-tile-main">
        <ProductMark mark={product.mark} />
        <div className="products-tile-copy">
          <h3 id={`product-${product.key}`}>{product.name}</h3>
          <p className="products-description">{product.description}</p>
          {product.context ? <p className="products-context">{product.context}</p> : null}
          {product.attention ? <p className="products-attention">{product.attention}</p> : null}
          {product.unavailableReason ? <p className="products-note">{product.unavailableReason}</p> : null}
        </div>
      </div>
      <div className="products-tile-aside">
        {product.statusLabel ? <p className={badgeClass(product)}>{product.statusLabel}</p> : null}
        <div className="products-tile-actions">
          {primary ? <ActionLink action={primary} emphasis={primary.kind === "review_offer" || primary.kind === "open_workspace" ? "primary" : "secondary"} /> : null}
          {rest.map(action => (
            <ActionLink key={`${action.label}-${action.href}`} action={action} emphasis="secondary" />
          ))}
        </div>
      </div>
    </article>
  )
}

function ServiceSection({
  id,
  title,
  lead,
  products,
  discovery = false,
}: {
  id: string
  title: string
  lead?: string
  products: readonly ProductCard[]
  discovery?: boolean
}) {
  return (
    <section className={discovery ? "products-section products-section-discover" : "products-section"} aria-labelledby={id}>
      <div className="products-section-heading">
        <h2 id={id}>{title}</h2>
        {lead ? <p className="products-section-lead">{lead}</p> : null}
      </div>
      <ul className={discovery ? "products-grid products-grid-discover" : "products-grid"}>
        {products.map(product => (
          <li key={product.key}>
            <ServiceTile product={product} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function AccountMenu({ accountName }: { accountName: string | null }) {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const root = useRef<HTMLDivElement>(null)
  const label = accountName && accountName !== "My account" ? accountName : "Account"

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
        onClick={() => setOpen(current => !current)}
      >
        {label}
      </button>
      {open ? (
        <div className="products-account-menu" id={menuId} role="menu">
          <a className="products-account-item" role="menuitem" href="/portal/account" onClick={() => setOpen(false)}>Account</a>
          <a className="products-account-item" role="menuitem" href="mailto:contact@profilerelaunch.com" onClick={() => setOpen(false)}>Help</a>
          <div className="products-account-item products-account-signout" role="none">
            <SignOutButton />
          </div>
        </div>
      ) : null}
    </div>
  )
}

function LauncherIntro({
  accountName = null,
  loading = false,
}: {
  accountName?: string | null
  loading?: boolean
}) {
  const welcome = accountName && accountName !== "My account"
    ? `Welcome, ${accountName}`
    : "Welcome"
  return (
    <header className="products-intro">
      <div className="products-intro-copy">
        <p className="products-identity">Customer Portal</p>
        <h1>My Products</h1>
        {loading ? null : (
          <>
            <p className="products-welcome">{welcome}</p>
            <p className="lead">Your ProfileRelaunch services in one place</p>
          </>
        )}
      </div>
      <AccountMenu accountName={accountName} />
    </header>
  )
}

function NextActions({ actions }: { actions: readonly ProductAction[] }) {
  if (actions.length === 0) return null
  return (
    <section className="products-next" aria-labelledby="products-next-heading">
      <div className="products-next-copy">
        <h2 id="products-next-heading">Next for you</h2>
        <p>Continue with the step that needs your attention.</p>
      </div>
      <div className="products-next-actions">
        {actions.map((action, index) => (
          <ActionLink
            key={`${action.label}-${action.href}`}
            action={action}
            emphasis={index === 0 && action.kind === "review_offer" ? "primary" : index === 0 ? "primary" : "secondary"}
          />
        ))}
      </div>
    </section>
  )
}

export function ProductsView({
  products,
  accountName = null,
}: {
  products: readonly ProductCard[]
  accountName?: string | null
}) {
  const yours = products.filter(product => product.group === "yours")
  const explore = products.filter(product => product.group === "explore")
  const unconfirmed = products.filter(product => product.group === "unconfirmed")
  const next = hubPriorityActions(products)
  return (
    <div className="products-hub">
      <LauncherIntro accountName={accountName} />
      <NextActions actions={next} />
      {yours.length === 0 ? (
        <p className="products-empty">
          {explore.length === 0
            ? "We couldn't confirm your services just now. This does not say whether they have been set up."
            : "When a service is ready for you, it will appear here."}
        </p>
      ) : (
        <ServiceSection id="your-services" title="Your services" products={yours} />
      )}
      {explore.length > 0 ? (
        <ServiceSection
          id="explore-services"
          title="Discover more"
          lead="Explore other ProfileRelaunch services that can help your business."
          products={explore}
          discovery
        />
      ) : null}
      {unconfirmed.length > 0 ? <ServiceSection id="unconfirmed-services" title="Status unavailable" products={unconfirmed} /> : null}
    </div>
  )
}

export function ProductsLoading() {
  return (
    <div className="products-hub products-state">
      <LauncherIntro loading />
      <p role="status" aria-live="polite">Loading your products.</p>
    </div>
  )
}
