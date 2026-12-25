import type { Metadata } from "next"
import Link from "next/link"
import { ArrowUpRight } from "lucide-react"
import { ContactForm } from "@/components/contact-form"
import { turnstileBrowserConfig } from "@/lib/security/turnstile"
import { socialOpenGraph, socialTwitter } from "@/lib/social-metadata"
import {
  contactHero,
  contactIdentity,
  contactProcess,
  contactRoutes,
  contactSeo,
  contactTrust,
} from "./content"
import styles from "./contact.module.css"

const title = contactSeo.titlePage
const description = contactSeo.description

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: "/contact" },
  openGraph: socialOpenGraph({ title, description, path: "/contact" }),
  twitter: socialTwitter({ title, description }),
}

export default function ContactPage() {
  const turnstile = turnstileBrowserConfig("marketing")
  return (
    <div className={`${styles.page} font-sans`}>
      <section className={styles.heroBand} aria-labelledby="contact-title">
        <div className={styles.hero}>
          <p className={styles.eyebrow}>{contactHero.eyebrow}</p>
          <h1 id="contact-title">{contactHero.title}</h1>
          <p className={styles.lead}>{contactHero.lead}</p>
          <p className={styles.heroNote}>{contactHero.supportLine}</p>
        </div>
      </section>

      <div className={styles.main}>
        <div className={styles.formColumn}>
          <ContactForm turnstile={turnstile.enabled ? { siteKey: turnstile.siteKey } : undefined} />
        </div>
        <aside className={styles.aside}>
          <section className={styles.activeCase} aria-labelledby="active-case-title">
            <p className={styles.statusHelp}>{contactRoutes.active.status}</p>
            <h2 id="active-case-title">{contactRoutes.active.title}</h2>
            <p>{contactRoutes.active.copy}</p>
            <Link href={contactRoutes.active.href}>
              {contactRoutes.active.cta}
              <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          </section>
          <section aria-labelledby="next-title">
            <h2 id="next-title">{contactProcess.title}</h2>
            <ol>
              {contactProcess.steps.map((step) => (
                <li key={step.n}>
                  <span className={styles.step} aria-hidden="true">{step.n}</span>
                  <p>{step.title}</p>
                </li>
              ))}
            </ol>
          </section>
          <ul className={styles.trust} aria-label="How Contact works">
            {contactTrust.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          {contactIdentity.email ? (
            <div className={styles.emailBlock}>
              <p className={styles.emailLabel}>{contactIdentity.emailLabel}</p>
              <a href={`mailto:${contactIdentity.email}`}>{contactIdentity.email}</a>
            </div>
          ) : null}
          <p className={styles.identityNote}>{contactIdentity.positioning}</p>
        </aside>
      </div>
    </div>
  )
}
