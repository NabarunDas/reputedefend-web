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
  operativeTemplates,
  renderOperationalTemplate,
  unapprovedDraftWording,
  type OperationalTemplateKind,
} from "@/lib/authorization/operational-templates"
import { authorizationCaseUpdateFields } from "../../../../../lib/email/authorization-request"
import {
  DEV_QA_MANAGED_FIXTURES,
  SIMULATED_LABEL,
  isDesignatedManagedQaFixture,
  isPreservedMeadowCase,
  isSimulatedEvidence,
} from "@/lib/dev-qa/managed-journey"
import { CaseUpdateDraftForm } from "./communications/forms"
import { Badge } from "../../ui"
import { ADMIN_RECENT_SIGN_IN_MESSAGE } from "@/lib/admin/reauth-copy"

const authEndpoint = "/api/authorization/command"
const managerEndpoint = "/api/manager-access/command"

function CopyOnceLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false)
  return <p>
    <input readOnly value={url} aria-label="Secure customer action link" />
    <button type="button" className="secondary" onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true) }}>Copy link</button>
    {copied && <span role="status"> Copied. {LOST_LINK_NOTE}</span>}
  </p>
}

function authorizationMailDefaults(kind: string, caseRef: string) {
  return authorizationCaseUpdateFields(
    kind === "CASE_MANAGEMENT_PERMISSION" ? "CASE_MANAGEMENT_PERMISSION" : "SERVICE_AGREEMENT",
    caseRef,
  )
}

