import Link from "next/link"
import { notFound } from "next/navigation"
import { setupCommandFlags } from "@/lib/commercial/setup-command-flags"
import { commercialSetupQueueEnabled } from "@/lib/commercial/setup-queue-flag"
import { resolveTelloyaSetupCustomer } from "@/lib/commercial/setup-customer-read"
import { loadSetupItem, loadSetupQueue } from "@/lib/commercial/setup-queue"
import { isSetupStage } from "@/lib/commercial/setup-journey"
import { requireStaff } from "@/lib/require-staff"
import { Notice } from "../../../ui"
import { SetupJourneyView } from "../../../commercial/setup/setup-journey-view"

export const metadata = { title: "Customer setup" }

const referencePattern = /^[A-Za-z0-9-]{4,40}$/

export default async function TelloyaSetupCustomerPage({
  params,
  searchParams,
}: {
  params: Promise<{ reference: string }>
  searchParams: Promise<{ stage?: string | string[] }>
}) {
  await requireStaff()
  const { reference } = await params
  const query = await searchParams
  if (!referencePattern.test(reference) || Array.isArray(query.stage)) notFound()
  if (!commercialSetupQueueEnabled()) {
    return <section className="page">
      <Notice tone="blocked">Customer setup is not enabled. It does not read subscriptions.</Notice>
    </section>
  }
  const items = await loadSetupQueue()
  if (items === null) {
    return <section className="page">
      <Notice tone="warning">The setup queue could not be read. This does not say whether this customer is in setup.</Notice>
    </section>
  }
  const queued = items.find(entry => entry.reference.toLowerCase() === reference.toLowerCase())
  const managed = queued ? null : await loadSetupItem(reference)
  const resolved = resolveTelloyaSetupCustomer({ queue: items, reference, managed })
  if (resolved.status === "item_unavailable") {
    return <section className="page">
      <Notice tone="warning">This service could not be read. Reload and try again.</Notice>
    </section>
  }
  if (resolved.status !== "ready") notFound()
  const item = resolved.item
  const stage = isSetupStage(query.stage) ? query.stage : null
  return <section className="page">
    <Link className="back-link" href="/telloya/setup">Back to customer setup</Link>
    <SetupJourneyView item={item} requestedStage={stage} flags={setupCommandFlags()} />
  </section>
}
