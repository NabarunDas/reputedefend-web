import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { absolutePageTitle, pageSocialMetadata } from "@/lib/brand"
import { businessNumberOverview as copy } from "@/lib/business-number-overview"
import { isSitePublic } from "@/lib/config"
import { telloyaManagedBusinessNumberEnabled } from "@/lib/managed-business-number"
import { businessNumberRobots } from "@/lib/managed-marketing"
import styles from "./business-number.module.css"

export function generateMetadata(): Metadata {
  const description = copy.seo.description
  return {
    title: absolutePageTitle(copy.seo.title),
    description,
    alternates: { canonical: "/business-number" },
    ...pageSocialMetadata({ title: copy.seo.title, description, path: "/business-number" }),
    robots: businessNumberRobots(telloyaManagedBusinessNumberEnabled(), isSitePublic()),
  }
}

export default function BusinessNumberPage() {
  if (!telloyaManagedBusinessNumberEnabled()) notFound()

  return (
    <div className={styles.page}>
      <section className={styles.hero} aria-labelledby="business-number-title">
        <div className={styles.heroInner}>
          <p className={styles.eyebrow}>{copy.hero.eyebrow}</p>
          <h1 id="business-number-title" className={styles.heroTitle}>{copy.hero.title}</h1>
          <p className={styles.heroLead}>{copy.hero.lead}</p>
          <p className={styles.price}>{copy.hero.price}</p>
          <div className={styles.actions}>
            <Link href={copy.hero.href} className={styles.primary}>{copy.hero.cta}</Link>
            <Link href="/pricing" className={styles.secondary}>View pricing</Link>
          </div>
          <p className={styles.heroNote}>{copy.hero.note}</p>
        </div>
      </section>

      <div className={styles.body}>
        <section className={styles.section} aria-labelledby="cases-title">
          <h2 id="cases-title">{copy.cases.title}</h2>
          <div className={styles.cards}>
            {copy.cases.items.map((item) => (
              <article key={item.title}>
                <h3>{item.title}</h3>
                <p>{item.text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className={styles.section} aria-labelledby="flow-title">
          <h2 id="flow-title">{copy.flow.title}</h2>
          <ol className={styles.flow}>
            {copy.flow.steps.map((step, index) => (
              <li key={step.title}>
                <article>
                  <span className={styles.flowNumber} aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                </article>
              </li>
            ))}
          </ol>
          <p className={styles.note}>{copy.flow.note}</p>
        </section>

        <section className={styles.section} aria-labelledby="inclusions-title">
          <h2 id="inclusions-title">{copy.inclusions.title}</h2>
          <p className={styles.price}>{copy.inclusions.price}<span className={styles.heroNote}> / month additional</span></p>
          <ul>
            {copy.inclusions.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p>{copy.inclusions.unused}</p>
          <p>{copy.inclusions.exhaustion}</p>
          <p className={styles.note}>{copy.inclusions.overage}</p>
        </section>

        <section className={styles.section} aria-labelledby="minutes-title">
          <h2 id="minutes-title">{copy.minutes.title}</h2>
          <div className={styles.split}>
            <article>
              <h3>Mobile routing minutes</h3>
              <p>{copy.minutes.routing}</p>
            </article>
            <article>
              <h3>AI receptionist minutes</h3>
              <p>{copy.minutes.ai}</p>
            </article>
          </div>
          <p className={styles.note}>{copy.minutes.boundary}</p>
        </section>

        <section className={styles.section} aria-labelledby="advertise-title">
          <h2 id="advertise-title">{copy.advertising.title}</h2>
          <p>{copy.advertising.body}</p>
          <ul>
            {copy.advertising.points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </section>

        <section className={styles.section} aria-labelledby="faq-title">
          <h2 id="faq-title">Frequently asked questions</h2>
          <div className={styles.faq}>
            {copy.faq.map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className={styles.section} aria-labelledby="cta-title">
          <div className={styles.ctaPanel}>
            <h2 id="cta-title">{copy.cta.title}</h2>
            <p>{copy.cta.body}</p>
            <p className={styles.note}>{copy.freephone.question} {copy.freephone.invitation} {copy.freephone.boundary}</p>
            <div className={styles.actions}>
              <Link href={copy.cta.href} className={styles.primary}>{copy.cta.button}</Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
