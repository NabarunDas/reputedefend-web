import Link from "next/link"
import { ukDate } from "@/lib/admin/activity"
import type { CommunicationsWorkspaceModel } from "@/lib/communications-workspace/model"
import { presentOutboundMailStatus, type DeliveryStatus } from "@/lib/communications/model"
import { trustedEmailSnapshot } from "@/lib/communications/snapshot"
import { conversationStateLabel, senderMatchLabel } from "@/lib/conversations/model"
import type { CaseDetail } from "@/lib/cases/model"
import { Badge, Notice } from "../../../ui"
import { QueueCommunicationForm, ResendDraftForm, ReviewCommunicationForm } from "../../../communications/forms"
import {
  AssignForm, AttentionForm, CloseForm, ContactRecoveryForm, DraftReplyForm, PhoneNoteForm, PromoteAttachmentForm,
} from "../../../conversations/forms"
import { AuthorizationRequestDraftForm, CaseEvidenceRequestDraftForm, CaseUpdateDraftForm, ReconcileAcceptanceForm } from "./forms"

function StoredMessage({ bodyText, bodyHtml }: { bodyText: string | null; bodyHtml: string | null }) {
  if (!bodyText) return null
  const snapshot = trustedEmailSnapshot(bodyText, bodyHtml)
  return <details>
    <summary>Message text</summary>
    {snapshot && <iframe className="email-preview-frame" title="Stored email preview" sandbox="" srcDoc={snapshot.html} />}
    <p className="email-preview-label">Plain text</p>
    <p className="preserve-lines">{snapshot?.text ?? bodyText}</p>
  </details>
}

function CaseAction({ model }: { model: CommunicationsWorkspaceModel }) {
  const action = model.caseAction
  if (action.kind === "none") return null
  return <section className="panel" aria-labelledby="communications-next-heading">
    <h2 id="communications-next-heading">Next action</h2>
    <p className="commercial-headline">{action.label}</p>
    <p>{action.description}</p>
    {action.kind === "here" && action.withheld && <Notice tone="warning">{action.withheld}</Notice>}
    {action.kind === "elsewhere" && (action.href
      ? <p><Link href={action.href}>{action.destinationLabel || "Open the next action"}</Link></p>
      : <Notice tone="danger">That next action does not have a safe destination on this site.</Notice>)}
  </section>
}

function noticeTone(notice: string): "danger" | "warning" | "info" {
  if (notice.startsWith("Communication records disagree")) return "danger"
  if (/could not be loaded|incomplete|withheld|not shown/.test(notice)) return "warning"
  return "info"
}

function roleLabel(role: "current" | "superseded" | "earlier"): string {
  if (role === "current") return "Current"
  if (role === "superseded") return "Superseded"
  return "Earlier"
}

function deliveryHeadline(lifecycle: string, delivery: string): string {
  if (delivery.startsWith("Delivered")) return "Delivered"
  if (/failed|bounce|complained|suppressed/i.test(delivery)) return "Failed"
  if (delivery.startsWith("Accepted by email provider")) return "Sent or provider accepted"
  if (lifecycle === "Queued") return "Queued"
  if (lifecycle === "Draft") return "Draft — not sent"
  if (lifecycle === "Reviewed") return "Reviewed — not sent"
  if (delivery === "Not sent") return "Not sent"
  return delivery
}

