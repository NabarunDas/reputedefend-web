import Link from "next/link"
import { caseDetailsHref, caseWorkflowHref } from "@/lib/case-journey/gate"

const sections = [
  ["overview", "Overview"],
  ["journey", "Journey"],
  ["evidence", "Evidence and documents"],
  ["payments", "Payments and agreements"],
  ["messages", "Messages"],
  ["history", "History"],
] as const

function sectionHref(caseId: string, id: (typeof sections)[number][0]): string {
  if (id === "overview") return caseDetailsHref(caseId)
  if (id === "journey") return caseWorkflowHref(caseId)
  if (id === "evidence") return `/cases/${caseId}/evidence`
  if (id === "payments") return `/cases/${caseId}/commercial`
  if (id === "messages") return `/cases/${caseId}/communications`
  return `${caseDetailsHref(caseId)}#history`
}

export function CaseSectionNav({ caseId, current }: { caseId: string; current: (typeof sections)[number][0] }) {
  return <nav className="section-nav" aria-label="Case sections">
    <ul>
      {sections.map(([id, label]) => (
        <li key={id}>
          <Link href={sectionHref(caseId, id)} aria-current={id === current ? "page" : undefined}>{label}</Link>
        </li>
      ))}
    </ul>
  </nav>
}
