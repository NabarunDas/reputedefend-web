import Link from "next/link"

const sections = [
  ["overview", "Overview", ""],
  ["journey", "Journey", "/journey"],
  ["evidence", "Evidence and documents", "/evidence"],
  ["payments", "Payments and agreements", "/commercial"],
  ["messages", "Messages", "/communications"],
  ["history", "History", "#history"],
] as const

export function CaseSectionNav({ caseId, current }: { caseId: string; current: (typeof sections)[number][0] }) {
  return <nav className="section-nav" aria-label="Case sections">
    <ul>
      {sections.map(([id, label, suffix]) => {
        const href = `/cases/${caseId}${suffix}`
        return <li key={id}><Link href={href} aria-current={id === current ? "page" : undefined}>{label}</Link></li>
      })}
    </ul>
  </nav>
}
