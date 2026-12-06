import Link from "next/link"
import { commercialSetupQueueEnabled } from "@/lib/commercial/setup-queue-flag"
import { loadSetupQueue } from "@/lib/commercial/setup-queue"
import { classifyTelloyaProduct, opportunityFromReads, type OpportunityProduct } from "@/lib/commercial/telloya-opportunities"
import { getEnquiry, getTelloyaDemo, getTelloyaOffer, listEnquiries } from "@/lib/enquiries/queries"
import { requireStaff } from "@/lib/require-staff"
import { Badge, EmptyState, Notice, PageHeader } from "../../ui"

export const metadata = { title: "Sales pipeline" }

const filters = ["telloya", "complete", "unclassified"] as const
const detailCap = 12

function selectedProduct(value: string | string[] | undefined): OpportunityProduct {
  const raw = Array.isArray(value) ? value[0] : value
  return raw === "complete" || raw === "unclassified" ? raw : "telloya"
}

export default async function TelloyaPipelinePage({ searchParams }: { searchParams: Promise<{ product?: string | string[] }> }) {
  await requireStaff()
  const product = selectedProduct((await searchParams).product)
  const [listed, setup] = await Promise.all([
    listEnquiries({ state: "active", q: "", time: null, before: null, filter: "all" }),
    commercialSetupQueueEnabled() ? loadSetupQueue() : Promise.resolve(undefined),
  ])
  const channel = listed.filter(row => row.source === "telloya")
  const limited = channel.slice(0, detailCap)
  const opportunities = await Promise.all(limited.map(async row => {
    const detail = await getEnquiry(row.id)
    const owned = classifyTelloyaProduct("telloya", detail.payload.product) ?? "unclassified"
    const [demo, offer] = owned === "unclassified" ? [null, null] : await Promise.all([getTelloyaDemo(row.id), getTelloyaOffer(row.id)])
    const stage = owned === "unclassified" || !demo || !offer
      ? { stage: "Product not recorded", next: "The enquiry is from the Telloya channel, and no explicit product was stored.", prerequisites: "Record the product on the enquiry. A business name is not a product." }
      : opportunityFromReads({
          product: owned,
          snapshot: {
            source: "telloya",
            requestIntent: detail.payload.requestIntent,
            planTier: detail.payload.planTier,
            assigned: detail.assigned,
            nextAction: detail.nextAction,
            nextActionAt: detail.nextActionAt,
          },
          demo: demo.availability,
          demoStatus: demo.availability === "ready" ? demo.status : undefined,
          offer: offer.availability,
          offerDetail: offer.availability === "ready" ? offer : undefined,
        })
    return {
      id: row.id,
      business: row.business || "Business name not recorded",
      reference: row.enquiryRef || row.id.slice(0, 8),
      product: owned ?? "unclassified",
      stage: stage.stage,
      next: stage.next,
      prerequisites: stage.prerequisites,
      href: `/enquiries/${row.id}`,
    }
  }))
  const visible = opportunities.filter(row => row.product === product)
  const setupRows = (setup ?? []).filter(item => (product === "telloya" ? item.product === "Telloya" : product === "complete" ? item.product === "Complete" : false))

  return <section className="page">
    <PageHeader title="Sales pipeline" description="Telloya-channel enquiries, then the paid setup queue. Product comes from the stored product field. A business name is not a product. The pre-sale demonstration is not the setup consultation." />
    <nav className="section-nav" aria-label="Product">
      <ul>
        {filters.map(item => <li key={item}>
          <Link href={item === "telloya" ? "/telloya/pipeline" : `/telloya/pipeline?product=${item}`} aria-current={item === product ? "page" : undefined}>
            {item === "telloya" ? "Telloya" : item === "complete" ? "Complete" : "Unclassified"}
          </Link>
        </li>)}
      </ul>
    </nav>
    <Notice tone="info">
      {listed.length >= 51
        ? "The enquiry list returned a full page. Older enquiries are not included, so these rows are not a sales total."
        : "These rows are the current enquiry page, not a complete sales total."}
      {channel.length > limited.length ? ` ${channel.length - limited.length} further Telloya-channel enquiries on this page were not opened.` : ""}
      {setup === undefined ? " The paid setup queue is not enabled." : setup === null ? " The paid setup queue could not be read." : ""}
    </Notice>
    {visible.length === 0 ? (
      <EmptyState>
        {product === "unclassified"
          ? "No Telloya-channel enquiry on this page is missing an explicit product."
          : product === "complete"
            ? "No Complete enquiry is on this page of the Telloya channel."
            : "No Telloya enquiry is on this page. Unclassified enquiries stay on their own filter and are not counted here."}
      </EmptyState>
    ) : (
      <div className="table-scroll" role="region" aria-label="Telloya opportunities" tabIndex={0}>
        <table>
          <caption>Opportunities opened from this enquiry page. This caption is not a business total.</caption>
          <thead>
            <tr>
              <th scope="col">Business</th>
              <th scope="col">Reference</th>
              <th scope="col">Commercial stage</th>
              <th scope="col">Next action</th>
              <th scope="col">Outstanding</th>
            </tr>
          </thead>
          <tbody>
            {visible.map(row => <tr key={row.id}>
              <td>{row.business}</td>
              <td><Link href={row.href}>{row.reference}</Link></td>
              <td>{row.product === "unclassified" ? <Badge tone="warning">{row.stage}</Badge> : row.stage}</td>
              <td>{row.next}</td>
              <td>{row.prerequisites}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    )}
    <section className="panel">
      <h2>Customer setup</h2>
      <p className="muted">Paid subscriptions that are not yet active. This follows verified payment. It is not the pre-sale demonstration, and it is not a revenue total.</p>
      {setup === undefined ? <p>The setup queue is not enabled, so no subscription was read.</p> : setup === null ? <p>The setup queue could not be read. That is not zero subscriptions.</p> : setupRows.length === 0 ? <EmptyState>No paid {product === "complete" ? "Complete" : "Telloya"} subscription is waiting for setup.</EmptyState> : (
        <div className="table-scroll" role="region" aria-label="Paid setup" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Business</th><th scope="col">Reference</th><th scope="col">Stage</th><th scope="col">Next action</th></tr></thead>
            <tbody>{setupRows.map(item => <tr key={item.subscriptionId ?? item.reference}>
              <td>{item.businessName}</td>
              <td><Link href={`/telloya/setup/${encodeURIComponent(item.reference)}`}>{item.reference}</Link></td>
              <td>Customer setup</td>
              <td>{item.nextAction}</td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
    </section>
  </section>
}
