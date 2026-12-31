import type { Metadata } from "next"
import Link from "next/link"
import { ArrowUpRight } from "lucide-react"
import { absolutePageTitle, pageSocialMetadata } from "@/lib/brand"
import { homepageContent, howItWorksContent } from "@/lib/content"
import { telloyaManagedBusinessNumberEnabled } from "@/lib/managed-business-number"
import {
  howItWorksJourneySteps,
  howItWorksLimitationPoints,
  howItWorksSeoDescription,
  howItWorksSetup,
} from "@/lib/managed-marketing"
import styles from "./how-it-works.module.css"

const { seo, hero, journey, experience, setup, limitations, cta } = howItWorksContent
const connectionChoice = homepageContent.connectionChoice

export function generateMetadata(): Metadata {
  const description = howItWorksSeoDescription()
  return {
    title: absolutePageTitle(seo.title),
    description,
    alternates: { canonical: "/how-it-works" },
    ...pageSocialMetadata({ title: seo.title, description, path: "/how-it-works" }),
  }
}

export default function HowItWorks() {
  const managedEnabled = telloyaManagedBusinessNumberEnabled()
  const journeySteps = howItWorksJourneySteps(managedEnabled)
  const setupCopy = howItWorksSetup(managedEnabled)
  const limitationCopy = howItWorksLimitationPoints(managedEnabled)

  return (
    <div className={styles.page}>
      {/* Hero */}
      <section className={styles.hero} aria-labelledby="how-it-works-title">
        <div className={styles.heroContent}>
          <p className={styles.eyebrow}>{hero.eyebrow}</p>
          <h1 id="how-it-works-title" className={styles.heroTitle}>
            {hero.title}
          </h1>
          <p className={styles.heroLead}>{hero.lead}</p>
        </div>
      </section>

      <div className={styles.body}>
        {/* Journey Steps */}
        <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="journey-title">
          <div className={styles.sectionHeader}>
            <h2 id="journey-title" className={styles.sectionTitle}>
              A smarter way to <em>handle enquiries.</em>
            </h2>
            <p className={styles.sectionLead}>{journey.title}</p>
          </div>
          <div className={styles.journeySteps}>
            {journeySteps.map((step) => (
              <article key={step.number} className={styles.stepCard}>
                <div className={styles.stepNumber}>{step.number}</div>
                <h3 className={styles.stepTitle}>{step.title}</h3>
                <p className={styles.stepDescription}>{step.description}</p>
                <p className={styles.stepDetail}>{step.detail}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Experience */}
        <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="experience-title">
          <div className={styles.sectionHeader}>
            <p className={styles.eyebrow}>{experience.eyebrow}</p>
            <h2 id="experience-title" className={styles.sectionTitle}>
              From first ring to <em>captured enquiry.</em>
            </h2>
            <p className={styles.sectionLead}>{experience.lead}</p>
          </div>
          <div className={styles.exampleBox}>
            <p className={styles.exampleGreeting}>{experience.example.greeting}</p>
            <ul className={styles.flowList}>
              {experience.example.flow.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
            <p className={styles.exampleNote}>{experience.example.note}</p>
            <Link className={styles.exampleLink} href={experience.demoLink.href}>
              {experience.demoLink.label} <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </section>

        {managedEnabled ? (
          <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="connection-title">
            <div className={styles.sectionHeader}>
              <h2 id="connection-title" className={styles.sectionTitle}>
                {connectionChoice.title}
              </h2>
              <p className={styles.sectionLead}>{connectionChoice.lead}</p>
            </div>
            <div className={styles.setupGrid}>
              {connectionChoice.options.map((option) => (
                <article key={option.title} className={styles.setupCard}>
                  <h3>{option.title}</h3>
                  <p>{option.text}</p>
                  <p>
                    <Link className={styles.exampleLink} href={option.href}>
                      {option.cta} <ArrowUpRight size={16} aria-hidden="true" />
                    </Link>
                  </p>
                </article>
              ))}
            </div>
            <p className={styles.setupNote}>{connectionChoice.price}. {connectionChoice.note}</p>
            <p className={styles.setupNote}>
              <Link className={styles.exampleLink} href={connectionChoice.href}>
                {connectionChoice.cta} <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
              {" "}
              <Link className={styles.exampleLink} href={connectionChoice.enquireHref}>
                {connectionChoice.enquireCta} <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
            </p>
          </section>
        ) : null}

        {/* Setup */}
        <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="setup-title">
          <div className={styles.sectionHeader}>
            <p className={styles.eyebrow}>{setup.eyebrow}</p>
            <h2 id="setup-title" className={styles.sectionTitle}>
              Simple setup, <em>powerful results.</em>
            </h2>
            <p className={styles.sectionLead}>{setupCopy.lead}</p>
          </div>
          <div className={styles.setupGrid}>
            {setupCopy.steps.map((step) => (
              <article key={step.title} className={styles.setupCard}>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
              </article>
            ))}
          </div>
          <p className={styles.setupNote}>{setupCopy.note}</p>
          <p className={styles.setupNote}>
            <Link className={styles.exampleLink} href={setup.helpCentre.href}>
              {setup.helpCentre.label} <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          </p>
        </section>

        {/* Limitations */}
        <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="limitations-title">
          <div className={styles.sectionHeader}>
            <p className={styles.eyebrow}>{limitations.eyebrow}</p>
            <h2 id="limitations-title" className={styles.sectionTitle}>
              {limitations.heading} <em>{limitations.headingEmphasis}</em>
            </h2>
            <p className={styles.sectionLead}>{limitationCopy.lead}</p>
          </div>
          <div className={styles.limitationsBox}>
            <ul className={styles.limitationsList}>
              {limitationCopy.points.map((point, index) => (
                <li key={index}>{point}</li>
              ))}
            </ul>
          </div>
        </section>

        {/* CTA */}
        <div className={styles.sectionWrap}>
          <section className={styles.ctaSection} aria-labelledby="cta-title">
            <h2 id="cta-title" className={styles.ctaTitle}>{cta.title}</h2>
            <p className={styles.ctaDescription}>{cta.description}</p>
            <p className={styles.ctaReassurance}>{cta.reassurance}</p>
            <div className={styles.ctaActions}>
              <Link className={styles.ctaButton} href={cta.href}>
                {cta.cta} <ArrowUpRight size={18} aria-hidden="true" />
              </Link>
              <Link className={styles.ctaSecondary} href={cta.secondaryHref}>
                {cta.secondaryCta}
              </Link>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
