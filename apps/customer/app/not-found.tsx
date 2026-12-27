import type { Metadata } from "next"
import { StatePanel } from "@/components/portal-ui"

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: false, noarchive: true },
}

export default function NotFound() {
  return (
    <div className="portal-dashboard">
      <StatePanel
        title="Page not found"
        actions={<a className="portal-button" href="/portal">Back to your dashboard</a>}
      >
        <p>That page is not available in your Customer Portal. If you followed a link from us, open your dashboard and continue from there.</p>
        <p>If you were looking for a case, payment or document, it may have moved or the link may be out of date.</p>
      </StatePanel>
    </div>
  )
}
