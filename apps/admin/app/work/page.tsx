import Link from "next/link"
import { requireStaff } from "@/lib/require-staff"
import { loadTodayWork } from "@/lib/today/load"
import { todayWaitingGroups, type TodayCaseItem } from "@/lib/today/model"
import { EmptyState, PageHeader } from "../ui"
import { TodayCaseItemRow } from "../today/case-work"

export const metadata = { title: "Work queue" }

const views = ["action", "blocked", "waiting", "overdue"] as const
type WorkView = (typeof views)[number]

function selected(value: string | string[] | undefined): WorkView | null {
  const raw = Array.isArray(value) ? value[0] : value
  return views.includes(raw as WorkView) ? raw as WorkView : null
}

function overdueItems(items: TodayCaseItem[]): TodayCaseItem[] {
  return items.filter(item => item.action.overdue)
}

export default async function WorkQueuePage({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  await requireStaff()
  const model = await loadTodayWork()
  const view = selected((await searchParams).view)
  const waiting = todayWaitingGroups.flatMap(group => model.caseWork.waiting[group.id])
  const overdue = overdueItems([...model.caseWork.doNext, ...model.caseWork.blocked, ...waiting])
  const links: Array<[WorkView, string]> = [
    ["action", "Cases requiring Admin action"],
    ["blocked", "Blocked cases"],
    ["waiting", "Waiting on a customer or another party"],
    ["overdue", "Overdue actions"],
  ]
  return <section className="page">
    <PageHeader title="Work queue" description="ProfileRelaunch cases from the same ranking as the business overview. Each row opens that case." actions={<Link href="/tasks">Open tasks</Link>} />
    <nav className="section-nav" aria-label="Work lists">
      <ul>
        {links.map(([id, label]) => <li key={id}>
          <Link href={`/work?view=${id}`} aria-current={view === id ? "page" : undefined}>{label}</Link>
        </li>)}
      </ul>
    </nav>
    <ul className="section-links">
      <li><Link href="/tasks?filter=open">Open tasks</Link></li>
      <li><Link href="/tasks?filter=customer">Customer actions</Link></li>
      <li><Link href="/tasks?filter=overdue">Overdue tasks</Link></li>
      <li><Link href="/tasks?filter=admin">Admin tasks</Link></li>
    </ul>
    {!model.caseWork.complete ? <p className="notice">The open-case scan did not finish, so these lists are not shown as a ranking.</p> : <>
      {view === "action" && <CaseList title="Cases requiring Admin action" items={model.caseWork.doNext} mode="ACTIONABLE" empty="No open case is waiting on ProfileRelaunch." />}
      {view === "blocked" && <CaseList title="Blocked cases" items={model.caseWork.blocked} mode="BLOCKED" empty="No case is blocked." />}
      {view === "waiting" && <CaseList title="Waiting on a customer or another party" items={waiting} mode="WAITING" empty="Nothing is waiting on someone else." />}
      {view === "overdue" && <CaseList title="Overdue actions" items={overdue} mode="mixed" empty="No ranked case has a recorded date that has passed." />}
      {view === null && <p className="muted">Choose a list. Blocked and waiting cases open on the case, and an Admin action opens the step the case already records.</p>}
    </>}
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

function CaseList({ title, items, mode, empty }: { title: string; items: TodayCaseItem[]; mode: "ACTIONABLE" | "BLOCKED" | "WAITING" | "mixed"; empty: string }) {
  return <section className="panel">
    <h2>{title}</h2>
    {items.length === 0 ? <EmptyState>{empty}</EmptyState> : <ul className="today-case-list">
      {items.map(item => <TodayCaseItemRow key={item.row.id} item={item} mode={mode === "mixed" ? rowMode(item) : mode} />)}
    </ul>}
  </section>
}

function rowMode(item: TodayCaseItem): "ACTIONABLE" | "BLOCKED" | "WAITING" {
  if (item.action.state === "BLOCKED") return "BLOCKED"
  if (item.action.owner !== "ADMIN" || (item.action.state !== "ACTION_REQUIRED" && item.action.state !== "READY")) return "WAITING"
  return "ACTIONABLE"
}
