import type { ReactNode } from "react"

const ACCOUNT_FALLBACK = "My account"

/** Uses the session display name only. The neutral fallback stays out of the greeting. */
export function welcomeHeading(accountName?: string | null): string {
  if (typeof accountName !== "string") return "Welcome back"
  const name = accountName.trim()
  if (!name || name === ACCOUNT_FALLBACK || name.length > 200) return "Welcome back"
  return `Welcome back, ${name}`
}

export type StatusTone = "neutral" | "live" | "action" | "pending" | "danger" | "muted"

/**
 * Shared page header for operational portal surfaces.
 * Product identity belongs in chrome; this stays task-focused.
 */
export function PageHeading({
  title,
  lede,
  context,
  status,
  statusTone = "neutral",
  actions,
}: {
  title: string
  lede?: string
  context?: string
  status?: string
  statusTone?: StatusTone
  actions?: ReactNode
}) {
  return (
    <header className="portal-page-head">
      <div className="portal-page-head-copy">
        {context ? <p className="portal-page-context">{context}</p> : null}
        <div className="portal-page-title-row">
          <h1>{title}</h1>
          {status ? <StatusPill tone={statusTone}>{status}</StatusPill> : null}
        </div>
        {lede ? <p className="lead">{lede}</p> : null}
      </div>
      {actions ? <div className="portal-page-head-actions">{actions}</div> : null}
    </header>
  )
}

export function StatusPill({
  children,
  tone = "neutral",
}: {
  children: ReactNode
  tone?: StatusTone
}) {
  return <span className={`portal-status portal-status-${tone}`}>{children}</span>
}

export function StateBanner({
  children,
  tone = "neutral",
  role = "status",
}: {
  children: ReactNode
  tone?: "neutral" | "action" | "danger" | "pending"
  role?: "status" | "alert"
}) {
  return (
    <p className={`portal-banner portal-banner-${tone}`} role={role}>
      {children}
    </p>
  )
}

export function StatePanel({
  title,
  children,
  actions,
}: {
  title: string
  children: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="state-panel portal-state-panel">
      <h1>{title}</h1>
      {children}
      {actions ? <div className="portal-state-actions">{actions}</div> : null}
    </div>
  )
}

export function ProgressTimeline({
  label,
  steps,
}: {
  label: string
  steps: readonly { id: string; label: string; state: "complete" | "current" | "upcoming" }[]
}) {
  return (
    <ol className="portal-progress" aria-label={label}>
      {steps.map((step, index) => (
        <li
          key={step.id}
          className={`portal-progress-step is-${step.state}`}
          {...(step.state === "current" ? { "aria-current": "step" as const } : {})}
        >
          <span className="portal-progress-mark" aria-hidden="true">
            {step.state === "complete" ? "✓" : index + 1}
          </span>
          <span className="portal-progress-label">{step.label}</span>
        </li>
      ))}
    </ol>
  )
}

export function SupportLinks({
  email,
  contactHref,
  backHref = "/portal/products",
  backLabel = "Back to My Products",
}: {
  email?: string
  contactHref?: string
  backHref?: string
  backLabel?: string
}) {
  return (
    <p className="portal-support-links">
      {email ? <a className="portal-button" href={`mailto:${email}`}>{email}</a> : null}
      {contactHref ? <a className="portal-button secondary" href={contactHref}>Contact ProfileRelaunch</a> : null}
      <a className="portal-button secondary" href={backHref}>{backLabel}</a>
    </p>
  )
}

export function PortalSection({
  id,
  title,
  lead,
  children,
  className,
}: {
  id?: string
  title: string
  lead?: string
  children: ReactNode
  className?: string
}) {
  const headingId = id ?? undefined
  return (
    <section className={["portal-section", className].filter(Boolean).join(" ")} aria-labelledby={headingId}>
      <div className="portal-section-heading">
        <h2 id={headingId}>{title}</h2>
        {lead ? <p className="portal-section-lead">{lead}</p> : null}
      </div>
      {children}
    </section>
  )
}
