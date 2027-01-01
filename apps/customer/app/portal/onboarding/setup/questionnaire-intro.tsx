"use client"

import type { SetupIntroKind, SetupPrimaryAction } from "@/lib/portal/onboarding/setup-centre"
import type { SetupAssistanceContact, SetupAssistanceView } from "@/lib/portal/onboarding/setup-assistance-model"
import { SetupAssistancePanel } from "./setup-assistance-panel"

function isExternalHelp(href: string) {
  return href.startsWith("mailto:") || href.startsWith("http://") || href.startsWith("https://")
}

function introCopy(kind: SetupIntroKind, primary: SetupPrimaryAction): {
  heading: string
  lead: string
  benefits: boolean
  note: boolean
} {
  switch (kind) {
    case "submitted":
    case "history":
      return {
        heading: "Your submitted setup details",
        lead: "You can review the answers you submitted. This does not restart setup or turn the receptionist on.",
        benefits: false,
        note: false,
      }
    case "confirmed":
      return {
        heading: "Your preferences are confirmed",
        lead: "We're preparing your receptionist using your confirmed details. It won't answer live calls until activation.",
        benefits: false,
        note: false,
      }
    case "unavailable":
      return {
        heading: "We couldn't load your setup details",
        lead: "This does not say whether answers were saved. Try again, or email Telloya support. This does not restart setup.",
        benefits: false,
        note: true,
      }
    case "review":
      return {
        heading: "Your receptionist preferences are ready",
        lead: "Review the proposed preferences. Confirming them does not turn the receptionist on or take a further payment.",
        benefits: false,
        note: true,
      }
    case "preparing":
      return {
        heading: "Preference review in progress",
        lead: primary.note,
        benefits: false,
        note: false,
      }
    default:
      return {
        heading: "Personalise your AI receptionist",
        lead: "Answer a few simple questions so we can tailor your receptionist to your business.",
        benefits: true,
        note: true,
      }
  }
}

/**
 * Shared questionnaire introduction for the Setup Centre.
 * Inviting draft copy is reserved for true not-started or resumed draft.
 * Submitted, confirmed, preparing, and review cards describe what is already saved.
 * Unavailable questionnaire reads get a retry/support card, not draft invite copy.
 * Help opens the in-portal assistance panel during draft setup only.
 */
export function QuestionnaireIntro({
  kind,
  primary,
  help,
  reference,
  contact,
  assistance,
}: {
  kind: SetupIntroKind
  primary: SetupPrimaryAction
  help: { label: string; href: string; note: string; contactFallbackHref?: string } | null
  reference: string
  contact: SetupAssistanceContact
  assistance: SetupAssistanceView | null
}) {
  const copy = introCopy(kind, primary)
  const inPortalHelp = help && !isExternalHelp(help.href)
  return (
    <section className="ty-hero setup-centre-questionnaire setup-centre-next setup-centre-span" aria-labelledby="setup-questionnaire-heading">
      <div className="setup-centre-section-head">
        <h2 id="setup-questionnaire-heading">{copy.heading}</h2>
        <p className="lead">{copy.lead}</p>
      </div>
      {copy.benefits ? (
        <ul className="setup-centre-questionnaire-benefits">
          <li>No technical knowledge needed.</li>
          <li>Complete what you can and save your progress.</li>
          <li>We&apos;ll finalise everything together.</li>
        </ul>
      ) : null}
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
        {help && isExternalHelp(help.href) ? (
          <a className="portal-button secondary" href={help.href}>{help.label}</a>
        ) : null}
      </div>
      {copy.note ? <p className="setup-centre-actions-note muted">{primary.note}</p> : null}
      {inPortalHelp ? (
        <SetupAssistancePanel
          reference={reference}
          contact={contact}
          initialAssistance={assistance}
          openLabel={help.label}
        />
      ) : null}
    </section>
  )
}
