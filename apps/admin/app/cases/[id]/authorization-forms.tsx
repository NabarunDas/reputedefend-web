"use client"
import { useRef, useState, type FormEvent } from "react"
import { CommandForm, Reason } from "../../records/forms"
import {
  AGREEMENT_WORDING_NOTICE, AUTHORIZATION_READINESS_NOTE, LOST_LINK_NOTE, MANAGER_PASSWORD_WARNING,
  defaultExpiryIso, type CaseAuthorization,
} from "@/lib/authorization/model"
import {
  NO_OPERATIVE_TEMPLATE_NOTICE,
  draftTemplates,
  issuableTemplates,
  renderOperationalTemplate,
  unapprovedDraftWording,
  type OperationalTemplateKind,
} from "@/lib/authorization/operational-templates"
import {
  DEV_QA_MANAGED_FIXTURES,
  SIMULATED_LABEL,
  isDesignatedManagedQaFixture,
  isPreservedMeadowCase,
  isSimulatedEvidence,
} from "@/lib/dev-qa/managed-journey"
import { Badge } from "../../ui"
import { ukDate } from "@/lib/admin/activity"
import { ADMIN_RECENT_SIGN_IN_MESSAGE } from "@/lib/admin/reauth-copy"

const authEndpoint = "/api/authorization/command"
const managerEndpoint = "/api/manager-access/command"

function humanizeRecordCode(value: string): string {
  const known: Record<string, string> = {
    SERVICE_AGREEMENT: "Service agreement",
    CASE_MANAGEMENT_PERMISSION: "Case-management permission",
    ACTIVE: "Active",
    REVOKED: "Revoked",
    SUPERSEDED: "Superseded",
    CUSTOMER_OTP: "Customer email verification",
    CUSTOMER_PORTAL: "Customer portal",
    ADMIN: "Admin",
    VERIFIED: "Verified",
    MANAGER: "Manager",
    OWNER: "Owner",
    CASE_ACCESS: "Case-access link",
    QUOTE_ACCEPTANCE: "Quote acceptance",
    AGREEMENT_ACCEPTANCE: "Agreement acceptance",
    AUTHORIZATION_REVOCATION: "Authorisation revocation",
    OPEN: "Open",
    COMPLETED: "Completed",
    DECLINED: "Declined",
    CONSUMED: "Used",
    EXPIRED: "Expired",
  }
  if (known[value]) return known[value]
  return value.replaceAll("_", " ").toLowerCase().replace(/^\w/, letter => letter.toUpperCase())
}

function CopyOnceLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false)
  return <p>
    <input readOnly value={url} aria-label="Secure customer action link" />
    <button type="button" className="secondary" onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true) }}>Copy link</button>
    {copied && <span role="status"> Copied. {LOST_LINK_NOTE}</span>}
  </p>
}

function recommendedKindFromHash(): OperationalTemplateKind {
  if (typeof window === "undefined") return "SERVICE_AGREEMENT"
  return window.location.hash === "#issue-case-permission"
    ? "CASE_MANAGEMENT_PERMISSION"
    : "SERVICE_AGREEMENT"
}

