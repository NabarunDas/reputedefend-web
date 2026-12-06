import Link from "next/link"
import { caseCommunicationsHref } from "@/lib/communications-workspace/model"
import { ukDate } from "@/lib/admin/activity"
import { loadConversation, loadConversations } from "@/lib/conversations/queries"
import { conversationStateLabel, senderMatchLabel } from "@/lib/conversations/model"
import { inboundDisabledReason } from "@/lib/conversations/gate"
import { communicationsSendEnabled, sendDisabledReason } from "@/lib/communications/gate"
import { Badge, EmptyState, PageHeader } from "../ui"
import { ConversationThread } from "./thread"

export const metadata = { title: "Conversations" }

export default async function ConversationsPage({ searchParams }: { searchParams: Promise<{ filter?: string | string[]; conversation?: string | string[] }> }) {
  const params = await searchParams
  const filter = typeof params.filter === "string" ? params.filter : null
  const selectedId = typeof params.conversation === "string" ? params.conversation : null
  const list = await loadConversations(filter)
  const detail = selectedId ? await loadConversation(selectedId) : null
  const sendEnabled = communicationsSendEnabled()
  return <section className="page">
    <PageHeader title="Conversations" description="Inbound mail, unmatched triage, phone notes and reviewed replies. An email address is never authentication." />
    <p className="muted">{inboundDisabledReason()}</p>
    <p className="muted">{sendDisabledReason()}</p>
    <section className="panel">
      <h2>Inbox</h2>
      <p>
        <Link href="/conversations">All</Link>
        {" · "}<Link href="/conversations?filter=UNMATCHED">Unmatched</Link>
        {" · "}<Link href="/conversations?filter=OPEN">Open</Link>
        {" · "}<Link href="/conversations?filter=CLOSED">Closed</Link>
        {" · "}<Link href="/conversations?filter=NEEDS_ATTENTION">Needs attention</Link>
      </p>
      {!list.conversations.length ? <EmptyState>No conversations in this view.</EmptyState> : <div className="table-scroll" role="region" aria-label="Conversations" tabIndex={0}>
        <table>
          <thead><tr><th>Sender</th><th>Subject</th><th>State</th><th>Case</th><th>Received</th></tr></thead>
          <tbody>{list.conversations.map(row => <tr key={row.id}>
            <td>
              <Link href={`/conversations?conversation=${row.id}`}>{row.sender || "Unknown sender"}</Link><br />
              <span className="muted">{senderMatchLabel(row.senderMatch)}</span>
            </td>
            <td>
              {row.subject || "No subject"}
              {row.hasAttachment && <><br /><span className="muted">Has attachment</span></>}
            </td>
            <td>
              <Badge>{conversationStateLabel(row.state)}</Badge>
              {row.needsAttention && <><br /><Badge tone="warning">Needs attention</Badge></>}
              {row.assignedAdminId && <><br /><span className="muted">Assigned</span></>}
            </td>
            <td>
              {row.caseReference || "Not linked"}
              {caseCommunicationsHref(row.caseId || "") && <><br /><Link href={caseCommunicationsHref(row.caseId || "")!}>Open the case communications workspace</Link></>}
            </td>
            <td>{ukDate(row.receivedAt)}</td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>
    {detail && <ConversationThread detail={detail} sendEnabled={sendEnabled} />}
  </section>
}
