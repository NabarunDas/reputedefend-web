import { notFound } from "next/navigation"
import type { ConnectionLocation, ConnectionStage } from "@/lib/portal/onboarding/connection"
import { ConnectionForm } from "../../[reference]/connection/connection-form"

export const metadata = { title: "Telephone connection visual" }

function stage(value: string | undefined): ConnectionStage {
  if (value === "before_acceptance" || value === "waiting_for_telloya" || value === "confirmed" || value === "failed") return value
  return "ready"
}

function location(name: string, id: string, current: ConnectionStage, carrierName: string | null, guideOnly: boolean): ConnectionLocation {
  const released = !guideOnly && (current === "ready" || current === "confirmed" || current === "failed")
  return {
    locationId: id,
    locationName: name,
    configurationVersion: 1,
    stage: current,
    e164: released ? "+441632960441" : null,
    forwardingLabel: released && carrierName !== "giffgaff" ? "Unanswered calls" : null,
    carrierName,
    existingNumberMasked: released ? "ending 4410" : null,
    customerConfirmed: current === "confirmed",
    releaseId: released ? "a033a000-0000-4000-8000-000000000044" : null,
    withdrawn: false,
    guideShared: guideOnly,
  }
}

export default async function ConnectionVisualPage({
  searchParams,
}: {
  searchParams?: Promise<{ stage?: string; summary?: string; carrier?: string; locations?: string; guide?: string }>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const params = searchParams ? await searchParams : {}
  const current = stage(params.stage)
  const guideOnly = params.guide === "1"
  const locationId = "a033a000-0000-4000-8000-000000000024"
  const carrier = params.carrier ?? (current === "waiting_for_telloya" || current === "before_acceptance" ? null : "EE")
  const locations = [location("ABC Plumbing", locationId, current, carrier, guideOnly)]
  if (params.locations === "2") {
    locations.push(location("Dock", "a033a000-0000-4000-8000-000000000025", "waiting_for_telloya", "EE", false))
  }
  return (
    <div className="setup-centre setup-centre-wide">
      <p className="telloya-synthetic-banner">Synthetic preview. This is not a customer telephone connection.</p>
      <ConnectionForm
        reference="VC-26-W6WUPJ"
        businessName="ABC Plumbing"
        locations={locations}
        summaries={params.summary === "1" ? [{
          locationId,
          summary: "Controlled test. The caller asked about a leak. This summary is for ABC Plumbing only.",
          label: "controlled_test",
        }] : []}
      />
    </div>
  )
}
