import Link from "next/link"
import { ukDate } from "@/lib/admin/activity"
import { loadGuard } from "@/lib/guard/queries"
import { requestProgressLabel } from "@/lib/guard/model"
import { Badge, EmptyState, PageHeader } from "../../ui"
import { CreateDirectCoverageForm, IdentifyLocationForm, MappingActionForm } from "../forms"

export const metadata = { title: "Guard enquiries" }

export default async function GuardEnquiriesPage() {
  const guard = await loadGuard()
  return <section className="page">
    <Link className="back-link" href="/guard">Back to Relaunch Guard</Link>
    <PageHeader title="Guard enquiries" description="Monitoring requests and location identification. A requested count is not coverage, and identifying a location does not activate monitoring." />
    {!guard.requests.length ? <EmptyState>No monitoring requests.</EmptyState> : guard.requests.map(request => <article key={request.id} className="panel stack">
      <h2>{request.businessName} · {request.locationName}</h2>
      <p>{request.customerName}. Intake status {request.status}.</p>
      <p><Badge tone={request.stillRequired ? "warning" : "success"}>{requestProgressLabel(request)}</Badge></p>
      <p className="muted">Received {ukDate(request.createdAt)}. <Link href={`/records/client/${request.customerId}`}>Customer record</Link></p>
      {request.mappings.map(mapping => <div key={mapping.id}>
        <p>{mapping.locationName || mapping.locationId} · {mapping.source} · {mapping.status}</p>
        {mapping.source !== "INTAKE_PRIMARY" && <MappingActionForm mappingId={mapping.id} version={mapping.version} operation="remove_location" label="Remove identified location" />}
        {mapping.status === "IDENTIFIED" && <MappingActionForm mappingId={mapping.id} version={mapping.version} operation="mark_mapping_ready" label="Mark ready for onboarding" />}
        <CreateDirectCoverageForm
          mappingId={mapping.id}
          orders={guard.guardOrders.filter(order => order.locationId === mapping.locationId)}
        />
      </div>)}
      <IdentifyLocationForm
        monitoringRequestId={request.id}
        locations={guard.locations.filter(location => location.businessId === request.businessId && !request.mappings.some(mapping => mapping.locationId === location.id))}
      />
    </article>)}
  </section>
}
