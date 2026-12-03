import type { SetupPrimaryAction } from "@/lib/portal/onboarding/setup-centre"

/**
 * Shared questionnaire introduction for the Setup Centre.
 * SETUP-02 wires a functional questionnaire route through primary.href.
 */
export function QuestionnaireIntro({
  primary,
  help,
}: {
  primary: SetupPrimaryAction
  help: { label: string; href: string; note: string }
}) {
  return (
    <section className="setup-centre-questionnaire" aria-labelledby="setup-questionnaire-heading">
      <div className="setup-centre-section-head">
        <h2 id="setup-questionnaire-heading">Personalise your AI receptionist</h2>
        <p className="lead">
          Answer a few simple questions about your business, and we&apos;ll personalise your AI receptionist
          around the way you work.
        </p>
      </div>
      <div className="setup-centre-questionnaire-copy">
        <p>
          No technical knowledge is needed. Complete as much as you can — or ask our setup team for help
          at any time. Incomplete answers are not a problem.
        </p>
        <p>
          We&apos;ll arrange a setup consultation to review your preferences and make sure everything is
          right for your business before your receptionist goes live.
        </p>
      </div>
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
        <a className="portal-button secondary" href={help.href}>
          {help.label}
        </a>
      </div>
      <p className="setup-centre-actions-note" role="status">
        {primary.note}
      </p>
      <p className="setup-centre-actions-note muted">{help.note}</p>
    </section>
  )
}
