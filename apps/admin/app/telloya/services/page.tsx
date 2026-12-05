import Link from "next/link"
import { loadTelloyaOperations } from "@/lib/commercial/telloya-operational-monitor"
import { requireStaff } from "@/lib/require-staff"
import { Badge, EmptyState, Notice, PageHeader } from "../../ui"

export const metadata = { title: "Active services" }

export default async function TelloyaServicesPage() {
  await requireStaff()
  const items = await loadTelloyaOperations()
  return <section className="page">
    <PageHeader title="Active services" description="Allocated Telloya numbers by business and location. Caller names, transcripts and recordings are not shown. This is not a second customer record." />
    {items === null ? <Notice tone="warning">Active services could not be read.</Notice> : items.length === 0 ? (
      <EmptyState>No allocated Telloya numbers. Record a provider binding from customer setup after Retell and Twilio are configured manually.</EmptyState>
    ) : (
      <div className="table-scroll" role="region" aria-label="Active Telloya services" tabIndex={0}>
        <table>
          <caption>One row per allocated number. Personal call content is not included.</caption>
          <thead>
            <tr>
              <th scope="col">Business</th>
              <th scope="col">Location</th>
              <th scope="col">Number</th>
              <th scope="col">Calls received</th>
              <th scope="col">Enquiries captured</th>
              <th scope="col">Attention</th>
            </tr>
          </thead>
          <tbody>
            {items.map(item => <tr key={item.subscriptionId}>
              <td>{item.businessName}</td>
              <td>{item.locationName}</td>
              <td>{item.e164}<br /><span className="muted">{item.environment}</span></td>
              <td>{item.callsReceived}</td>
              <td>{item.enquiriesCaptured}</td>
              <td>{item.attention ? <Badge tone="warning">Needs attention</Badge> : <Badge tone="success">Quiet</Badge>}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    )}
    <p><Link href="/telloya/calls">Open call operations for notification and processing detail</Link></p>
  </section>
}
