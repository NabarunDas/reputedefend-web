import Link from "next/link"
import { requireStaff } from "@/lib/require-staff"
import { PageHeader } from "../ui"

export const metadata = { title: "Inbox" }

const views = [
  ["Conversations", "Inbound mail, phone notes and replies linked to a customer.", "/conversations"],
  ["Unmatched inbound", "Messages that are not yet linked to a customer or case.", "/conversations?filter=UNMATCHED"],
  ["Needs attention", "Conversations marked for an operator.", "/conversations?filter=NEEDS_ATTENTION"],
  ["Outgoing messages", "Reviewed outbound email and delivery.", "/communications"],
  ["Drafts awaiting approval", "Drafts are created on the communications record, then reviewed before anything is queued.", "/communications"],
  ["Delivery failures", "Bounces, complaints and failed sends are on the communications list.", "/communications"],
] as const

export default async function InboxPage() {
  await requireStaff()
  return <section className="page">
    <PageHeader title="Inbox" description="Conversations and reviewed communications. Case messages stay on the case. Template approval is unchanged, and this page does not send mail by itself." />
    <ul className="link-index">
      {views.map(([title, detail, href]) => <li key={title}>
        <Link href={href}><strong>{title}</strong><span>{detail}</span></Link>
      </li>)}
    </ul>
  </section>
}
