"use client"

import { StatePanel } from "@/components/portal-ui"

export default function CustomerError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="portal-dashboard">
      <StatePanel
        title="We couldn’t load this page"
        actions={
          <>
            <button type="button" className="portal-button" onClick={() => reset()}>Try again</button>
            <a className="portal-button secondary" href="/portal">Back to your dashboard</a>
          </>
        }
      >
        <p>Please try again. If the problem continues, come back shortly or continue from your dashboard.</p>
      </StatePanel>
    </div>
  )
}
