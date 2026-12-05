import Link from "next/link"
import { notFound } from "next/navigation"
import { loadCaseFlows, requiredCase } from "@/lib/case-flow/load"
import { filters } from "@/lib/cases/model"
import { casePage } from "@/lib/cases/pagination"
import { listCases } from "@/lib/cases/queries"
import { requireStaff } from "@/lib/require-staff"
import { EmptyState, PageHeader } from "../../ui"
import { CaseQueue, type CaseQueueEntry } from "../../cases/queue"

export const metadata = { title: "Completed cases" }

export default async function CompletedCasesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireStaff()
  const raw = await searchParams
  const f = filters({ ...raw, filter: "closed" })
  if (!f) notFound()
  const { rows, next } = casePage(await listCases(f))
  const flows = rows.length > 0 ? await loadCaseFlows(rows.map(row => row.id)) : new Map()
  const entries: CaseQueueEntry[] = rows.map(row => ({ row, flow: requiredCase(flows, row.id) }))
  return <section className="page">
    <PageHeader title="Completed cases" description="Closed Guided and Managed cases. The queue order is unchanged. A case still opens in the same case workspace." actions={<Link href="/cases">Active cases</Link>} />
    {entries.length === 0 ? <EmptyState>No completed cases are on this page.</EmptyState> : <CaseQueue entries={entries} />}
    {next ? <p className="pagination"><Link href={`/recovery/completed?${new URLSearchParams({ filter: "closed", time: next.time, before: next.before })}`}>Next page</Link></p> : null}
  </section>
}