export function CommunicationsWorkspace({ caseDetail, model }: { caseDetail: CaseDetail; model: CommunicationsWorkspaceModel }) {
  const current = model.communications.find(row => row.id === model.currentCommunicationId) ?? null
  return <>
    {model.notices.map(notice => <Notice key={notice} tone={noticeTone(notice)}>{notice}</Notice>)}
    <CaseAction model={model} />
    <section className="panel" aria-labelledby="communications-situation-heading">
      <h2 id="communications-situation-heading">Contact and delivery</h2>
      <p className="commercial-headline">{model.situation}</p>
      {model.situationNote && <p>{model.situationNote}</p>}
      {model.waitingNote && <p>{model.waitingNote}</p>}
      {model.sendBlocked && <p>{model.sendBlockedReason}</p>}
    </section>

    {model.commands.draftEvidenceRequest && <section className="panel" aria-labelledby="draft-evidence-heading">
      <h2 id="draft-evidence-heading">Draft the evidence request</h2>
      <CaseEvidenceRequestDraftForm caseId={caseDetail.id} requests={model.evidenceRequests} />
    </section>}

    {model.commands.draftAuthorizationRequest && model.authorizationDraft && <section className="panel" aria-labelledby="draft-authorization-heading">
      <h2 id="draft-authorization-heading">Draft the agreement or permission request</h2>
      <p>The issued customer action has no request email of its own. Draft it here. An earlier case update is not this request.</p>
      <AuthorizationRequestDraftForm
        caseId={caseDetail.id}
        actionId={model.authorizationDraft.actionId}
        kind={model.authorizationDraft.kind}
      />
    </section>}

    {current && <section className="panel" aria-labelledby="current-message-heading">
      <h2 id="current-message-heading">Current request</h2>
      <p className="commercial-headline">{deliveryHeadline(current.lifecycle, current.delivery)}</p>
      <p>Recipient: {current.recipient}</p>
      {current.subject && <p>Subject: {current.subject}</p>}
      <StoredMessage bodyText={current.bodyText} bodyHtml={current.bodyHtml} />
      {model.commands.reviewEvidenceRequest && <>
        <h3>Review the draft</h3>
        <p className="muted">Review checks the drafted message. It does not send it.</p>
        <ReviewCommunicationForm communicationId={current.id} version={current.version} />
      </>}
      {model.commands.queueEvidenceRequest && <>
        <h3>Queue the reviewed message</h3>
        <QueueCommunicationForm communicationId={current.id} version={current.version} caseId={caseDetail.id} />
      </>}
    </section>}

    {current && model.commands.reconcileAcceptance && <section className="panel" aria-labelledby="reconcile-heading">
      <h2 id="reconcile-heading">Reconcile provider acceptance</h2>
      <ReconcileAcceptanceForm caseId={caseDetail.id} communicationId={current.id} version={current.version} />
    </section>}

    {model.recovery?.show && <section className="panel" aria-labelledby="recovery-heading">
      <h2 id="recovery-heading">Contact recovery required</h2>
      <p>The existing address cannot simply be retried.</p>
      {model.recovery.recipient && <p>Failed recipient snapshot: {model.recovery.recipient}</p>}
      {model.recovery.reason && <p>Failure: {model.recovery.reason}</p>}
      {model.recovery.verifiedEmail && <p>Verified email on the client record: {model.recovery.verifiedEmail}{model.recovery.verifiedEmailSuppressed ? " — suppressed" : ""}</p>}
      <p>{model.recovery.replacementNote}</p>
      <p className="muted">{model.recovery.limitation}</p>
      {model.recovery.clientHref && <p><Link href={model.recovery.clientHref}>Open the client record</Link> to establish and verify a different email. This page cannot type a replacement address.</p>}
      {current && model.commands.replaceDraft && <>
        <p>The replacement is a draft. It has not been sent.</p>
        <ResendDraftForm communicationId={current.id} caseId={caseDetail.id} />
      </>}
      {model.commands.createContactRecoveryTask && model.selected.kind === "open" && (
        <ContactRecoveryForm conversationId={model.selected.detail.conversation.id} version={model.selected.detail.conversation.version} />
      )}
      {model.selected.kind !== "open" && (
        <p>Open a conversation linked to this case to create the contact-recovery task. This page does not create a conversation in order to do that.</p>
      )}
    </section>}

    <section className="panel" aria-labelledby="outbound-heading">
      <h2 id="outbound-heading">Outbound communications</h2>
      {model.communications.length === 0
        ? <p className="muted">{model.notices.some(notice => /could not be loaded|incomplete|disagree/i.test(notice)) ? "No outbound rows are shown from this read." : "No outbound communications are recorded for this case."}</p>
        : model.communications.map(row => <article key={row.id} id={`communication-${row.id}`}>
          <h3>{row.purpose}{row.subject ? ` — ${row.subject}` : ""}</h3>
          <p className="commercial-headline">{deliveryHeadline(row.lifecycle, row.delivery)}</p>
          <p><Badge>{roleLabel(row.role)}</Badge> <Badge>{row.lifecycle}</Badge> <Badge tone={row.delivery.startsWith("Delivered") ? "success" : row.delivery.startsWith("Accepted") ? "warning" : /failed|bounce|complained|suppressed/i.test(row.delivery) ? "danger" : "neutral"}>{row.delivery}</Badge></p>
          {row.deliveryClarification && <p>{row.deliveryClarification}</p>}
          <p>Recipient snapshot: {row.recipient}</p>
          {row.lastError && <p className="muted">{row.lastError}</p>}
          {(row.moments.length > 0 || row.events.length > 0 || row.eventsTruncated) && <details>
            <summary>Delivery audit history</summary>
            <ul>
              {row.moments.map(moment => <li key={moment.label}>{moment.label} {ukDate(moment.at)}</li>)}
            </ul>
            {row.events.length > 0 && <ul>
              {row.events.map(event => <li key={`${event.eventType}-${event.occurredAt}`}>{event.summary} · {ukDate(event.occurredAt)}</li>)}
            </ul>}
            {row.eventsTruncated && <p className="muted">Older delivery events exist and are not shown.</p>}
          </details>}
          {(row.providerMessageId || row.id) && <details>
            <summary>Technical references</summary>
            {row.providerMessageId && <p className="muted">Provider message id: {row.providerMessageId}</p>}
            <p className="muted">Communication id: {row.id}</p>
          </details>}
          <StoredMessage bodyText={row.bodyText} bodyHtml={row.bodyHtml} />
        </article>)}
    </section>

    {model.caseUpdateAllowed && <section className="panel">
      <h2>Case update</h2>
      <CaseUpdateDraftForm caseId={caseDetail.id} />
    </section>}

    <section className="panel" aria-labelledby="conversations-heading">
      <h2 id="conversations-heading">Conversations</h2>
      <p className="muted">Only conversations linked to this case. Unmatched mail stays on the Conversations inbox. <Link href="/conversations">Open the inbox</Link>.</p>
      {model.conversations.length === 0
        ? <p className="muted">No case-linked conversations are in this read.</p>
        : <ul>{model.conversations.map(row => <li key={row.id}>
          <Link href={row.href}>{row.subject || "No subject"}</Link>
          {" — "}{row.sender || "Unknown sender"}
          {" · "}{row.stateLabel}
          {row.needsAttention ? " · Needs attention" : ""}
          {row.assignedAdminId ? " · Assigned" : " · Unassigned"}
          {row.hasAttachment ? " · Has attachment" : ""}
          <br /><span className="muted">{row.senderLabel}</span>
        </li>)}</ul>}
      {model.selected.kind === "foreign" && <p className="notice-danger" role="status">That conversation belongs to another case. Its contents are not shown.</p>}
      {model.selected.kind === "unavailable" && <p className="notice-danger" role="status">That conversation could not be loaded. It is not treated as empty.</p>}
      {model.selected.kind === "disagree" && <p className="notice-danger" role="status">That conversation is not in this case’s conversation list. Its contents are not shown.</p>}
      {model.selected.kind === "open" && <ConversationThread model={model} detail={model.selected.detail} caseId={caseDetail.id} />}
    </section>
  </>
}

