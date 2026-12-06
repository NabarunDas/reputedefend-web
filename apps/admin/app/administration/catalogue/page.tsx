import CommercialPage from "../../commercial/page"
import { PageHeader } from "../../ui"

export const metadata = { title: "Business configuration" }

export default function CatalogueAdministrationPage() {
  return <section className="page">
    <PageHeader title="Business configuration" description="Catalogue versions and future prices. Quotes a customer can accept stay in Finance. Approval, effective dates and Stripe gates are unchanged." />
    <CommercialPage searchParams={Promise.resolve({ tab: "catalogue" })} heading={false} />
  </section>
}
