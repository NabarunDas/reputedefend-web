import { PageHeader } from "../../ui"
import { SetupQueueScreen } from "../../commercial/setup/setup-screen"

export const metadata = { title: "Customer setup" }

export default async function TelloyaSetupPage({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  const params = await searchParams
  const view = typeof params.view === "string" ? params.view : null
  return <section className="page">
    <PageHeader title="Customer setup" description="One customer at a time. Payment evidence is read from the subscription. Nothing on this list buys a number, creates a receptionist, or activates forwarding." />
    <SetupQueueScreen view={view} />
  </section>
}
