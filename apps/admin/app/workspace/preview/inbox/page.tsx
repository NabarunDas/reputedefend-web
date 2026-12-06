import { Badge, EmptyState, Notice, PageHeader } from "../../../ui"

export const metadata = { title: "Synthetic inbox" }

export default function SyntheticInbox() {
  return <section className="page">
    <PageHeader title="Inbox" description="Synthetic conversations and correspondence. No message is sent. Each heading is a different filter." />
    <section className="panel">
      <h2>Conversations</h2>
      <div className="table-scroll" role="region" aria-label="Synthetic conversations" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">From</th><th scope="col">Subject</th><th scope="col">State</th><th scope="col">Case</th></tr></thead>
          <tbody>
            <tr><td>owner@citydental.example</td><td>Evidence received</td><td>OPEN</td><td>PR-2044</td></tr>
            <tr><td>unknown@example.com</td><td>Please call me</td><td><Badge tone="warning">Unmatched</Badge></td><td>Not linked</td></tr>
          </tbody>
        </table>
      </div>
    </section>
    <section className="panel">
      <h2>Unmatched inbound</h2>
      <p>unknown@example.com · Please call me · not linked to a case.</p>
    </section>
    <section className="panel">
      <h2>Drafts awaiting approval</h2>
      <EmptyState>No draft is waiting in this fixture.</EmptyState>
    </section>
    <section className="panel">
      <h2>Failed deliveries</h2>
      <Notice tone="warning">One reviewed email bounced. It is not listed again under outgoing correspondence.</Notice>
    </section>
  </section>
}
