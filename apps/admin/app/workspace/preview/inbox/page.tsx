import { Badge, EmptyState, Notice, PageHeader } from "../../../ui"

export const metadata = { title: "Synthetic inbox" }

export default function SyntheticInbox() {
  return <section className="page">
    <PageHeader title="Inbox" description="Synthetic conversations and correspondence. No message is sent." />
    <div className="record-tabs">
      <div className="section-nav" role="tablist" aria-label="Inbox views">
        <label><input type="radio" name="inbox-view" value="conversations" defaultChecked />Conversations</label>
        <label><input type="radio" name="inbox-view" value="unmatched" />Unmatched</label>
        <label><input type="radio" name="inbox-view" value="outgoing" />Outgoing</label>
        <label><input type="radio" name="inbox-view" value="drafts" />Drafts</label>
        <label><input type="radio" name="inbox-view" value="failed" />Failed</label>
      </div>
      <div className="inbox-board" id="conversations">
        <ul className="inbox-list">
          <li>
            <p>owner@harbour.example</p>
            <strong>Invoice question</strong>
            <span>OPEN · not the selected thread</span>
          </li>
          <li className="is-selected">
            <p>owner@citydental.example</p>
            <strong>Evidence received</strong>
            <span>OPEN · PR-2044</span>
          </li>
        </ul>
        <article className="inbox-detail">
          <p className="eyebrow">Selected conversation</p>
          <h2>Evidence received</h2>
          <p>owner@citydental.example · OPEN · case PR-2044</p>
          <p>The detail pane follows the selected conversation. The first row is not opened automatically.</p>
        </article>
      </div>
      <section className="panel" id="unmatched">
        <h2>Unmatched inbound</h2>
        <p>unknown@example.com · Please call me · not linked to a case.</p>
        <Badge tone="warning">Unmatched</Badge>
      </section>
      <section className="panel" id="outgoing">
        <h2>Outgoing correspondence</h2>
        <EmptyState>No outgoing message is in this fixture. The live inbox uses the existing reviewed and queued correspondence list.</EmptyState>
      </section>
      <section className="panel" id="drafts">
        <h2>Drafts awaiting approval</h2>
        <EmptyState>No draft is waiting in this fixture.</EmptyState>
      </section>
      <section className="panel" id="failed">
        <h2>Failed deliveries</h2>
        <Notice tone="warning">One reviewed email bounced. It is not listed again under outgoing correspondence.</Notice>
      </section>
    </div>
  </section>
}
