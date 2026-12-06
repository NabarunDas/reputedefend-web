import Link from "next/link"
import { conversationStateLabel, senderMatchLabel, type ConversationDetail } from "@/lib/conversations/model"
import { ReviewCommunicationForm } from "../communications/forms"
import {
  AssignForm, AttentionForm, CloseForm, DraftReplyForm,
  LinkCaseForm, PhoneNoteForm, PromoteAttachmentForm, UnlinkCaseForm,
} from "./forms"

export function ConversationThread({
  detail,
  sendEnabled,
  backHref,
}: {
  detail: ConversationDetail
  sendEnabled: boolean
  backHref?: string
}) {
  const conversation = detail.conversation
  return <article className="inbox-detail">
    {backHref ? <p><Link href={backHref}>Back to the list</Link></p> : null}
    <h2>{conversation.subject || "Conversation"}</h2>
    <p className="muted">State: {conversationStateLabel(conversation.state)}. Case: {conversation.caseReference || "unlinked"}.</p>
    {conversation.recipientSuppressed && <p className="muted">The linked case contact is suppressed. Do not send another email. Contact recovery is offered on the case communications workspace only when that is the case&apos;s next action.</p>}
    <div className="table-scroll" role="region" aria-label="Conversation thread" tabIndex={0}>
      {detail.entries.map(entry => <article key={entry.id}>
        <h3>{entry.kind === "PHONE_NOTE" ? "Phone note" : entry.kind === "OUTBOUND_EMAIL" ? "Outgoing email" : "Inbound email"}</h3>
        <p className="muted">{entry.subject}</p>
        {entry.kind === "INBOUND_EMAIL" && <p className="muted">{senderMatchLabel(entry.senderMatch || "NONE")}</p>}
        {entry.loopClass && entry.loopClass !== "NONE" && <p className="muted">Classified as a loop or automated message. No automatic reply was sent.</p>}
        <p>{entry.bodyText || "No plain-text body."}</p>
        {entry.lifecycle && <p className="muted">Lifecycle {entry.lifecycle}{entry.deliveryStatus ? ` · ${entry.deliveryStatus}` : ""}</p>}
        {entry.lifecycle === "DRAFT" && entry.version && <ReviewCommunicationForm communicationId={entry.id} version={entry.version} />}
        {entry.lifecycle === "REVIEWED" && !sendEnabled && <p className="muted">Queueing is closed until live customer mail is enabled.</p>}
        {entry.attachments?.map(attachment => <div key={attachment.id}>
          <p className="muted">
            {attachment.filename}
            {attachment.available ? " — available after a clean scan" : " — blocked until a clean scan"}
          </p>
          {attachment.available && attachment.promotionState === "NONE" && conversation.caseId && (
            <PromoteAttachmentForm conversationId={conversation.id} version={conversation.version} attachmentId={attachment.id} />
          )}
        </div>)}
      </article>)}
    </div>
    {conversation.state === "UNMATCHED" && <LinkCaseForm conversationId={conversation.id} version={conversation.version} />}
    {conversation.state !== "UNMATCHED" && <UnlinkCaseForm conversationId={conversation.id} version={conversation.version} />}
    <AssignForm conversationId={conversation.id} version={conversation.version} assigned={!!conversation.assignedAdminId} />
    <CloseForm conversationId={conversation.id} version={conversation.version} state={conversation.state} />
    <AttentionForm conversationId={conversation.id} version={conversation.version} needsAttention={conversation.needsAttention} />
    <PhoneNoteForm conversationId={conversation.id} />
    {conversation.state === "OPEN" && <DraftReplyForm conversationId={conversation.id} version={conversation.version} />}
  </article>
}
