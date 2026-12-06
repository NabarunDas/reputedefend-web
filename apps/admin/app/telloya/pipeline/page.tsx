import Link from "next/link"
import { commercialSetupQueueEnabled } from "@/lib/commercial/setup-queue-flag"
import { loadSetupQueue } from "@/lib/commercial/setup-queue"
import { classifyTelloyaProduct, opportunityFromReads, type OpportunityProduct } from "@/lib/commercial/telloya-opportunities"
import { enquiryFilters } from "@/lib/enquiries/model"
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

export default async function TelloyaPipelinePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireStaff()
  const raw = await searchParams
  const product = selectedProduct(raw.product)
  const page = enquiryFilters({ state: "active", q: "", filter: "all", time: raw.time, before: raw.before })
  if (!page) {
    return <section className="page">
      <PageHeader title="Sales pipeline" description="Telloya-channel enquiries, then paid customer setup." />
      <Notice tone="warning">That page link is not valid.</Notice>
      <p><Link href="/telloya/pipeline">Back to the newest enquiries</Link></p>
    </section>
  }
  const [listed, setup] = await Promise.all([
    listEnquiries(page),
    commercialSetupQueueEnabled() ? loadSetupQueue() : Promise.resolve(undefined),
  ])
  const pageRows = listed.slice(0, 50)
  const channel = pageRows.filter(row => row.source === "telloya")
  const limited = channel.slice(0, detailCap)
  const opportunities = await Promise.all(limited.map(async row => {
    const detail = await getEnquiry(row.id)
    const owned = classifyTelloyaProduct("telloya", detail.payload.product) ?? "unclassified"
    const [demo, offer] = owned === "unclassified" ? [null, null] : await Promise.all([getTelloyaDemo(row.id), getTelloyaOffer(row.id)])
    const stage = owned === "unclassified" || !demo || !offer
      ? { stage: "Product not recorded", next: "No explicit product was stored on this Telloya enquiry.", prerequisites: "Record the product on the enquiry." }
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
  const last = pageRows.at(-1)
  const next = new URLSearchParams()
  if (product !== "telloya") next.set("product", product)
  if (last && listed.length > 50) {
    next.set("time", last.createdAt)
    next.set("before", last.id)
  }
  const newest = new URLSearchParams()
  if (product !== "telloya") newest.set("product", product)

  return <section className="page">
    <PageHeader title="Sales pipeline" description="Telloya-channel enquiries, then paid customer setup." actions={<Link className="button-link" href="/enquiries/new">New enquiry</Link>} />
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
      {listed.length > 50 ? "This is one page of active enquiries. Use older enquiries for the next page." : "Showing the active enquiry list."}
      {channel.length > limited.length ? ` ${channel.length - limited.length} further Telloya enquiries on this page are listed without their demonstration and offer.` : ""}
      {setup === undefined ? " The setup queue is not enabled." : setup === null ? " The setup queue could not be read." : ""}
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
          <caption>Opportunities opened from this enquiry page.</caption>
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
      <p className="muted">Paid subscriptions that are not yet active. This follows verified payment and is separate from the pre-sale demonstration.</p>
      {setup === undefined ? <p>The setup queue is not enabled.</p> : setup === null ? <p>The setup queue could not be read.</p> : setupRows.length === 0 ? <EmptyState>No paid {product === "complete" ? "Complete" : "Telloya"} subscription is waiting for setup.</EmptyState> : (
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
    <p className="pagination">
      {page.before ? <Link href={newest.size ? `/telloya/pipeline?${newest}` : "/telloya/pipeline"}>Back to newest</Link> : null}
      {listed.length > 50 && last ? <Link href={`/telloya/pipeline?${next}`}>Older enquiries</Link> : null}
    </p>
  </section>
}
