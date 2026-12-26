import { PageHeading, StatePanel } from "@/components/portal-ui"
import { presentCase, type PresentedCase } from "@/lib/portal/cases/model"
import type { CustomerCasePage, CustomerCaseRow } from "@/lib/portal/cases/parse"

type SetupStatus = "accepted" | "required" | "waiting" | "not_applicable"

type PermissionCard = {
  item: PresentedCase
  agreement: SetupStatus
  permission: SetupStatus
  google: SetupStatus
  outstanding: string
  owner: string
  href: string
  actionLabel: string | null
  startedLabel: string
}

function setupStatus(row: CustomerCaseRow, code: "SERVICE_AGREEMENT" | "CASE_PERMISSION"): SetupStatus {
  if (row.attentionItems.some(item => item.code === code)) return "required"
  if (row.serviceTrack !== "MANAGED") return "not_applicable"
  if (row.workStage === "AUTHORIZATION_REQUIRED" || row.workStage === "PREPARATION" || row.workStage === "READY_TO_SUBMIT"
    || row.workStage === "SUBMITTED" || row.workStage === "WAITING_GOOGLE" || row.workStage === "OWNER_ACTION"
    || row.workStage === "FURTHER_REVIEW" || row.workStage === "OUTCOME_REVIEW" || row.workStage === "FINISHED") {
    return "accepted"
  }
  return "waiting"
}

function googleStatus(row: CustomerCaseRow): SetupStatus {
  if (row.serviceTrack !== "MANAGED") return "not_applicable"
  if (row.workStage === "AUTHORIZATION_REQUIRED") return "waiting"
  if (row.workStage === "PREPARATION" || row.workStage === "READY_TO_SUBMIT" || row.workStage === "SUBMITTED"
    || row.workStage === "WAITING_GOOGLE" || row.workStage === "OWNER_ACTION" || row.workStage === "FURTHER_REVIEW"
    || row.workStage === "OUTCOME_REVIEW" || row.workStage === "FINISHED") {
    return "accepted"
  }
  return "waiting"
}

function statusLabel(status: SetupStatus, pending: string, done: string): string {
  if (status === "accepted") return done
  if (status === "required") return pending
  if (status === "not_applicable") return "Not applicable"
  return "Waiting for ProfileRelaunch"
}

function statusClass(status: SetupStatus): string {
  if (status === "accepted") return "permission-status is-complete"
  if (status === "required") return "permission-status is-current"
  if (status === "not_applicable") return "permission-status is-quiet"
  return "permission-status is-pending"
}

export function presentPermissionCard(row: CustomerCaseRow): PermissionCard {
  const item = presentCase(row)
  const agreement = setupStatus(row, "SERVICE_AGREEMENT")
  const permission = setupStatus(row, "CASE_PERMISSION")
  const google = googleStatus(row)
  const step = item.attention.find(entry =>
    entry.label === "Accept your service agreement" || entry.label === "Confirm case-management permission",
  ) ?? item.attention[0] ?? null
  const outstanding = step?.label
    ?? (google === "waiting" && agreement === "accepted" && permission === "accepted"
      ? "Google Manager access verification"
      : "No customer action required")
  const owner = step ? "You" : google === "waiting" ? "ProfileRelaunch" : "No action needed"
  const href = step?.href ?? `/portal/cases/${item.reference}/service`
  return {
    item,
    agreement,
    permission,
    google,
    outstanding,
    owner,
    href,
    actionLabel: step?.actionLabel ?? (google === "waiting" ? `View service setup for ${item.reference}` : null),
    startedLabel: item.startedLabel,
  }
}

export function PermissionsUnavailable() {
  return (
    <div className="portal-dashboard">
      <StatePanel title="Permissions">
        <h2>We couldn&apos;t load your permissions</h2>
        <p>Refresh the page and try again. If the problem continues, contact ProfileRelaunch.</p>
      </StatePanel>
    </div>
  )
}

export function PermissionsView({ page }: { page: CustomerCasePage }) {
  const cards = page.cases.map(presentPermissionCard)
  const outstanding = cards.filter(card => card.owner === "You")
  const shown = outstanding.length > 0 ? outstanding : cards
  return (
    <div className="portal-dashboard">
      <PageHeading
        context="Recovery & Review Support"
        title="Permissions"
        lede="Quotation acceptance is not case-management permission, Google Manager access, or service activation."
      />
      {shown.length === 0 ? (
        <p className="state-panel">There are no active cases that need a permission from you.</p>
      ) : (
        <ul className="case-list permission-cards">
          {shown.map(card => (
            <li key={card.item.reference}>
              <article className="case-summary permission-card">
                <h2>{card.item.businessName}</h2>
                <p className="case-ref">{card.item.reference}{card.item.serviceLabel ? ` · ${card.item.serviceLabel}` : ""}</p>
                <dl className="permission-facts">
                  <div>
                    <dt>Service agreement</dt>
                    <dd className={statusClass(card.agreement)}>
                      {statusLabel(card.agreement, "Still required", "Accepted")}
                    </dd>
                  </div>
                  <div>
                    <dt>Case-management permission</dt>
                    <dd className={statusClass(card.permission)}>
                      {statusLabel(card.permission, "Still required", "Accepted")}
                    </dd>
                  </div>
                  {card.google !== "not_applicable" ? (
                    <div>
                      <dt>Google Manager access</dt>
                      <dd className={statusClass(card.google)}>
                        {statusLabel(card.google, "Still required", "Recorded")}
                      </dd>
                    </div>
                  ) : null}
                  <div>
                    <dt>Outstanding action</dt>
                    <dd>{card.outstanding}</dd>
                  </div>
                  <div>
                    <dt>Action owner</dt>
                    <dd>{card.owner}</dd>
                  </div>
                  <div>
                    <dt>Started</dt>
                    <dd>{card.startedLabel}</dd>
                  </div>
                </dl>
                {card.google === "waiting" && card.owner !== "You" ? (
                  <p>Google Manager access is arranged by ProfileRelaunch. We never ask for a Google password, one-time code or recovery code. Accepting a permission does not grant Google access.</p>
                ) : null}
                {card.actionLabel ? (
                  <p className="attention-action">
                    <a className="ty-primary" href={card.href}>{card.actionLabel}</a>
                  </p>
                ) : (
                  <p>
                    <a href={card.href}>Open service and permissions for {card.item.reference}</a>
                  </p>
                )}
              </article>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
