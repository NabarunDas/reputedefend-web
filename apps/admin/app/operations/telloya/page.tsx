import Link from "next/link"
import { loadTelloyaOperations } from "@/lib/commercial/telloya-operational-monitor"
import { loadTelloyaVoiceHealth } from "@/lib/commercial/voice-health"
import { PageHeader } from "../../ui"
import { TelloyaOperationsView } from "./telloya-operations-view"
import { VoiceIntegrationHealth } from "./voice-health"

export const metadata = { title: "Telloya operations" }

export default async function TelloyaOperationsPage() {
  return <section className="page">
    <Link className="back-link" href="/commercial/setup">Back to paid setup</Link>
    <PageHeader
      title="Telloya operations"
      description="Operational customer-phone status for allocated Telloya numbers. Controlled tests are counted separately in Voice integration health. Caller names, transcripts and recordings are not shown. Live admission and activation stay closed."
    />
    <TelloyaOperationsView items={await loadTelloyaOperations()} />
    <VoiceIntegrationHealth health={await loadTelloyaVoiceHealth()} />
  </section>
}
