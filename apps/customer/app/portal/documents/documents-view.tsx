import { ActionNeeded, ReadyForYou, SubmittedEvidence, readyCases } from "./document-sections"
import type { CustomerDocuments } from "@/lib/portal/documents/parse"
import { PageHeading, StatePanel } from "@/components/portal-ui"

export function DocumentsUnavailable() {
  return (
    <div className="documents-page">
      <StatePanel
        title="We couldn't load your documents"
        actions={<a className="portal-button secondary" href="/portal/recovery">Back to your dashboard</a>}
      >
        <p>Refresh the page and try again. If the problem continues, contact ProfileRelaunch.</p>
      </StatePanel>
    </div>
  )
}

export function DocumentsView({ documents }: { documents: CustomerDocuments }) {
  const actionNeeded = documents.needs.length > 0
  return (
    <div className="documents-page">
      <PageHeading
        title="Documents"
        lede="What is ready for you, what still needs you, and the evidence you have sent. If a file is listed under Action needed, you need to upload it. ProfileRelaunch reviews submitted files and owns the next step after that."
        status={actionNeeded ? "Action needed" : undefined}
        statusTone={actionNeeded ? "action" : "neutral"}
      />
      <ActionNeeded needs={documents.needs} />
      <ReadyForYou cases={readyCases(documents.documents)} />
      <SubmittedEvidence submissions={documents.submissions} expanded={actionNeeded} />
    </div>
  )
}
