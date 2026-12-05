import { PageHeader } from "../../../ui"

export const metadata = { title: "Synthetic finance" }

const rows = [
  ["Quotes and service orders", "2 offered, 1 accepted"],
  ["Payment obligations", "1 outstanding"],
  ["Subscriptions", "16 Guard subscriptions, none marked paid here"],
  ["Failed payments", "1 exception"],
  ["Refund review", "None waiting"],
]

export default function SyntheticFinance() {
  return <section className="page">
    <PageHeader title="Finance" description="Synthetic financial work. No Stripe call is made from this preview." />
    <ul className="link-index">
      {rows.map(([title, detail]) => <li key={title}><span><strong>{title}</strong><span>{detail}</span></span></li>)}
    </ul>
  </section>
}