function IssueActionForm({
  caseId, caseRef, businessName = "the named business", operation, extra, allowPermission = false,
  allowDevIsolated = false, recommendedKind,
}: {
  caseId: string
  caseRef: string
  businessName?: string
  operation: "create_agreement_action" | "create_revocation_action" | "create_case_access_action"
  extra?: Record<string, string>
  allowPermission?: boolean
  allowDevIsolated?: boolean
  recommendedKind?: OperationalTemplateKind
}) {
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [link, setLink] = useState<string | null>(null)
  const [kind, setKind] = useState<OperationalTemplateKind>(() => (
    recommendedKind === "CASE_MANAGEMENT_PERMISSION" || recommendedKind === "SERVICE_AGREEMENT"
      ? recommendedKind
      : recommendedKindFromHash()
  ))
  const [templateId, setTemplateId] = useState("")
  const [issuedKind, setIssuedKind] = useState<string | null>(null)
  const [actionId, setActionId] = useState<string | null>(null)
  const commandKey = useRef<string | null>(null)
  const drafts = draftTemplates(kind)
  const issuable = issuableTemplates(kind, allowDevIsolated)
  const selected = issuable.find(item => item.id === templateId) ?? issuable[0] ?? null
  const selectedRender = selected
    ? renderOperationalTemplate(selected, { caseRef, businessName, locationName: null })
    : null
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || link) return
    const form = new FormData(event.currentTarget)
    commandKey.current ||= crypto.randomUUID()
    setBusy(true); setMessage("")
    try {
      const expiresAt = new Date(String(form.get("expiresAt") || "")).toISOString()
      if (operation === "create_agreement_action") {
        if (!selected || !selectedRender) {
          setMessage("No approved operative template is available to issue.")
          commandKey.current = null
          return
        }
        const wording = `${selectedRender.title}\n${selectedRender.body}\n${selectedRender.scope}`
        if (unapprovedDraftWording(wording)) {
          setMessage("Draft templates are for owner review only and cannot be issued as customer acceptance actions.")
          commandKey.current = null
          return
        }
      }
      const payload = operation === "create_agreement_action" && selected && selectedRender ? {
        operation, caseId, kind, title: selectedRender.title, bodyText: selectedRender.body,
        scopeText: selectedRender.scope, expiresAt, templateId: selected.id, templateVersion: selected.version,
      } : operation === "create_case_access_action" ? { operation, caseId, expiresAt }
        : { operation, caseId, authorizationId: extra?.authorizationId, expiresAt }
      const response = await fetch(authEndpoint, {
        method: "POST", headers: { "content-type": "application/json", "idempotency-key": commandKey.current },
        body: JSON.stringify(payload),
      })
      const result = await response.json() as { message?: string; actionUrl?: string; id?: string; communicationId?: string }
      setMessage(result.message || "")
      if (response.ok && result.actionUrl) {
        setLink(result.actionUrl)
        setIssuedKind(kind)
        if (result.id) setActionId(result.id)
        if (result.communicationId) {
          window.location.assign(`/cases/${caseId}/communications#outbound-heading`)
          return
        }
        if (result.id) {
          const drafted = await fetch("/api/operations/communications", {
            method: "POST",
            headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
            body: JSON.stringify({ operation: "draft_authorization", caseId, actionId: result.id }),
          })
          const draftedBody = drafted.ok
            ? await drafted.json() as { id?: string }
            : null
          if (drafted.ok) {
            const draftedId = draftedBody?.id
            window.location.assign(draftedId
              ? `/cases/${caseId}/communications#communication-${draftedId}`
              : `/cases/${caseId}/communications#outbound-heading`)
            return
          }
        }
      } else if (!response.ok) commandKey.current = null
    } catch { setMessage("We couldn’t confirm the change. Reload the case before trying again.") }
    finally { setBusy(false) }
  }
  return <>
    <form className="record-form" onSubmit={submit}>
      <fieldset disabled={busy || !!link}>
        {operation === "create_agreement_action" && <>
          <p className="notice-danger">{AGREEMENT_WORDING_NOTICE}</p>
          {issuable.length === 0 ? <p className="muted">{NO_OPERATIVE_TEMPLATE_NOTICE}</p> : null}
          {allowDevIsolated && issuable.some(item => item.status === "DEV_ISOLATED_OPERATIVE") ? (
            <p className="notice">DEV isolated fixture wording is available. It is not production terms.</p>
          ) : null}
          <label>Agreement kind
            <select name="kind" required value={kind} onChange={event => {
              const next = event.target.value as OperationalTemplateKind
              setKind(next)
              setTemplateId("")
            }}>
              <option value="SERVICE_AGREEMENT">Service agreement</option>
              {allowPermission && <option value="CASE_MANAGEMENT_PERMISSION">Case-management permission</option>}
            </select>
          </label>
          {issuable.length > 0 ? (
            <label>Approved template
              <select name="templateId" required value={selected?.id ?? ""} onChange={event => setTemplateId(event.target.value)}>
                {issuable.map(item => (
                  <option key={item.id} value={item.id}>{item.version}{item.status === "DEV_ISOLATED_OPERATIVE" ? " · DEV isolated" : ""}</option>
                ))}
              </select>
            </label>
          ) : (
            <p className="muted">No approved operative template is selectable. Drafts below are for owner review only.</p>
          )}
          {drafts.map(item => {
            const rendered = renderOperationalTemplate(item, { caseRef, businessName, locationName: null })
            return (
              <details key={item.id}>
                <summary>Owner review draft · {item.version}</summary>
                <p className="muted">This draft cannot populate the issue form and cannot be issued until an owner approves this identity and version.</p>
                <p>{rendered.title}</p>
                <p className="preserve-lines">{rendered.body}</p>
                <p className="preserve-lines">{rendered.scope}</p>
              </details>
            )
          })}
          {selectedRender ? (
            <div className="notice">
              {selected?.status === "DEV_ISOLATED_OPERATIVE" ? (
                <p>DEV isolated fixture wording. This is not production terms, not Meadow wording, and not a live customer contract.</p>
              ) : null}
              <p>The server issues this approved wording. Browser edits are not used.</p>
              <p>{selectedRender.title}</p>
              <p className="preserve-lines">{selectedRender.body}</p>
              <p className="preserve-lines">{selectedRender.scope}</p>
            </div>
          ) : null}
        </>}
        <label>Link expiry<input name="expiresAt" type="datetime-local" required defaultValue={defaultExpiryIso().slice(0, 16)} /></label>
        <p className="muted">Internal security control. Maximum 7 days. Default 48 hours. This is not a customer service promise.</p>
        <button type="submit" disabled={operation === "create_agreement_action" && !selected}>
          {busy ? "Saving…" : operation === "create_agreement_action"
            ? (kind === "CASE_MANAGEMENT_PERMISSION" ? "Create case-management permission" : "Create service agreement")
            : operation === "create_case_access_action" ? "Issue customer case-access link" : "Issue revocation action"}
        </button>
      </fieldset>
      <p role="status">{message}</p>
    </form>
    {link && operation === "create_agreement_action" && issuedKind ? (
      <div className="authorization-send">
        <h4>Review and send the customer communication</h4>
        <p>The dedicated authorization request is drafted from the issued action. It does not include the one-time secret. Review the recipient, subject and preview, then approve and send. Creating the action does not contact the customer.</p>
        <p><a className="button-link" href={`/cases/${caseId}/communications#outbound-heading`}>Review and send the request email</a></p>
        {actionId ? <p className="muted">Action {actionId.slice(0, 8)} is ready. If the draft did not appear, use case communications to draft the authorization request from this action.</p> : null}
        <details>
          <summary>One-time secure link fallback</summary>
          <p className="muted">{LOST_LINK_NOTE}</p>
          <CopyOnceLink url={link} />
        </details>
      </div>
    ) : link ? <CopyOnceLink url={link} /> : null}
  </>
}

