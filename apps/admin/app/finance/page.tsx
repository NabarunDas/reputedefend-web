import Link from "next/link"
import { requireStaff } from "@/lib/require-staff"
import { PageHeader } from "../ui"

export const metadata = { title: "Finance" }

const areas = [
  ["Quotes and service orders", "Draft, offer, acceptance and the service order.", "/commercial?tab=quotes"],
  ["Payment obligations", "What is owed, including upfront and success-fee work.", "/money#service-orders"],
  ["Subscriptions", "Guard subscription billing. Active is not the same as paid.", "/money#guard-subscriptions"],
  ["Receipts and invoices", "Issued invoices and receipts stay on the money record.", "/money#service-orders"],
  ["Failed payments", "Payment exceptions from the existing report.", "/reports/payment_exceptions"],
  ["Managed success fees", "Approval stays on the service order. There is no mark-paid control.", "/money#service-orders"],
  ["Refund and credit review", "Guard refund review stays on the coverage. It is not a new ledger.", "/guard#guard-businesses"],
  ["Reconciliation", "Collections, refunds and outstanding money.", "/reports"],
] as const

export default async function FinancePage() {
  await requireStaff()
  return <section className="page">
    <PageHeader title="Finance" description="Quotes, obligations, subscriptions, receipts and exceptions. Catalogue versions and service-term approval are in Administration. Stripe safeguards are unchanged." />
    <ul className="link-index">
      {areas.map(([title, detail, href]) => <li key={title}>
        <Link href={href}><strong>{title}</strong><span>{detail}</span></Link>
      </li>)}
    </ul>
  </section>
}
