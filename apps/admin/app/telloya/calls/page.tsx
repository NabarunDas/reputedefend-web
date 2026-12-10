import Link from "next/link"
import { loadTelloyaOperations } from "@/lib/commercial/telloya-operational-monitor"
import { loadTelloyaVoiceHealth } from "@/lib/commercial/voice-health"
import { requireStaff } from "@/lib/require-staff"
import { PageHeader } from "../../ui"
import { TelloyaOperationsView } from "../../operations/telloya/telloya-operations-view"
import { VoiceIntegrationHealth } from "../../operations/telloya/voice-health"

export const metadata = { title: "Call operations" }

export default async function TelloyaCallsPage() {
  await requireStaff()
  const [items, health] = await Promise.all([loadTelloyaOperations(), loadTelloyaVoiceHealth()])
  return <section className="page">
    <Link className="back-link" href="/telloya">Back to Telloya</Link>
    <PageHeader title="Call operations" description="Operational customer-phone calls and enquiries on allocated numbers. Controlled tests are counted separately in Voice integration health. Caller names, transcripts and recordings are not shown." />
    <TelloyaOperationsView items={items} />
    <VoiceIntegrationHealth health={health} />
  </section>
}