function GoogleAccessSection({ caseId, data }: { caseId: string; data: CaseAuthorization }) {
  const managed = data.track === "MANAGED"
  const qaFixture = isDesignatedManagedQaFixture(data.reference)
  const preserved = isPreservedMeadowCase(data.reference)
  const simulatedRecord = data.managerAccess ? isSimulatedEvidence(data.managerAccess.evidence) : false
  return <>
    <h4 id="google-access">Google Manager access</h4>
    {managed ? <>
      <p className="notice-danger">{MANAGER_PASSWORD_WARNING}</p>
      {data.managerAccess && <p>Current: {humanizeRecordCode(data.managerAccess.status)} · {humanizeRecordCode(data.managerAccess.accessLevel)}{simulatedRecord ? ` · ${SIMULATED_LABEL}` : ""}</p>}
      {simulatedRecord ? <p className="notice">{SIMULATED_LABEL} — this recorded Manager access is not genuine Google verification.</p> : null}
      {preserved ? <p className="muted">The Meadow DEV case is preserved. Simulated Google access is not available on this case.</p> : null}
      {qaFixture && !data.readiness.managerAccessVerified ? (
        <details open>
          <summary>{SIMULATED_LABEL} — record a case-scoped rehearsal note</summary>
          <p>This path is restricted to designated fictional fixtures ({DEV_QA_MANAGED_FIXTURES.join(", ")}) on canonical DEV Preview. It does not write genuine Google verification, does not change location-scoped Manager access, and cannot authorise another case. Meadow cannot use this path.</p>
          <CommandForm actionUrl={managerEndpoint} endpoint="command" submitLabel="Record simulated rehearsal note" payload={form => ({
            operation: "verify", caseId, caseRef: data.reference, simulated: true, accessLevel: form.get("accessLevel"), evidence: form.get("reason"), confirmed: form.get("confirmed") === "true",
            recordVersion: data.managerAccess?.recordVersion ?? 0,
          })}>
            <p>{ADMIN_RECENT_SIGN_IN_MESSAGE} This rehearsal is not genuine Google verification and does not satisfy Managed authorisation.</p>
            <label>Access level<select name="accessLevel" required><option value="MANAGER">Manager</option><option value="OWNER">Owner</option></select></label>
            <Reason label="Simulation note" />
            <label className="checkbox"><input type="checkbox" name="confirmed" value="true" required />I confirm this is a labelled DEV QA rehearsal, not a live Google check, and I am not collecting a Google password or one-time code.</label>
          </CommandForm>
        </details>
      ) : null}
      <details open={!qaFixture && !data.readiness.managerAccessVerified && data.readiness.serviceAgreementAccepted && data.readiness.caseManagementPermissionActive}>
        <summary>Record Manager access verified</summary>
        <CommandForm actionUrl={managerEndpoint} endpoint="command" submitLabel="Record Manager access" payload={form => ({
          operation: "verify", caseId, accessLevel: form.get("accessLevel"), evidence: form.get("reason"), confirmed: form.get("confirmed") === "true",
          recordVersion: data.managerAccess?.recordVersion ?? 0,
        })}>
          <p>{ADMIN_RECENT_SIGN_IN_MESSAGE} This is not accepted by the customer through an agreement checkbox.</p>
          <label>Access level<select name="accessLevel" required><option value="MANAGER">Manager</option><option value="OWNER">Owner</option></select></label>
          <Reason label="Verification evidence" />
          <label className="checkbox"><input type="checkbox" name="confirmed" value="true" required />I confirm Manager access was verified without collecting a Google password or one-time code.</label>
        </CommandForm>
      </details>
      {data.managerAccess?.status === "VERIFIED" && <details><summary>Revoke Manager access</summary>
        <CommandForm actionUrl={managerEndpoint} endpoint="command" submitLabel="Revoke Manager access" submitClass="danger" payload={form => ({
          operation: "revoke", caseId, reason: form.get("reason"), confirmed: form.get("confirmed") === "true",
          recordVersion: data.managerAccess!.recordVersion,
        })}>
          <Reason />
          <label className="checkbox"><input type="checkbox" name="confirmed" value="true" required />I confirm Manager access should be revoked.</label>
        </CommandForm>
      </details>}
    </> : <p>Case-management permission and Google Manager access apply to Managed cases only. They are not applicable on this {data.track === "GUIDED" ? "Guided" : "undecided"} case.</p>}
  </>
}

