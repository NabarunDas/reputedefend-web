import { notFound } from "next/navigation"
import type { CustomerMessageDetail, CustomerMessageThread } from "@/lib/portal/messages/parse"
import { MessageView, MessagesView } from "../messages-view"

export const metadata = { title: "Messages visual" }

const selector = `mc-${"ab".repeat(32)}`
const at = "2026-12-04T15:00:00.000Z"
const portalContext = "a".repeat(32)

const recoverySelector = `mc-${"cd".repeat(32)}`

const thread: CustomerMessageThread = {
  selector,
  subject: "Your Telloya setup is moving forward — ABC Plumbing",
  caseReference: null,
  businessName: "ABC Plumbing",
  locationName: "Main depot",
  activityAt: at,
  state: "Message from ProfileRelaunch",
  preview: "We'll let you know when the telephone connection is ready.",
  actionStatus: null,
}

const recoveryThread: CustomerMessageThread = {
  selector: recoverySelector,
  subject: "Your submission pack is ready — PR-26-ABCDEF",
  caseReference: "PR-26-ABCDEF",
  businessName: "Harbour Bakery",
  locationName: "High Street",
  activityAt: "2026-12-03T11:00:00.000Z",
  state: "Open conversation",
  preview: "The pack for your Recovery case is ready to read.",
  actionStatus: null,
}

const detail: CustomerMessageDetail = {
  ...thread,
  complete: true,
  entries: [{
    role: "ProfileRelaunch",
    at,
    subject: thread.subject,
    body: "We'll let you know when it is time to connect the business phone. No action is needed from you right now.",
    delivery: "Delivered by email",
  }],
}

/** Development-only Messages layout. It does not read a session. */
export default async function MessagesVisualPage({
  searchParams,
}: {
  searchParams?: Promise<{ view?: string }>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const params = searchParams ? await searchParams : {}
  return (
    <>
      <p className="ty-fine">Sample for layout review. Not a customer record.</p>
      {params.view === "detail"
        ? <MessageView portalContext={portalContext} thread={detail} />
        : params.view === "empty"
          ? <MessagesView portalContext={portalContext} earlier={false} page={{ threads: [], complete: true, nextCursor: null }} />
          : <MessagesView portalContext={portalContext} earlier={false} page={{ threads: [thread, recoveryThread], complete: true, nextCursor: null }} />}
    </>
  )
}
