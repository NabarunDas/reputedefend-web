"use client"

import type { SetupPrimaryAction } from "@/lib/portal/onboarding/setup-centre"
import type { SetupAssistanceContact, SetupAssistanceView } from "@/lib/portal/onboarding/setup-assistance-model"
import { SetupAssistancePanel } from "./setup-assistance-panel"

/**
 * Shared questionnaire introduction for the Setup Centre.
 * Help opens the in-portal assistance panel (SETUP-03).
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
  return (
    <section className="setup-centre-questionnaire" aria-labelledby="setup-questionnaire-heading">
      <div className="setup-centre-section-head">
        <h2 id="setup-questionnaire-heading">Personalise your AI receptionist</h2>
        <p className="lead">
          Answer a few simple questions so we can tailor your receptionist to your business.
        </p>
      </div>
      <ul className="setup-centre-questionnaire-benefits">
        <li>No technical knowledge needed.</li>
        <li>Complete what you can and save your progress.</li>
        <li>We&apos;ll finalise everything together.</li>
      </ul>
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
      </div>
      <p className="setup-centre-actions-note muted">{primary.note}</p>
      <SetupAssistancePanel
        reference={reference}
        contact={contact}
        initialAssistance={assistance}
        openLabel={help.label}
      />
      <p className="setup-centre-actions-note muted">{help.note}</p>
    </section>
  )
}