function issuedWaitingAction(data: CaseAuthorization, kind: OperationalTemplateKind) {
  const versionIds = new Set(data.agreements.filter(row => row.kind === kind).map(row => row.id))
  const matches = data.actions.filter(action =>
    action.kind === "AGREEMENT_ACCEPTANCE"
    && action.agreementVersionId
    && versionIds.has(action.agreementVersionId),
  )
  return matches.find(action => action.status === "OPEN") ?? matches[0] ?? null
}

function waitingActionState(action: CaseAuthorization["actions"][number], nowIso: string | undefined): "pending" | "expired" | "declined" | "cancelled" | "complete" {
  if (action.status === "COMPLETED") return "complete"
  if (action.status === "DECLINED") return "declined"
  if (action.status === "REVOKED") return "cancelled"
  if (action.status === "OPEN" && nowIso && Date.parse(action.expiresAt) <= Date.parse(nowIso)) return "expired"
  return "pending"
}

function WaitingIssuedAction({
  id, kind, action, nowIso,
}: {
  id: string
  kind: OperationalTemplateKind
  action: CaseAuthorization["actions"][number] | null
  nowIso?: string
}) {
  const label = kind === "CASE_MANAGEMENT_PERMISSION" ? "case-management permission" : "service agreement"
  const state = action ? waitingActionState(action, nowIso) : null
  return (
    <article id={id} className="evidence-document">
      <h4>Waiting for customer acceptance</h4>
      {action && state === "pending" ? (
        <p>A {label} action has already been issued. The customer has not accepted it yet.</p>
      ) : null}
      {action && state === "expired" ? (
        <p>This issued {label} action has expired. Revoke it below before creating a replacement.</p>
      ) : null}
      {action && state === "declined" ? <p>The customer declined this {label} action.</p> : null}
      {action && state === "cancelled" ? <p>This issued {label} action was cancelled.</p> : null}
      {action && state === "complete" ? <p>This {label} action is complete.</p> : null}
      {!action ? (
        <p>An issued {label} action is expected. The creation form stays closed so a duplicate is not issued by default.</p>
      ) : (
        <p>
          Status: {humanizeRecordCode(state === "expired" ? "EXPIRED" : action.status)}
          {" · Expires "}
          {ukDate(action.expiresAt)}
        </p>
      )}
    </article>
  )
}

