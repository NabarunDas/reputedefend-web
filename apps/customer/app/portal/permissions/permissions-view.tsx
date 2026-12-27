import { PageHeading, StatePanel } from "@/components/portal-ui"
import { formatPortalDate, presentCase, type PresentedCase } from "@/lib/portal/cases/model"
import type { CustomerCasePage, CustomerCaseRow, WorkStage } from "@/lib/portal/cases/parse"
import {
  googleAccessStatusLabel,
  presentGoogleAccess,
  type PresentedGoogleAccess,
} from "@/lib/portal/service/google-access"
import type { GoogleAccess, ServiceAgreement } from "@/lib/portal/service/parse"

export type SetupStatus = "accepted" | "required" | "waiting" | "not_applicable" | "declined" | "revoked" | "unavailable" | "unknown" | "not_issued" | "not_yet_required" | "unverified" | "verified"

export type PermissionRecords = {
  loaded: boolean
  agreement: ServiceAgreement | null
  permission: ServiceAgreement | null
  google?: GoogleAccess | null
}

type PermissionCard = {
  item: PresentedCase
  agreement: SetupStatus
  permission: SetupStatus
  google: PresentedGoogleAccess
  agreementAcceptedAt: string | null
  permissionAcceptedAt: string | null
  historicalActivation: boolean
  outstanding: string
  owner: string
  href: string
  actionLabel: string | null
  startedLabel: string
}

const HISTORICAL_ACTIVATION: ReadonlySet<WorkStage> = new Set([
  "READY_TO_SUBMIT", "SUBMITTED", "WAITING_GOOGLE", "OWNER_ACTION", "FURTHER_REVIEW", "OUTCOME_REVIEW", "FINISHED",
])

function fromRecord(
  record: ServiceAgreement | null | undefined,
  loaded: boolean,
  attention: boolean,
): SetupStatus {
  if (record) {
    if (record.status === "accepted") return "accepted"
    if (record.status === "declined") return "declined"
    if (record.status === "revoked") return "revoked"
    if (record.status === "review" || record.status === "review_required") return attention ? "required" : "waiting"
    if (record.status === "unavailable") return "unavailable"
  }
  if (attention) return "required"
  if (!loaded) return "unknown"
  return "not_issued"
}

function statusLabel(status: SetupStatus, pending: string, done: string): string {
  if (status === "accepted" || status === "verified") return done
  if (status === "required") return pending
  if (status === "declined") return "Declined"
  if (status === "revoked") return "Revoked"
  if (status === "not_applicable") return "Not applicable"
  if (status === "unavailable") return "Not available"
  if (status === "not_issued") return "Not issued yet"
  if (status === "not_yet_required") return "Not required yet"
  if (status === "unverified") return "Not verified"
  if (status === "unknown") return "Status not yet confirmed"
  return "Waiting for ProfileRelaunch"
}

function statusClass(status: SetupStatus | PresentedGoogleAccess): string {
  if (status === "accepted" || status === "verified") return "permission-status is-complete"
  if (status === "required") return "permission-status is-current"
  if (status === "declined" || status === "revoked") return "permission-status is-problem"
  if (status === "not_applicable") return "permission-status is-quiet"
  return "permission-status is-pending"
}

export function presentPermissionCard(row: CustomerCaseRow, records?: PermissionRecords): PermissionCard {
  const item = presentCase(row)
  const loaded = records?.loaded === true
  const managed = row.serviceTrack === "MANAGED"
  const agreement = fromRecord(
    records?.agreement,
    loaded,
    row.attentionItems.some(entry => entry.code === "SERVICE_AGREEMENT"),
  )
  const permission = managed
    ? fromRecord(
      records?.permission,
      loaded,
      row.attentionItems.some(entry => entry.code === "CASE_PERMISSION"),
    )
    : "not_applicable"
  const historicalActivation = managed && HISTORICAL_ACTIVATION.has(row.workStage)
  const google = presentGoogleAccess({
    serviceTrack: row.serviceTrack,
    loaded,
    locationName: row.locationName,
    permissionRecorded: permission !== "not_issued" && permission !== "not_applicable" && permission !== "unknown",
    historicalActivation,
    google: records?.google,
  })
  const step = item.attention.find(entry =>
    entry.label === "Accept your service agreement" || entry.label === "Confirm case-management permission",
  ) ?? item.attention[0] ?? null
  const outstanding = step?.label
    ?? (agreement === "unknown" || permission === "unknown" || google === "unknown"
      ? "Status not yet confirmed"
      : "No action required from you")
  const owner = step ? "You" : (managed ? "ProfileRelaunch" : "No action needed")
  const href = step?.href ?? `/portal/cases/${item.reference}/service`
  return {
    item,
    agreement,
    permission,
    google,
    agreementAcceptedAt: records?.agreement?.status === "accepted" ? records.agreement.acceptedAt : null,
    permissionAcceptedAt: records?.permission?.status === "accepted" ? records.permission.acceptedAt : null,
    historicalActivation,
    outstanding,
    owner,
    href,
    actionLabel: step?.actionLabel ?? null,
    startedLabel: item.startedLabel,
  }
}

export function PermissionsUnavailable() {
  return (
    <div className="portal-dashboard">
      <StatePanel
        title="We couldn't load your permissions"
        actions={<a className="portal-button secondary" href="/portal/recovery">Back to your dashboard</a>}
      >
        <p>Refresh the page and try again. If the problem continues, contact ProfileRelaunch.</p>
      </StatePanel>
    </div>
  )
}

export function PermissionsView({
  page,
  records = {},
}: {
  page: CustomerCasePage
  records?: Record<string, PermissionRecords>
}) {
  const cards = page.cases.map(row => presentPermissionCard(row, records[row.reference]))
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
                    <dt>Permission type</dt>
                    <dd>{card.item.serviceLabel ?? card.item.caseTypeLabel}</dd>
                  </div>
                  <div>
                    <dt>Service agreement</dt>
                    <dd className={statusClass(card.agreement)}>
                      {statusLabel(card.agreement, "Still required", "Accepted")}
                      {card.agreementAcceptedAt ? ` · ${formatPortalDate(card.agreementAcceptedAt)}` : ""}
                    </dd>
                  </div>
                  <div>
                    <dt>Case-management permission</dt>
                    <dd className={statusClass(card.permission)}>
                      {statusLabel(card.permission, "Still required", "Accepted")}
                      {card.permissionAcceptedAt ? ` · ${formatPortalDate(card.permissionAcceptedAt)}` : ""}
                    </dd>
                  </div>
                  {card.google !== "not_applicable" ? (
                    <div>
                      <dt>Google Manager access</dt>
                      <dd className={statusClass(card.google)}>
                        {googleAccessStatusLabel(card.google)}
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
                {card.google !== "not_applicable" && card.google !== "verified" && card.owner !== "You" ? (
                  <p>Google Manager access is arranged by ProfileRelaunch. We never ask for a Google password, one-time code or recovery code. Accepting a permission does not grant Google access. {card.google === "unknown" ? "Current Google access has not been confirmed from a case record." : null}</p>
                ) : null}
                {card.historicalActivation ? (
                  <p>Earlier service activation on this case is recorded progress. It is not current Google Manager access.</p>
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
