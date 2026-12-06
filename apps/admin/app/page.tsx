/**
 * Today: the operator's workbench.
 *
 * This page used to open with nineteen metric cards, a date-range control and
 * two paragraphs about temporal modes. Those are good answers to "how is the
 * business doing", which is not the question somebody has at nine in the
 * morning. The question is what to do, and the page now answers that first:
 * the open cases that need ProfileRelaunch, the ones that are stuck, the ones
 * somebody else owes us, the non-case queues that need clearing, and the
 * Guard checks today's schedule obliges us to do.
 *
 * It is not a second analysis surface. Reports still owns periods, history
 * and the full set of figures, and nothing has been removed from it. What is
 * left here of the old dashboard is a quiet snapshot at the bottom.
 *
 * There is no period control, because operational work is always current.
 * An old bookmarked range in the querystring simply has no effect rather than
 * producing an error page.
 */

import Link from "next/link"
import { ukDay } from "@/lib/admin/activity"
import { setupActionLabel } from "@/lib/commercial/setup-journey"
import { requireStaff } from "@/lib/require-staff"
import { loadTodayWork } from "@/lib/today/load"
import type { TodayWorkModel } from "@/lib/today/model"
import { TodayBlocked, TodayDoNext, TodayScanNotice, TodayWaiting } from "./today/case-work"
import {
  TodayClear,
  TodayGuardWork,
  TodayHealthStrip,
  TodayManagementSnapshot,
  TodayOperationalQueues,
  TodaySummary,
  TodayUpcoming,
} from "./today/panels"
import { commercialSetupQueueEnabled } from "@/lib/commercial/setup-queue-flag"
import { loadSetupQueue, type SetupQueueItem } from "@/lib/commercial/setup-queue"
import { loadWorkerHeartbeats, type WorkerHeartbeatRow } from "@/lib/jobs/queries"
import { BusinessOverview } from "./workspace/business-overview"
import { PageHeader } from "./ui"

export const metadata = { title: "Business overview" }

function greeting(now: Date): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Europe/London" }).format(now))
  if (hour < 12) return "Good morning"
  if (hour < 17) return "Good afternoon"
  return "Good evening"
}

/** The workbench itself, given a model. The loader stays in the page. */
export function TodayPage({ model, now, setup, workers }: { model: TodayWorkModel; now: Date; setup?: SetupQueueItem[] | null; workers?: WorkerHeartbeatRow[] | null }) {
  const telloya = (setup ?? []).filter(item => item.product === "Telloya")
  return <section className="page today-page">
    <PageHeader
      title="Business overview"
      description={<>{greeting(now)}. {ukDay(now)}. What needs attention, what to do next, what is blocked, and what is waiting.</>}
      actions={<Link className="button-link" href="/enquiries/new">New enquiry</Link>}
    />
    <TodayScanNotice caseWork={model.caseWork} />
    {model.caseWork.complete && !model.summary.clear && <>
      <TodayDoNext caseWork={model.caseWork} />
      <TodayBlocked caseWork={model.caseWork} />
      <TodayWaiting caseWork={model.caseWork} />
    </>}
    {telloya.length > 0 && <section className="panel" aria-labelledby="telloya-setup-now">
      <h2 id="telloya-setup-now">Telloya setup</h2>
      <ul className="attention-list">
        {telloya.slice(0, 6).map(item => <li key={item.subscriptionId ?? item.reference}>
          <div>
            <Link href={`/telloya/setup/${encodeURIComponent(item.reference)}`}>{item.businessName}</Link>
            <p>{item.customerName} · {setupActionLabel(item)}</p>
          </div>
          <span className="muted">{item.locations.map(location => location.locationName).filter(Boolean).join(", ") || "Location not recorded"}</span>
        </li>)}
      </ul>
      <p><Link href="/telloya/setup">Open customer setup</Link></p>
    </section>}
    {model.summary.clear && model.caseWork.complete ? <TodayClear guard={model.guard} /> : null}
    <BusinessOverview model={model} setup={setup} />
    <TodaySummary summary={model.summary} complete={model.caseWork.complete} />
    <TodayHealthStrip health={model.health} workers={workers} />
    {!model.summary.clear && <>
      <TodayOperationalQueues groups={model.operational} />
      <TodayGuardWork guard={model.guard} />
    </>}
    <TodayUpcoming upcoming={model.upcoming} />
    <TodayManagementSnapshot management={model.management} />
    <p className="today-footer muted">
      <Link href="/cases">Open the full Cases queue</Link> · <Link href="/work">Open the work queue</Link> · <Link href="/reports">Open reports</Link>
    </p>
  </section>
}

export default async function AdminHome() {
  await requireStaff()
  const now = new Date()
  const [model, setup, workers] = await Promise.all([
    loadTodayWork(now),
    commercialSetupQueueEnabled() ? loadSetupQueue() : Promise.resolve(undefined),
    loadWorkerHeartbeats(),
  ])
  return <TodayPage model={model} now={now} setup={setup} workers={workers} />
}