export function AuthorizationPanel({
  caseId, data, scope = "case", businessName, allowDevIsolated, recommendedKind, waitingKind, nowIso,
}: {
  caseId: string
  data: CaseAuthorization
  scope?: "case" | "activation"
  businessName?: string
  allowDevIsolated?: boolean
  recommendedKind?: OperationalTemplateKind
  waitingKind?: OperationalTemplateKind
  nowIso?: string
}) {
  const isolatedTemplates = allowDevIsolated === true
  const ready = data.readiness
  const managed = data.track === "MANAGED"
  const googleFirst = managed && !ready.managerAccessVerified && ready.serviceAgreementAccepted && ready.caseManagementPermissionActive
  const waitingAction = waitingKind ? issuedWaitingAction(data, waitingKind) : null
  const waitingAnchor = waitingKind === "CASE_MANAGEMENT_PERMISSION"
    ? "waiting-case-permission"
    : waitingKind === "SERVICE_AGREEMENT"
      ? "waiting-service-agreement"
      : null
  return <section className="panel" id="agreements-permissions">
    <h3>Agreements & permissions</h3>
    <p>{AUTHORIZATION_READINESS_NOTE}</p>
    <p className="badge-row">
      <Badge tone={data.membershipStatus === "verified" ? "success" : "warning"}>Business authority · {humanizeRecordCode(data.membershipStatus)}</Badge>
      <Badge tone={ready.customerEmailVerified ? "success" : "warning"}>Verified customer email · {data.emailMasked}</Badge>
      <Badge tone={ready.serviceAgreementAccepted ? "success" : "neutral"}>Service agreement · {ready.serviceAgreementAccepted ? "accepted" : "not accepted"}</Badge>
      <Badge tone={ready.caseManagementPermissionActive ? "success" : "neutral"}>Case-management permission · {ready.caseManagementPermissionActive ? "active" : "not active"}</Badge>
      <Badge tone={ready.managerAccessVerified ? "success" : "neutral"}>Manager access · {ready.managerAccessVerified ? "verified" : "not verified"}</Badge>
      <Badge tone={ready.managedTrack ? "success" : "neutral"}>Managed track · {ready.managedTrack ? "yes" : "not applicable"}</Badge>
      <Badge tone={ready.authorizationReady ? "success" : "warning"}>Managed authorisation readiness · {ready.authorizationReady ? "ready" : "not ready"}</Badge>
    </p>
    <p className="muted">Marketing or setup consent cannot satisfy case-management permission. An approved pack is not permission.</p>
    {googleFirst ? <GoogleAccessSection caseId={caseId} data={data} /> : null}
    {data.agreements.length > 0 && <div>
      <h4>Issued agreement snapshots</h4>
      {data.agreements.map(row => <details key={row.id}>
        <summary>{humanizeRecordCode(row.kind)} · version {row.versionNumber} · {row.title}</summary>
        <p>Created {ukDate(row.createdAt)}</p>
        <p className="preserve-lines">{row.body}</p>
        <p className="preserve-lines">{row.scope}</p>
        <details>
          <summary>Audit information</summary>
          <p>Record {row.id}</p>
          <p>Kind {row.kind}</p>
          <p>Created {row.createdAt}</p>
          <p>SHA-256 {row.contentHash}</p>
        </details>
      </details>)}
    </div>}
    {data.authorizations.map(row => <article key={row.id} className="evidence-document">
      <h4>{humanizeRecordCode(row.kind)} · {humanizeRecordCode(row.status)}</h4>
      <p>Accepted {ukDate(row.acceptedAt)} · {row.acceptedEmailMasked} · {humanizeRecordCode(row.source)}</p>
      <details>
        <summary>Audit information</summary>
        <p>Record {row.id}</p>
        <p>Kind {row.kind}</p>
        <p>Status {row.status}</p>
        <p>Source {row.source}</p>
        <p>Accepted {row.acceptedAt}</p>
        {row.revokedAt ? <p>Revoked {row.revokedAt}</p> : null}
        <p>Agreement version {row.agreementVersionId}</p>
      </details>
      {row.status === "ACTIVE" && <>
        <details><summary>Issue a customer revocation action</summary>
          <IssueActionForm caseId={caseId} caseRef={data.reference} businessName={businessName} operation="create_revocation_action" extra={{ authorizationId: row.id }} allowDevIsolated={isolatedTemplates} />
        </details>
        <details><summary>Admin emergency revocation</summary>
          <CommandForm actionUrl={authEndpoint} endpoint="command" submitLabel="Revoke authorisation" submitClass="danger" payload={form => ({
            operation: "admin_revoke_authorization", caseId, authorizationId: row.id, recordVersion: row.recordVersion,
            reason: form.get("reason"), confirmed: form.get("confirmed") === "true",
          })}>
            <p>{ADMIN_RECENT_SIGN_IN_MESSAGE} This never rewrites the original customer acceptance and does not refund or cancel billing.</p>
            <Reason />
            <label className="checkbox"><input type="checkbox" name="confirmed" value="true" required />I confirm this Admin-recorded revocation.</label>
          </CommandForm>
        </details>
      </>}
    </article>)}
    <span id="issue-service-agreement" />
    <span id="issue-case-permission" />
    {waitingKind && waitingAnchor ? (
      <WaitingIssuedAction id={waitingAnchor} kind={waitingKind} action={waitingAction} nowIso={nowIso} />
    ) : null}
    <details open={Boolean(recommendedKind) && !waitingKind}>
      <summary>{managed ? "Create service agreement or case-management permission action" : "Create service agreement action"}</summary>
      <IssueActionForm caseId={caseId} caseRef={data.reference} businessName={businessName} operation="create_agreement_action" allowPermission={managed} allowDevIsolated={isolatedTemplates} recommendedKind={recommendedKind} />
    </details>
    {scope === "case" && <details><summary>Issue customer case-access link</summary>
      <p>The customer can view only an explicitly published approved pack after email OTP. This is not a long-lived login and does not allow uploads.</p>
      {data.actions.some(action => action.status === "OPEN" && action.kind === "CASE_ACCESS")
        ? <p className="muted">An open case-access action already exists. Revoke it below before issuing a new link.</p>
        : <IssueActionForm caseId={caseId} caseRef={data.reference} businessName={businessName} operation="create_case_access_action" allowDevIsolated={isolatedTemplates} />}
    </details>}
    {data.actions.filter(action => action.status === "OPEN").map(action => <details key={action.id}>
      <summary>Revoke open action {action.id.slice(0, 8)} · {humanizeRecordCode(action.kind)}</summary>
      <CommandForm actionUrl={authEndpoint} endpoint="command" submitLabel="Revoke open action" submitClass="danger" payload={form => ({
        operation: "revoke_action", caseId, actionId: action.id, reason: form.get("reason"), confirmed: form.get("confirmed") === "true",
      })}>
        <p>{LOST_LINK_NOTE}</p>
        <Reason />
        <label className="checkbox"><input type="checkbox" name="confirmed" value="true" required />I confirm this open action should be revoked.</label>
      </CommandForm>
    </details>)}
    {googleFirst ? null : <GoogleAccessSection caseId={caseId} data={data} />}
  </section>
}
