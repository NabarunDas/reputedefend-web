import Link from "next/link"
import { requireStaff } from "@/lib/require-staff"
import { loadTodayWork } from "@/lib/today/load"
import { EmptyState, PageHeader } from "../ui"

export const metadata = { title: "Work queue" }

export default async function WorkQueuePage() {
  await requireStaff()
  const model = await loadTodayWork()
  return <section className="page">
    <PageHeader title="Work queue" description="Outstanding tasks, customer actions, blocked case work and operational exceptions. Counts are the ones Today already uses." actions={<Link href="/tasks">Open tasks</Link>} />
    <ul className="section-links">
      <li><Link href="/tasks?filter=open">Open tasks</Link></li>
      <li><Link href="/tasks?filter=customer">Customer actions</Link></li>
      <li><Link href="/tasks?filter=overdue">Overdue</Link></li>
      <li><Link href="/tasks?filter=admin">Admin actions</Link></li>
    </ul>
    {!model.caseWork.complete ? <p className="notice">Blocked and waiting cases cannot be ranked from this scan.</p> : (
      <div className="lob-grid">
        <article className="lob-card">
          <h2>Blocked cases</h2>
          <p>{model.summary.blocked === 0 ? "None reported." : `${model.summary.blocked} blocked.`}</p>
          <Link href="/">Review on the business overview</Link>
        </article>
        <article className="lob-card">
          <h2>Waiting</h2>
          <p>{model.summary.waiting === 0 ? "Nothing is waiting on someone else." : `${model.summary.waiting} waiting externally.`}</p>
          <Link href="/">Review on the business overview</Link>
        </article>
      </div>
    )}
    {model.operational.length === 0 ? <EmptyState>No operational exception queue has a count above zero.</EmptyState> : model.operational.map(group => (
      <section key={group.id} className="panel">
        <h2>{group.label}</h2>
        <ul>
          {group.queues.map(queue => <li key={queue.key}><Link href={queue.href}>{queue.label}</Link> · {queue.count}</li>)}
        </ul>
      </section>
    ))}
  </section>
}
