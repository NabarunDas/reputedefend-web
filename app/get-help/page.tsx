import type { Metadata } from "next"
import { CaseIntakeForm } from "@/components/case-intake-form"
import { pageTitle } from "@/lib/brand"
import { parseFormalCaseService, parseSupportModelParam } from "@/lib/enquiry"
import { turnstileBrowserConfig } from "@/lib/security/turnstile"
import { socialOpenGraph, socialTwitter } from "@/lib/social-metadata"
import {
  getHelpHero,
  getHelpOutcome,
  getHelpProcess,
  getHelpSecurity,
  getHelpSeo,
} from "./content"
import styles from "./get-help.module.css"

const title = pageTitle(getHelpSeo.titlePage)
const description = getHelpSeo.description

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: "/get-help" },
  openGraph: socialOpenGraph({ title, description, path: "/get-help" }),
  twitter: socialTwitter({ title, description }),
}

export default async function GetHelpPage({
  searchParams,
}: {
  searchParams: Promise<{ service?: string | string[]; mode?: string | string[] }>
}) {
  const params = await searchParams
  const initialService = parseFormalCaseService(params.service)
  const initialSupportModel = parseSupportModelParam(params.mode)
  const turnstile = turnstileBrowserConfig("marketing")

  return (
    <div className={`${styles.page} font-sans`}>
      <section className={styles.heroBand} aria-labelledby="get-help-title">
        <div className={styles.hero}>
          <p className={styles.eyebrow}>{getHelpHero.eyebrow}</p>
          <h1 id="get-help-title">{getHelpHero.titleLines[0]}</h1>
          <p className={styles.lead}>{getHelpHero.lead}</p>
          <p className={styles.heroNote}>{getHelpHero.supportLine}</p>
        </div>
      </section>

      <div className={styles.main}>
        <div className={styles.formColumn}>
          <CaseIntakeForm
            initialService={initialService}
            initialSupportModel={initialSupportModel}
            turnstile={turnstile.enabled ? { siteKey: turnstile.siteKey } : undefined}
          />
        </div>
        <aside className={styles.aside}>
          <section className={styles.security} aria-labelledby="security-title">
            <h2 id="security-title">{getHelpSecurity.title}</h2>
            <p>{getHelpSecurity.copy}</p>
          </section>
          <section className={styles.process} aria-labelledby="next-title">
            <h2 id="next-title">{getHelpProcess.title}</h2>
            <ol>
              {getHelpProcess.steps.map((step) => (
                <li key={step.n}>
                  <span className={styles.step} aria-hidden="true">
                    {step.n}
                  </span>
                  <p>{step.title}</p>
                </li>
              ))}
            </ol>
          </section>
          <section className={styles.outcome} aria-labelledby="outcome-title">
            <h2 id="outcome-title">{getHelpOutcome.title}</h2>
            <p>{getHelpOutcome.copy}</p>
          </section>
        </aside>
      </div>
    </div>
  )
}
