import type { Metadata } from "next"
import Link from "next/link"
import { ArrowUpRight } from "lucide-react"
import { absolutePageTitle, pageSocialMetadata } from "@/lib/brand"
import {
  callForwardingLanding,
  landingJsonLd,
  listDirectoryCards,
} from "@/lib/call-forwarding"
import { ProviderDirectory } from "./directory"
import { CallForwardingSupportCta } from "./support-cta"
import styles from "./call-forwarding.module.css"

const { seo, hero, safety, categories, methods, unsupported, faq, troubleshooting, cta } = callForwardingLanding

export const metadata: Metadata = {
  title: absolutePageTitle(seo.title),
  description: seo.description,
  alternates: { canonical: "/call-forwarding" },
  ...pageSocialMetadata({ title: seo.title, description: seo.description, path: "/call-forwarding" }),
}

export default function CallForwardingHelpCentre() {
  const providers = listDirectoryCards()

  return (
    <div className={styles.page}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(landingJsonLd()) }} />
      <section className={styles.hero} aria-labelledby="call-forwarding-title">
        <div className={styles.heroContent}>
          <ol className={styles.breadcrumbs}>
            <li><Link href="/">Home</Link></li>
            <li aria-current="page">Call forwarding</li>
          </ol>
          <p className={styles.eyebrow}>{hero.eyebrow}</p>
          <h1 id="call-forwarding-title" className={styles.heroTitle}>{hero.title}</h1>
          <p className={styles.heroLead}>{hero.lead}</p>
        </div>
      </section>

      <div className={styles.body}>
        <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="safety-title">
          <div className={styles.sectionHeader}>
            <h2 id="safety-title" className={styles.sectionTitle}>{safety.title}</h2>
          </div>
          <ul className={styles.safetyList}>
            {safety.points.map((point) => <li key={point}>{point}</li>)}
          </ul>
        </section>

        <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="categories-title">
          <div className={styles.sectionHeader}>
            <h2 id="categories-title" className={styles.sectionTitle}>Mobile, landline, business and <em>handsets.</em></h2>
            <p className={styles.sectionLead}>Choose the kind of line you use, then search the directory. An MVNO is not automatically the same as its host network.</p>
          </div>
          <div className={styles.categoryGrid}>
            {categories.map((category) => (
              <article key={category.id} className={styles.glassCard}>
                <h3>{category.title}</h3>
                <p>{category.lead}</p>
              </article>
            ))}
          </div>
        </section>

        <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="directory-title">
          <div className={styles.sectionHeader}>
            <h2 id="directory-title" className={styles.sectionTitle}>Search the <em>provider directory.</em></h2>
            <p className={styles.sectionLead}>Choose a provider, then open the guide. Restricted and unsupported brands are labelled so they are not mistaken for a guaranteed setup. Discontinued brands stay hidden until you choose to include them.</p>
          </div>
          <ProviderDirectory providers={providers} />
        </section>

        <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="methods-title">
          <div className={styles.sectionHeader}>
            <h2 id="methods-title" className={styles.sectionTitle}>{methods.title}</h2>
            <p className={styles.sectionLead}>{methods.lead}</p>
          </div>
          <div className={styles.methodGrid}>
            {methods.items.map((item) => (
              <article key={item.title} className={styles.methodCard}>
                <p className={styles.kindMark}>{item.kind}</p>
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="unsupported-title">
          <div className={styles.sectionHeader}>
            <h2 id="unsupported-title" className={styles.sectionTitle}>{unsupported.title}</h2>
            <p className={styles.sectionLead}>{unsupported.lead}</p>
          </div>
          <ul className={styles.plainList}>
            {unsupported.points.map((point) => <li key={point}>{point}</li>)}
          </ul>
          <CallForwardingSupportCta prominence="prominent" headingId="support-cta-title" />
        </section>

        <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="trouble-title">
          <div className={styles.sectionHeader}>
            <h2 id="trouble-title" className={styles.sectionTitle}>Troubleshooting</h2>
          </div>
          <div className={styles.methodGrid}>
            {troubleshooting.map((item) => (
              <article key={item.title} className={styles.glassCard}>
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="faq-title">
          <div className={styles.sectionHeader}>
            <h2 id="faq-title" className={styles.sectionTitle}>Frequently asked questions</h2>
          </div>
          <div className={styles.actionGrid}>
            {faq.map((item) => (
              <article key={item.q} className={styles.faqItem}>
                <h3>{item.q}</h3>
                <p>{item.a}</p>
              </article>
            ))}
          </div>
        </section>

        <div className={styles.sectionWrap}>
          <section className={styles.ctaSection} aria-labelledby="cf-cta-title">
            <h2 id="cf-cta-title" className={styles.ctaTitle}>{cta.title}</h2>
            <p className={styles.ctaDescription}>{cta.description}</p>
            <div className={styles.ctaActions}>
              <Link className={styles.ctaButton} href={cta.primary.href}>
                {cta.primary.label} <ArrowUpRight size={18} aria-hidden="true" />
              </Link>
              <Link className={styles.ctaSecondary} href={cta.secondary.href}>
                {cta.secondary.label}
              </Link>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
