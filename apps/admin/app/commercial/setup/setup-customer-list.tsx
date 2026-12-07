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
    <label>
      Show
      <select aria-label="Setup queue filter" value={filter} onChange={event => setFilter(event.target.value as SetupQueueFilter | "all")}>
        <option value="all">{setupFilterLabel("all")}</option>
        {SETUP_QUEUE_FILTERS.map(value => (
          <option key={value} value={value}>{setupFilterLabel(value)}</option>
        ))}
      </select>
    </label>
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
                {item.locations.length === 0 ? <span className="muted">No location selected</span> : (() => {
                  const names = item.locations
                    .map(location => location.locationName.trim())
                    .filter(name => name.toLowerCase() !== item.businessName.trim().toLowerCase())
                  return names.length === 0 ? null : <span className="muted">{names.join(", ")}</span>
                })()}
              </td>
              <td>
                <Badge tone="success">Payment verified</Badge>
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
