import { PageHeader } from "../../../ui"

export const metadata = { title: "Synthetic inbox" }

export default function SyntheticInbox() {
  return <section className="page">
    <PageHeader title="Inbox" description="Synthetic conversations and delivery. No message is sent." />
    <ul className="attention-list">
      <li><div><strong>Unmatched inbound</strong><p>One message is not linked to a customer.</p></div><span className="muted">Conversations</span></li>
      <li><div><strong>Delivery failure</strong><p>One reviewed email bounced.</p></div><span className="muted">Communications</span></li>
    </ul>
  </section>
}
