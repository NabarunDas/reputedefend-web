import Link from "next/link"
import { ukDate } from "@/lib/admin/activity"
import { loadCommunications } from "@/lib/communications/queries"
import { communicationsSendEnabled } from "@/lib/communications/gate"
import type { DeliveryStatus } from "@/lib/communications/model"
import type { ConversationRow } from "@/lib/conversations/model"
import { loadConversation, loadConversations } from "@/lib/conversations/queries"
import { requireStaff } from "@/lib/require-staff"
import { ConversationThread } from "../conversations/thread"
import { Badge, EmptyState, Notice, PageHeader } from "../ui"

export const metadata = { title: "Inbox" }

const views = ["conversations", "unmatched", "outgoing", "drafts", "failed"] as const
type InboxView = (typeof views)[number]
const failedDelivery = new Set<DeliveryStatus>(["BOUNCED", "TRANSIENT_BOUNCE", "UNDETERMINED_BOUNCE", "COMPLAINED", "SUPPRESSED", "FAILED"])

function selected(value: string | string[] | undefined): InboxView {
  const raw = Array.isArray(value) ? value[0] : value
  return views.includes(raw as InboxView) ? raw as InboxView : "conversations"
}

const labels: Record<InboxView, string> = {
  conversations: "Conversations",
  unmatched: "Unmatched inbound",
  outgoing: "Outgoing correspondence",
  drafts: "Drafts awaiting approval",
  failed: "Failed deliveries",
}

function one(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value
  return raw && raw.trim() ? raw.trim() : null
}

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ view?: string | string[]; conversation?: string | string[] }> }) {
  await requireStaff()
  const params = await searchParams
  const view = selected(params.view)
  const requestedId = one(params.conversation)
  const conversations = view === "conversations" || view === "unmatched"
    ? await loadConversations(view === "unmatched" ? "UNMATCHED" : null)
    : null
  const communications = view === "outgoing" || view === "drafts" || view === "failed"
    ? await loadCommunications()
    : null
  const rows = (communications?.communications ?? []).filter(row => {
    if (view === "drafts") return row.lifecycle === "DRAFT"
    if (view === "failed") return row.deliveryStatus ? failedDelivery.has(row.deliveryStatus) : false
    if (view === "outgoing") return (row.lifecycle === "REVIEWED" || row.lifecycle === "QUEUED") && !(row.deliveryStatus && failedDelivery.has(row.deliveryStatus))
    return false
  })

  return <section className="page">
    <PageHeader title="Inbox" description="Conversations and reviewed correspondence." />
    <nav className="section-nav" aria-label="Inbox views">
      <ul>
        {views.map(item => <li key={item}>
          <Link href={item === "conversations" ? "/inbox" : `/inbox?view=${item}`} aria-current={item === view ? "page" : undefined}>{labels[item]}</Link>
        </li>)}
      </ul>
    </nav>
    {conversations && <>
      <Notice tone="info">{view === "unmatched" ? "Unmatched inbound only. A conversation already linked to a case is not in this list." : "All conversations the inbox read returned, including unmatched and linked threads."}</Notice>
      {conversations.conversations.length === 0 ? <EmptyState>{view === "unmatched" ? "No unmatched inbound message was returned." : "No conversation was returned."}</EmptyState> : await conversationBoard(view, conversations.conversations, requestedId)}
    </>}
    {communications && <>
      <Notice tone="info">This list stops at 50 rows. Failed deliveries are kept out of Outgoing.</Notice>
      {rows.length === 0 ? <EmptyState>No {labels[view].toLowerCase()} were in the returned communications.</EmptyState> : (
        <div className="table-scroll" role="region" aria-label={labels[view]} tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Subject</th><th scope="col">Recipient</th><th scope="col">Lifecycle</th><th scope="col">Delivery</th><th scope="col">Case</th></tr></thead>
            <tbody>{rows.map(row => <tr key={row.id}>
              <td><Link href="/communications">{row.subject || row.templateKey || "No subject"}</Link></td>
              <td>{row.recipient}</td>
              <td>{row.lifecycle || row.legacyStatus || "Not recorded"}</td>
              <td>{row.deliveryStatus || "None"}</td>
              <td>{row.caseId ? <Link href={`/cases/${row.caseId}/communications`}>{row.caseReference || "Case"}</Link> : "No case"}</td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
    </>}
  </section>
}

async function conversationBoard(view: InboxView, rows: ConversationRow[], requestedId: string | null) {
  const listed = requestedId ? rows.some(row => row.id === requestedId) : false
  const detail = listed && requestedId ? await loadConversation(requestedId) : null
  const listHref = view === "conversations" ? "/inbox" : `/inbox?view=${view}`
  const rowHref = (id: string) => view === "conversations" ? `/inbox?conversation=${id}` : `/inbox?view=${view}&conversation=${id}`
  return <div className={`inbox-board${detail ? " is-reading" : ""}`}>
    <div className="table-scroll inbox-list-pane" role="region" aria-label={labels[view]} tabIndex={0}>
      <table>
        <thead><tr><th scope="col">From</th><th scope="col">Subject</th><th scope="col">State</th><th scope="col">Case</th><th scope="col">Received</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id} className={row.id === requestedId ? "is-selected" : undefined}>
          <td>{row.sender || "Sender not recorded"}</td>
          <td><Link href={rowHref(row.id)} aria-current={row.id === requestedId ? "page" : undefined}>{row.subject || "No subject"}</Link></td>
          <td>{row.needsAttention ? <Badge tone="warning">Needs attention</Badge> : row.state}</td>
          <td>{row.caseId ? <Link href={`/cases/${row.caseId}`}>{row.caseReference || "Case"}</Link> : "Not linked"}</td>
          <td>{ukDate(row.receivedAt)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {detail ? <ConversationThread detail={detail} sendEnabled={communicationsSendEnabled()} backHref={listHref} /> : <article className="inbox-detail">
      <h2>{requestedId && listed ? "Messages unavailable" : "No conversation selected"}</h2>
      {requestedId && !listed
        ? <p>That conversation is not in this list, so its messages were not loaded.</p>
        : requestedId
          ? <p>This conversation is in the list, but its authorised messages could not be read.</p>
          : <p>Select a conversation. The thread shown here is the one you select.</p>}
      <p><Link href={listHref}>Stay on this list</Link></p>
    </article>}
  </div>
}
