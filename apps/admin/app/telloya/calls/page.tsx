import Link from "next/link"
import { loadTelloyaOperations } from "@/lib/commercial/telloya-operational-monitor"
import { requireStaff } from "@/lib/require-staff"
import { PageHeader } from "../../ui"
import { TelloyaOperationsView } from "../../operations/telloya/telloya-operations-view"

export const metadata = { title: "Call operations" }

export default async function TelloyaCallsPage() {
  await requireStaff()
  const items = await loadTelloyaOperations()
  return <section className="page">
    <Link className="back-link" href="/telloya">Back to Telloya</Link>
    <PageHeader title="Call operations" description="Diagnostics for allocated numbers. Caller names, transcripts and recordings are not shown." />
    <TelloyaOperationsView items={items} />
  </section>
}
