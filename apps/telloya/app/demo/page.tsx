import type { Metadata } from "next"
import Link from "next/link"
import { ArrowUpRight } from "lucide-react"
import { TelloyaStreamPlayer } from "@/components/telloya-stream-player"
import { absolutePageTitle, pageSocialMetadata } from "@/lib/brand"
import { DEMO_DISCLOSURE, demoPageCopy } from "@/lib/demo-script"
import { telloyaManagedBusinessNumberEnabled } from "@/lib/managed-business-number"
import { DemoExperience } from "./demo-player"
import styles from "./demo.module.css"

export const metadata: Metadata = {
  title: absolutePageTitle(demoPageCopy.seo.title),
  description: demoPageCopy.seo.description,
  alternates: { canonical: "/demo" },
  ...pageSocialMetadata({
    title: demoPageCopy.seo.title,
    description: demoPageCopy.seo.description,
    path: "/demo",
  }),
}

const filmPoster = {
  src: "/demo/telloya-film-poster.webp",
  width: 1280,
  height: 720,
}

export default function DemoPage() {
  const privacyLabel = "privacy notice"
  const privacyAt = demoPageCopy.demonstrationPrivacyNote.lastIndexOf(privacyLabel)
  const privacyBefore = demoPageCopy.demonstrationPrivacyNote.slice(0, privacyAt)
  const privacyAfter = demoPageCopy.demonstrationPrivacyNote.slice(privacyAt + privacyLabel.length)
  return (
    <div className={styles.page}>
      <section className={styles.hero} aria-labelledby="demo-title">
        <div className={styles.heroCopy}>
          <p className={styles.eyebrow}>{demoPageCopy.eyebrow}</p>
          <h1 id="demo-title" className={styles.heroTitle}>
            {demoPageCopy.title}
          </h1>
          <p className={styles.heroLead}>{demoPageCopy.lead}</p>
        </div>
        <div className={styles.film}>
          <TelloyaStreamPlayer
            poster={filmPoster}
            description={demoPageCopy.filmNote}
            descriptionPlacement="after"
            emphasizePlay
            framed
          />
        </div>
        <div className={styles.heroActions}>
          <div className={styles.ctaRow}>
            <Link className={styles.primaryLink} href={demoPageCopy.enquireHref}>
              {demoPageCopy.videoEnquireCta} <ArrowUpRight size={18} aria-hidden="true" />
            </Link>
            <Link className={styles.secondaryLink} href={demoPageCopy.pricingHref}>
              {demoPageCopy.pricingCta} <ArrowUpRight size={18} aria-hidden="true" />
            </Link>
          </div>
          <p className={styles.ctaAssurance}>{demoPageCopy.ctaLead}</p>
          {telloyaManagedBusinessNumberEnabled() ? (
            <p className={styles.ctaAssurance}>{demoPageCopy.connectionNote}</p>
          ) : null}
        </div>
      </section>

      <div className={styles.body}>
        <section className={styles.walkthrough} aria-labelledby="walkthrough-title">
          <h2 id="walkthrough-title" className={styles.walkthroughTitle}>{demoPageCopy.walkthroughTitle}</h2>
          <p className={styles.walkthroughLead}>{demoPageCopy.walkthroughLead}</p>
          <p id="demo-disclosure" className={styles.disclosure} role="note">
            {DEMO_DISCLOSURE}
          </p>
          <p className={styles.fiction}>{demoPageCopy.fictionNote}</p>
          <DemoExperience />
        </section>

        <section className={styles.ctaSection} aria-labelledby="personalised-demo-title">
          <p className={styles.offerKicker}>Personalised demonstration</p>
          <h2 id="personalised-demo-title" className={styles.ctaTitle}>
            {demoPageCopy.personalisedDemoTitle}
          </h2>
          <p className={styles.invitationLead}>{demoPageCopy.personalisedDemoLead}</p>
          <p className={styles.invitationLead}>{demoPageCopy.personalisedDemoDecision}</p>
          <ol className={styles.offerSteps}>
            {demoPageCopy.personalisedDemoSteps.map((step, index) => (
              <li key={step}>
                <span>{index + 1}</span>
                {step}
              </li>
            ))}
          </ol>
          <p className={styles.reassurance}>{demoPageCopy.personalisedDemoReassurance}</p>
          <p className={styles.ctaNote}>{demoPageCopy.personalisedDemoBoundary}</p>
          <p className={styles.ctaNote}>{demoPageCopy.personalisedDemoSupport}</p>
          <p className={styles.distinction}>{demoPageCopy.personalisedDemoDistinction}</p>
          <p className={styles.distinction}>
            {privacyBefore}
            <Link href={demoPageCopy.demonstrationPrivacyHref}>{privacyLabel}</Link>
            {privacyAfter}
          </p>
          <div className={styles.ctaRow}>
            <Link className={styles.primaryLink} href={demoPageCopy.personalisedDemoHref}>
              {demoPageCopy.personalisedDemoCta} <ArrowUpRight size={18} aria-hidden="true" />
            </Link>
            <Link className={styles.secondaryLink} href={demoPageCopy.pricingHref}>
              {demoPageCopy.pricingCta} <ArrowUpRight size={18} aria-hidden="true" />
            </Link>
          </div>
        </section>
      </div>
    </div>
  )
}