function IssueActionForm({
  caseId, caseRef, businessName = "the named business", operation, extra, allowPermission = false,
}: {
  caseId: string
  caseRef: string
  businessName?: string
  operation: "create_agreement_action" | "create_revocation_action" | "create_case_access_action"
  extra?: Record<string, string>
  allowPermission?: boolean
}) {
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [link, setLink] = useState<string | null>(null)
  const [kind, setKind] = useState<OperationalTemplateKind>("SERVICE_AGREEMENT")
  const [title, setTitle] = useState(""), [bodyText, setBodyText] = useState(""), [scopeText, setScopeText] = useState("")
  const [issuedKind, setIssuedKind] = useState<string | null>(null)
  const commandKey = useRef<string | null>(null)
  const drafts = draftTemplates(kind)
  const approved = operativeTemplates(kind)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || link) return
    const form = new FormData(event.currentTarget)
    commandKey.current ||= crypto.randomUUID()
    setBusy(true); setMessage("")
    try {
      const expiresAt = new Date(String(form.get("expiresAt") || "")).toISOString()
      const wording = `${form.get("title") || ""}\n${form.get("bodyText") || ""}\n${form.get("scopeText") || ""}`
      if (operation === "create_agreement_action" && unapprovedDraftWording(wording)) {
        setMessage("Draft templates are for owner review only and cannot be issued as customer acceptance actions.")
        commandKey.current = null
        return
      }
      const payload = operation === "create_agreement_action" ? {
        operation, caseId, kind: form.get("kind"), title: form.get("title"), bodyText: form.get("bodyText"),
        scopeText: form.get("scopeText"), expiresAt,
      } : operation === "create_case_access_action" ? { operation, caseId, expiresAt }
        : { operation, caseId, authorizationId: extra?.authorizationId, expiresAt }
      const response = await fetch(authEndpoint, {
        method: "POST", headers: { "content-type": "application/json", "idempotency-key": commandKey.current },
        body: JSON.stringify(payload),
      })
      const result = await response.json() as { message?: string; actionUrl?: string }
      setMessage(result.message || "")
      if (response.ok && result.actionUrl) {
        setLink(result.actionUrl)
        const issued = String(form.get("kind") || kind)
        setIssuedKind(issued)
        const mail = authorizationMailDefaults(issued, caseRef)
        const drafted = await fetch("/api/operations/communications", {
          method: "POST",
          headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
          body: JSON.stringify({ operation: "draft", templateKey: "CASE_UPDATE", caseId, ...mail }),
        })
        if (drafted.ok) {
          window.location.assign(`/cases/${caseId}/communications`)
          return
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
          <p className="muted">{NO_OPERATIVE_TEMPLATE_NOTICE}</p>
          <label>Agreement kind
            <select name="kind" required value={kind} onChange={event => setKind(event.target.value as OperationalTemplateKind)}>
              <option value="SERVICE_AGREEMENT">Service agreement</option>
              {allowPermission && <option value="CASE_MANAGEMENT_PERMISSION">Case-management permission</option>}
            </select>
          </label>
          {approved.length > 0 ? (
            <p className="muted">Approved operative templates: {approved.map(item => item.version).join(", ")}. The server checks identity and version before issuance.</p>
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
          <label>Title<input name="title" required minLength={1} maxLength={200} value={title} onChange={event => setTitle(event.target.value)} /></label>
          <label>Approved body text<textarea name="bodyText" required minLength={20} maxLength={50000} rows={8} value={bodyText} onChange={event => setBodyText(event.target.value)} /></label>
          <label>Scope<textarea name="scopeText" required minLength={10} maxLength={5000} rows={4} value={scopeText} onChange={event => setScopeText(event.target.value)} /></label>
        </>}
        <label>Link expiry<input name="expiresAt" type="datetime-local" required defaultValue={defaultExpiryIso().slice(0, 16)} /></label>
        <p className="muted">Internal security control. Maximum 7 days. Default 48 hours. This is not a customer service promise.</p>
        <button type="submit">{busy ? "Saving…" : operation === "create_agreement_action" ? "Create customer action" : operation === "create_case_access_action" ? "Issue customer case-access link" : "Issue revocation action"}</button>
      </fieldset>
      <p role="status">{message}</p>
    </form>
    {link && operation === "create_agreement_action" && issuedKind ? (
      <div className="authorization-send">
        <h4>Review and send the customer communication</h4>
        <p>The dedicated authorization request is drafted as a case update. It does not include the one-time secret. Open case communications to review the recipient, case, expiry and signed-in portal destination, then send.</p>
        <p><a className="button-link" href={`/cases/${caseId}/communications`}>Open case communications to review and send</a></p>
        <CaseUpdateDraftForm
          caseId={caseId}
          defaults={authorizationMailDefaults(issuedKind, caseRef)}
          submitLabel="Draft agreement or permission email"
        />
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
      {data.managerAccess && <p>Current: {data.managerAccess.status} · {data.managerAccess.accessLevel}{simulatedRecord ? ` · ${SIMULATED_LABEL}` : ""}</p>}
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

export function AuthorizationPanel({
  caseId, data, scope = "case", businessName,
}: {
  caseId: string
  data: CaseAuthorization
  scope?: "case" | "activation"
  businessName?: string
}) {
  const ready = data.readiness
  const managed = data.track === "MANAGED"
  const googleFirst = managed && !ready.managerAccessVerified && ready.serviceAgreementAccepted && ready.caseManagementPermissionActive
  return <section className="panel" id="agreements-permissions">
    <h3>Agreements & permissions</h3>
    <p>{AUTHORIZATION_READINESS_NOTE}</p>
    <p className="badge-row">
      <Badge tone={data.membershipStatus === "verified" ? "success" : "warning"}>Business authority · {data.membershipStatus}</Badge>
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
        <summary>{row.kind} · version {row.versionNumber} · {row.title}</summary>
        <p>Created {row.createdAt}</p>
        <p className="preserve-lines">{row.body}</p>
        <p className="preserve-lines">{row.scope}</p>
        <p>SHA-256 {row.contentHash}</p>
      </details>)}
    </div>}
    {data.authorizations.map(row => <article key={row.id} className="evidence-document">
      <h4>{row.kind} · {row.status}</h4>
      <p>Accepted {row.acceptedAt} · {row.acceptedEmailMasked} · source {row.source}</p>
      {row.status === "ACTIVE" && <>
        <details><summary>Issue a customer revocation action</summary>
          <IssueActionForm caseId={caseId} caseRef={data.reference} businessName={businessName} operation="create_revocation_action" extra={{ authorizationId: row.id }} />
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
    <details><summary>{managed ? "Create service agreement or case-management permission action" : "Create service agreement action"}</summary>
      <IssueActionForm caseId={caseId} caseRef={data.reference} businessName={businessName} operation="create_agreement_action" allowPermission={managed} />
    </details>
    {scope === "case" && <details><summary>Issue customer case-access link</summary>
      <p>The customer can view only an explicitly published approved pack after email OTP. This is not a long-lived login and does not allow uploads.</p>
      {data.actions.some(action => action.status === "OPEN" && action.kind === "CASE_ACCESS")
        ? <p className="muted">An open case-access action already exists. Revoke it below before issuing a new link.</p>
        : <IssueActionForm caseId={caseId} caseRef={data.reference} businessName={businessName} operation="create_case_access_action" />}
    </details>}
    {data.actions.filter(action => action.status === "OPEN").map(action => <details key={action.id}>
      <summary>Revoke open action {action.id.slice(0, 8)} · {action.kind}</summary>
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
