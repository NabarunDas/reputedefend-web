import type { SetupPrimaryAction } from "@/lib/portal/onboarding/setup-centre"

/**
 * Shared questionnaire introduction for the Setup Centre.
 * SETUP-02 wires a functional questionnaire route through primary.href.
 * Assistance remains the existing contact route until SETUP-03.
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
      <div className="setup-centre-questionnaire-help">
        <p className="setup-centre-questionnaire-help-title">Prefer a helping hand?</p>
        <p className="muted">Our team can guide you through the questions.</p>
        <a className="portal-button secondary" href={help.href}>
          {help.label}
        </a>
        <p className="setup-centre-actions-note muted">{help.note}</p>
      </div>
    </section>
  )
}