function ConversationThread({
  model, detail, caseId,
}: {
  model: CommunicationsWorkspaceModel
  detail: Extract<CommunicationsWorkspaceModel["selected"], { kind: "open" }>["detail"]
  caseId: string
}) {
  const conversation = detail.conversation
  return <article>
    <h3>{conversation.subject || "Conversation"}</h3>
    <p className="muted">{conversationStateLabel(conversation.state)}.</p>
    {conversation.recipientSuppressed && <p>The linked case contact is suppressed. Create a contact recovery task instead of sending another email. A match to a verified contact does not authenticate the sender.</p>}
    {detail.entries.map(entry => <section key={entry.id}>
      <h4>{entry.kind === "PHONE_NOTE" ? "Phone note" : entry.kind === "OUTBOUND_EMAIL" ? "Outgoing reply" : "Inbound email"}</h4>
      {entry.kind === "INBOUND_EMAIL" && <p>{senderMatchLabel(entry.senderMatch || "NONE")}</p>}
      {entry.kind === "OUTBOUND_EMAIL" && <p>
        {presentOutboundMailStatus({
          lifecycle: entry.lifecycle ?? null,
          deliveryStatus: (entry.deliveryStatus as DeliveryStatus | null) ?? null,
        })}
      </p>}
      <p className="preserve-lines">{entry.bodyText || "No plain-text body."}</p>
      {!model.caseClosed && entry.lifecycle === "DRAFT" && entry.version && <ReviewCommunicationForm communicationId={entry.id} version={entry.version} />}
      {!model.caseClosed && entry.lifecycle === "REVIEWED" && !model.liveMailEnabled && <p className="muted">Queueing is closed until live customer mail is enabled. This reply has not been sent.</p>}
      {!model.caseClosed && entry.lifecycle === "REVIEWED" && model.liveMailEnabled && !conversation.recipientSuppressed && entry.version && (
        <QueueCommunicationForm communicationId={entry.id} version={entry.version} caseId={caseId} />
      )}
      {model.caseClosed && (entry.lifecycle === "DRAFT" || entry.lifecycle === "REVIEWED") && (
        <p className="muted">This case is closed or cancelled. This reply is not reviewed or queued from here.</p>
      )}
      {entry.attachments?.map(attachment => <div key={attachment.id}>
        <p className="muted">
          {attachment.filename}
          {attachment.available ? " — available after a clean scan" : " — blocked until a clean scan"}
          . Recording it for evidence follow-up does not make it accepted evidence.
        </p>
        {attachment.available && attachment.promotionState === "NONE" && (
          <PromoteAttachmentForm conversationId={conversation.id} version={conversation.version} attachmentId={attachment.id} />
        )}
        {attachment.promotionState === "RECORDED" && <p className="muted">Recorded for evidence follow-up. This is not accepted evidence.</p>}
      </div>)}
    </section>)}
    <AssignForm conversationId={conversation.id} version={conversation.version} assigned={!!conversation.assignedAdminId} />
    <CloseForm conversationId={conversation.id} version={conversation.version} state={conversation.state} />
    <AttentionForm conversationId={conversation.id} version={conversation.version} needsAttention={conversation.needsAttention} />
    <PhoneNoteForm conversationId={conversation.id} />
    {!model.caseClosed && conversation.state === "OPEN" && !conversation.recipientSuppressed && (
      <DraftReplyForm conversationId={conversation.id} version={conversation.version} />
    )}
    <details>
      <summary>Technical references</summary>
      <p className="muted">Conversation id: {conversation.id}</p>
    </details>
  </article>
}
