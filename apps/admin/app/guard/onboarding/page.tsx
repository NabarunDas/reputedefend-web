import Link from "next/link"
import { PageHeader } from "../../ui"
import { CreateIncludedOfferForm } from "../forms"

export const metadata = { title: "Guard onboarding" }

export default function GuardOnboardingPage() {
  return <section className="page">
    <Link className="back-link" href="/guard">Back to Relaunch Guard</Link>
    <PageHeader title="Guard onboarding" description="The included 30-day offer. Eligibility still requires a restored Managed Relaunch on the same location, an accepted Managed order, and approved success evidence. The customer must choose it." />
    <section className="panel">
      <h2>Included 30-day offer</h2>
      <CreateIncludedOfferForm />
    </section>
  </section>
}
