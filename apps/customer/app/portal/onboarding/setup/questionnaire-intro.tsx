"use client"

import type { SetupPrimaryAction } from "@/lib/portal/onboarding/setup-centre"
import type { SetupAssistanceContact, SetupAssistanceView } from "@/lib/portal/onboarding/setup-assistance-model"
import { SetupAssistancePanel } from "./setup-assistance-panel"

function isExternalHelp(href: string) {
  return href.startsWith("mailto:") || href.startsWith("http://") || href.startsWith("https://")
}

/**
 * Shared questionnaire introduction for the Setup Centre.
 * Help opens the in-portal assistance panel (SETUP-03) during preactivation.
 * Suspended or submitted history routes support-route instead of a fresh setup prompt.
 */
export function QuestionnaireIntro({
  primary,
  help,
  reference,
  contact,
  assistance,
}: {
  primary: SetupPrimaryAction
  help: { label: string; href: string; note: string; contactFallbackHref?: string }
  reference: string
  contact: SetupAssistanceContact
  assistance: SetupAssistanceView | null
}) {
  const submitted = primary.label === "View your submitted answers" || primary.label === "Review your answers"
  return (
    <section className="ty-hero setup-centre-questionnaire setup-centre-next setup-centre-span" aria-labelledby="setup-questionnaire-heading">
      <div className="setup-centre-section-head">
        <h2 id="setup-questionnaire-heading">
          {submitted ? "Your submitted setup details" : "Personalise your AI receptionist"}
        </h2>
        <p className="lead">
          {submitted
            ? "You can review the answers you submitted. This does not restart setup or turn the receptionist on."
            : "Answer a few simple questions so we can tailor your receptionist to your business."}
        </p>
      </div>
      {submitted ? null : (
        <ul className="setup-centre-questionnaire-benefits">
          <li>No technical knowledge needed.</li>
          <li>Complete what you can and save your progress.</li>
          <li>We&apos;ll finalise everything together.</li>
        </ul>
      )}
      <div className="setup-centre-actions">
        {primary.kind === "deferred" ? (
          <button
            type="button"
            className="portal-button"
            disabled
            aria-disabled="true"
            title={primary.note}
          >
            {primary.label}
          </button>
        ) : primary.href ? (
          <a className="portal-button" href={primary.href}>{primary.label}</a>
        ) : null}
        {isExternalHelp(help.href) ? (
          <a className="portal-button secondary" href={help.href}>{help.label}</a>
        ) : null}
      </div>
      {submitted ? null : <p className="setup-centre-actions-note muted">{primary.note}</p>}
      {isExternalHelp(help.href) ? null : (
        <SetupAssistancePanel
          reference={reference}
          contact={contact}
          initialAssistance={assistance}
          openLabel={help.label}
        />
      )}
    </section>
  )
}
