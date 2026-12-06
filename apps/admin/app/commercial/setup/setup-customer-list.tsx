"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { ukDate } from "@/lib/admin/activity"
import type { SetupQueueItem } from "@/lib/commercial/setup-queue"
import { setupActionLabel } from "@/lib/commercial/setup-journey"
import {
  SETUP_QUEUE_FILTERS,
  filterSetupQueueItems,
  preferenceReviewStatusLabel,
  setupFilterLabel,
  type SetupQueueFilter,
} from "@/lib/commercial/setup-queue-shared"
import { Badge, EmptyState } from "../../ui"

function money(minor: number): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(minor / 100)
}

/**
 * One row per customer. The commands for that customer open on their own page,
 * so the queue no longer renders every form at once.
 */
export function SetupCustomerList({ items }: { items: readonly SetupQueueItem[] }) {
  const [filter, setFilter] = useState<SetupQueueFilter | "all">("all")
  const visible = useMemo(() => filterSetupQueueItems(items, filter), [items, filter])
  if (items.length === 0) return <EmptyState>No paid Telloya or Complete subscription is waiting for setup.</EmptyState>
  return <>
    <div role="group" aria-label="Setup queue filters">
      <button type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>{setupFilterLabel("all")}</button>
      {SETUP_QUEUE_FILTERS.map(value => (
        <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>
          {setupFilterLabel(value)}
        </button>
      ))}
    </div>
    {visible.length === 0 ? <EmptyState>No subscriptions match this setup filter.</EmptyState> : (
      <div className="table-scroll" role="region" aria-label="Customers in setup" tabIndex={0}>
        <table>
          <caption>Paid subscriptions whose service is not active. Open a customer to see one next action.</caption>
          <thead>
            <tr>
              <th scope="col">Business</th>
              <th scope="col">Plan</th>
              <th scope="col">Payment</th>
              <th scope="col">Preferences</th>
              <th scope="col">Next action</th>
            </tr>
          </thead>
          <tbody>
            {visible.map(item => <tr key={item.reference}>
              <td>
                <Link href={`/telloya/setup/${encodeURIComponent(item.reference)}`}>{item.businessName}</Link>
                <br />
                <span className="muted">{item.customerName}</span>
                <br />
                <Badge tone="info">{item.product}</Badge>{" "}{item.reference}
              </td>
              <td>
                {item.plan} · {money(item.monthlyPriceMinor)} a month
                <br />
                <span className="muted">{item.locations.length === 0 ? "No location selected" : item.locations.map(location => location.locationName).join(", ")}</span>
              </td>
              <td>
                <Badge tone="success">Verified initial settlement</Badge>
                <br />
                <span className="muted">{ukDate(item.paymentConfirmedAt)}</span>
              </td>
              <td>{preferenceReviewStatusLabel(item.preferenceReviewStatus)}</td>
              <td>
                <Link className="button-link" href={`/telloya/setup/${encodeURIComponent(item.reference)}`}>{setupActionLabel(item)}</Link>
              </td>
            </tr>)}
          </tbody>
        </table>
      </div>
    )}
  </>
}
