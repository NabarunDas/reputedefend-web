"use client"

import Image from "next/image"
import type { ProductAction, ProductCard } from "@/lib/portal/products/present"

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

function DiscoveryMedia({ mark }: { mark: ProductCard["mark"] }) {
  if (mark === "telloya") {
    return (
      <div className="products-discover-media products-discover-media-telloya-cinematic">
        <Image
          src="/brand/telloya-cinematic-console.webp"
          alt=""
          width={960}
          height={540}
          sizes="(max-width: 768px) 100vw, 420px"
        />
      </div>
    )
  }
  if (mark === "guard") {
    return (
      <div className="products-discover-media products-discover-media-guard-hero">
        <Image
          src="/brand/relaunch-guard-hero.webp"
          alt=""
          width={960}
          height={540}
          sizes="(max-width: 768px) 100vw, 420px"
        />
      </div>
    )
  }
  return (
    <div className="products-discover-media products-discover-media-recovery">
      <ProductMark mark={mark} />
    </div>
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

function ActionLink({
  action,
  emphasis = "primary",
}: {
  action: ProductAction
  emphasis?: "primary" | "secondary" | "text"
}) {
  const external = action.href.startsWith("http") || action.href.startsWith("mailto:")
  const className = emphasis === "text" || action.kind === "enquire" || action.kind === "view_accepted_offer"
    ? "products-action products-action-text"
    : emphasis === "secondary" || action.kind === "discover" || action.kind === "track_progress"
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

function TelloyaHero({ product }: { product: ProductCard }) {
  const primary = product.actions.find(action => action.kind === "review_offer")
    ?? product.actions.find(action => action.kind === "complete_payment")
    ?? product.actions.find(action => action.kind === "view_setup")
    ?? product.actions.find(action => action.kind === "open_workspace")
    ?? product.actions[0]
  const secondary = product.actions.filter(action => action !== primary)
  return (
    <article
      className="products-hero products-hero-telloya"
      aria-labelledby={`product-${product.key}`}
    >
      <div className="products-hero-media" aria-hidden="true">
        <Image
          src="/brand/telloya-cinematic-console.webp"
          alt=""
          width={1280}
          height={720}
          sizes="(max-width: 768px) 100vw, 960px"
          priority
        />
      </div>
      <div className="products-hero-brand">
        <Image
          className="products-hero-lockup"
          src="/brand/telloya-connected-t-lockup.webp"
          alt="Telloya"
          width={360}
          height={120}
          sizes="(max-width: 640px) 72vw, 280px"
          priority
        />
      </div>
      <div className="products-hero-copy">
        <div className="products-hero-heading">
          <h3 id={`product-${product.key}`}>{product.name}</h3>
          {product.statusLabel ? <p className="products-hero-status">{product.statusLabel}</p> : null}
        </div>
        {product.context ? <p className="products-hero-context">{product.context}</p> : null}
        {product.attention ? <p className="products-hero-attention">{product.attention}</p> : null}
        {product.description ? <p className="products-hero-description">{product.description}</p> : null}
      </div>
      {primary || secondary.length > 0 ? (
        <div className="products-hero-actions">
          {primary ? <ActionLink action={primary} emphasis="primary" /> : null}
          {secondary.map(action => (
            <ActionLink
              key={`${action.label}-${action.href}`}
              action={action}
              emphasis={action.kind === "track_progress" || action.kind === "enquire" || action.kind === "view_accepted_offer" ? "text" : "secondary"}
            />
          ))}
        </div>
      ) : null}
    </article>
  )
}

function OwnedTile({ product }: { product: ProductCard }) {
  const primary = product.actions[0]
  const rest = product.actions.slice(1)
  return (
    <article
      className={`products-tile products-tile-owned products-tile-${product.status} products-tile-${product.key}`}
      aria-labelledby={`product-${product.key}`}
    >
      <div className="products-tile-top">
        <ProductMark mark={product.mark} />
        {product.statusLabel ? <p className={badgeClass(product)}>{product.statusLabel}</p> : null}
      </div>
      <div className="products-tile-copy">
        <h3 id={`product-${product.key}`}>{product.name}</h3>
        <p className="products-description">{product.description}</p>
        {product.context ? <p className="products-context">{product.context}</p> : null}
        {product.attention ? <p className="products-attention">{product.attention}</p> : null}
        {product.unavailableReason ? <p className="products-note">{product.unavailableReason}</p> : null}
      </div>
      {primary || rest.length > 0 ? (
        <div className="products-tile-actions">
          {primary ? <ActionLink action={primary} emphasis={primary.kind === "open_workspace" ? "primary" : "secondary"} /> : null}
          {rest.map(action => (
            <ActionLink key={`${action.label}-${action.href}`} action={action} emphasis="secondary" />
          ))}
        </div>
      ) : null}
    </article>
  )
}

function DiscoveryCard({ product }: { product: ProductCard }) {
  const discover = product.actions.find(action => action.kind === "discover")
  const enquire = product.actions.find(action => action.kind === "enquire")
  const other = product.actions.filter(action => action !== discover && action !== enquire)
  return (
    <article
      className={`products-discover-card products-discover-${product.key}`}
      aria-labelledby={`product-${product.key}`}
    >
      <DiscoveryMedia mark={product.mark} />
      <div className="products-discover-copy">
        <h3 id={`product-${product.key}`}>{product.name}</h3>
        <p className="products-description">{product.description}</p>
        {product.context ? <p className="products-context">{product.context}</p> : null}
        {product.unavailableReason ? <p className="products-note">{product.unavailableReason}</p> : null}
      </div>
      <div className="products-discover-footer">
        {discover ? <ActionLink action={discover} emphasis="primary" /> : null}
        {enquire ? <ActionLink action={enquire} emphasis="text" /> : null}
        {other.map(action => (
          <ActionLink key={`${action.label}-${action.href}`} action={action} emphasis="secondary" />
        ))}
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
            {discovery
              ? <DiscoveryCard product={product} />
              : product.key === "telloya"
                ? <TelloyaHero product={product} />
                : <OwnedTile product={product} />}
          </li>
        ))}
      </ul>
    </section>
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
        <h1>My Products</h1>
        {loading ? null : (
          <>
            <p className="products-welcome">{welcome}</p>
            <p className="lead">Your ProfileRelaunch services in one place</p>
          </>
        )}
      </div>
    </header>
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
  return (
    <div className="products-hub">
      <LauncherIntro accountName={accountName} />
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
