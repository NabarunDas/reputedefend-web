import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { absolutePageTitle, pageSocialMetadata } from "@/lib/brand"
import {
  CALL_FORWARDING_REVIEWED_ON,
  categoryLabels,
  compatibilityLabels,
  getProviderGuide,
  listProviderGuides,
  providerJsonLd,
  relatedGuides,
  showSupportCtaProminently,
  sourceKindLabels,
} from "@/lib/call-forwarding"
import { serializeJsonLd } from "@/lib/organization-json-ld"
import { CopyCode } from "../copy-code"
import { ProviderMark } from "../provider-mark"
import { CallForwardingSupportCta } from "../support-cta"
import styles from "../call-forwarding.module.css"
import type { ForwardingAction } from "@/lib/call-forwarding/types"

type Params = { provider: string }

export function generateStaticParams() {
  return listProviderGuides().map((guide) => ({ provider: guide.slug }))
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { provider } = await params
  const guide = getProviderGuide(provider)
  if (!guide) return {}
  const path = `/call-forwarding/${guide.slug}`
  return {
    title: absolutePageTitle(guide.seoTitle),
    description: guide.seoDescription,
    alternates: { canonical: path },
    ...pageSocialMetadata({ title: guide.seoTitle, description: guide.seoDescription, path }),
  }
}

export default async function CallForwardingProviderPage({ params }: { params: Promise<Params> }) {
  const { provider } = await params
  const guide = getProviderGuide(provider)
  if (!guide) notFound()

  const related = relatedGuides(guide)
  const prominent = showSupportCtaProminently(guide)
  const successor = guide.successorSlug ? getProviderGuide(guide.successorSlug) : undefined
  const availableActions = guide.actions.filter(action => action.activate && !action.confirmationRequired)
  const missedCalls = availableActions.filter(action => action.kind === "unanswered")
  const otherActions = availableActions.filter(action => action.kind !== "unanswered")

  return (
    <div className={styles.page}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(providerJsonLd(guide)) }} />
      <section className={styles.hero} aria-labelledby="provider-title">
        <div className={styles.heroContent}>
          <ol className={styles.breadcrumbs}>
            <li><Link href="/">Home</Link></li>
            <li><Link href="/call-forwarding">Call forwarding</Link></li>
            <li aria-current="page">{guide.name}</li>
          </ol>
          <div className={styles.heroBrand}>
            <ProviderMark slug={guide.slug} name={guide.name} size="lg" />
            <p className={styles.eyebrow}>{categoryLabels[guide.category]} · {guide.serviceType}</p>
            <p className={styles.brandNote}>
              {guide.name} and related marks are trademarks of their owner. Telloya is independent and is not affiliated with, endorsed by or sponsored by this operator.
              {guide.slug === "android"
                ? " The Android robot is reproduced from work created and shared by Google and used according to the Creative Commons 3.0 Attribution License. Android is a trademark of Google LLC."
                : ""}
            </p>
          </div>
          <h1 id="provider-title" className={styles.heroTitle}>{guide.name} call forwarding</h1>
          <p className={styles.heroLead}>{guide.intro}</p>
        </div>
      </section>

      <div className={styles.body}>
        <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="compat-title">
          <div className={styles.guideHeader}>
            <div className={styles.compatBanner}>
              <span className={`${styles.status} ${styles[`status_${guide.compatibility}`]}`}>
                {compatibilityLabels[guide.compatibility]}
              </span>
              {guide.directoryStatus === "legacy" ? <span className={styles.legacyMark}>Discontinued brand</span> : null}
            </div>
            <h2 id="compat-title">Compatibility</h2>
            {guide.summary !== guide.intro ? <p>{guide.summary}</p> : null}
            <p>{guide.recommendedForTelloya}</p>
            {successor ? (
              <p>
                Current instructions: <Link className={styles.textLink} href={`/call-forwarding/${successor.slug}`}>{successor.name} guide</Link>
              </p>
            ) : null}
            {guide.compatibility !== "unsupported" && guide.directoryStatus !== "legacy" ? <p>Only change your forwarding settings after Telloya confirms your number is ready for a connection test.</p> : null}
          </div>
          {prominent ? <CallForwardingSupportCta prominence="prominent" headingId="provider-support-cta" /> : null}
        </section>

        <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="tariffs-title">
          <div className={styles.sectionHeader}>
            <h2 id="tariffs-title" className={styles.sectionTitle}>Will it work with <em>my plan?</em></h2>
          </div>
          <ul className={styles.cardGrid}>
            {guide.tariffs.map((tariff) => (
              <li key={tariff.name} className={styles.glassCard}>
                <p className={styles.cardMeta}>
                  <span className={`${styles.status} ${styles[`status_${tariff.compatibility}`]}`}>
                    {compatibilityLabels[tariff.compatibility]}
                  </span>
                </p>
                <h3>{tariff.name}</h3>
                <p>{tariff.notes}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="setup-title">
          <div className={styles.sectionHeader}>
            <h2 id="setup-title" className={styles.sectionTitle}>{availableActions.length || guide.compatibility === "supported" ? "How to get connected" : "What to do next"}</h2>
          </div>
          <ol className={styles.plainList}>
            {guide.setupSteps.map((step) => <li key={step}>{step}</li>)}
          </ol>
        </section>

        {availableActions.length > 0 ? (
          <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="actions-title">
            <div className={styles.sectionHeader}>
              <h2 id="actions-title" className={styles.sectionTitle}>Forwarding codes</h2>
              <p className={styles.sectionLead}>Use your assigned Telloya number in place of the placeholder. Check the plan restrictions above before dialling.</p>
            </div>
            <div className={styles.actionGrid}>
              {missedCalls.map(action => <ForwardingCodeCard key={action.kind} action={action} />)}
            </div>
            {otherActions.length > 0 ? (
              <details className={styles.glassCard}>
                <summary>Other forwarding options</summary>
                <p>Only use these options if agreed with Telloya. Forwarding all calls means your phone will not ring.</p>
                <div className={styles.actionGrid}>
                  {otherActions.map(action => <ForwardingCodeCard key={action.kind} action={action} />)}
                </div>
              </details>
            ) : null}
          </section>
        ) : null}

        {guide.compatibility !== "unsupported" ? (
          <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="restore-title">
            <article className={styles.glassCard}>
              <h2 id="restore-title">How to restore your original settings</h2>
              <p>{guide.voicemail}</p>
              <p>{guide.restoration}</p>
            </article>
          </section>
        ) : null}

        {guide.directoryStatus !== "legacy" ? <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="charges-title">
          <div className={styles.sectionHeader}>
            <h2 id="charges-title" className={styles.sectionTitle}>Will forwarding <em>cost extra?</em></h2>
          </div>
          <p className={styles.sectionLead}>{guide.charges}</p>
        </section> : null}

        <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="trouble-title">
          <div className={styles.sectionHeader}>
            <h2 id="trouble-title" className={styles.sectionTitle}>Troubleshooting</h2>
          </div>
          <div className={styles.methodGrid}>
            {guide.troubleshooting.map((item) => (
              <article key={item.title} className={styles.glassCard}>
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </article>
            ))}
          </div>
        </section>

        {guide.support.length || guide.sources.length ? <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="support-title">
          <div className={styles.sectionHeader}>
            <h2 id="support-title" className={styles.sectionTitle}>Provider help and <em>sources</em></h2>
            <p className={styles.reviewed}>Guide reviewed {formatReviewedDate(guide.lastReviewed)}. Check your provider’s current terms and settings before making changes.</p>
          </div>
          <ul className={styles.plainList}>
            {guide.support.map((item) => (
              <li key={item.href}>
                <a href={item.href} rel="noopener noreferrer">{item.label}</a>
              </li>
            ))}
          </ul>
          <div className={styles.sources}>
            {guide.sources.map((source) => (
              <article key={source.url} className={styles.sourceCard}>
                <p><a href={source.url} rel="noopener noreferrer">{source.label}</a></p>
                <p>
                  {sourceKindLabels[source.kind ?? "official-help"]} · {source.publisher}
                  {source.published && source.published !== source.reviewed
                    ? ` · published ${formatReviewedDate(source.published)} · reviewed ${formatReviewedDate(source.reviewed)}`
                    : ` · reviewed ${formatReviewedDate(source.reviewed)}`}
                </p>
              </article>
            ))}
          </div>
        </section> : null}

        {related.length > 0 ? (
          <section className={`${styles.sectionWrap} ${styles.section}`} aria-labelledby="related-title">
            <div className={styles.sectionHeader}>
              <h2 id="related-title" className={styles.sectionTitle}>Related <em>guides</em></h2>
            </div>
            <ul className={styles.relatedList}>
              {related.map((item) => (
                <li key={item.slug}><Link href={`/call-forwarding/${item.slug}`}>{item.name}</Link></li>
              ))}
            </ul>
          </section>
        ) : null}

        <div className={styles.sectionWrap}>
          {prominent ? null : <CallForwardingSupportCta headingId="provider-support-cta" />}
        </div>
      </div>
    </div>
  )
}

function ForwardingCodeCard({ action }: { action: ForwardingAction }) {
  if (!action.activate || action.confirmationRequired) return null
  return (
    <article className={`${styles.glassCard} ${styles.actionCard}`}>
      <h3>{action.title}</h3>
      <p>{action.summary}</p>
      {action.appliesTo ? <p className={styles.appliesTo}><strong>Applies to:</strong> {action.appliesTo}</p> : null}
      <CopyCode value={action.activate} label={`${action.title} activation code`} />
      {action.check ? <p>Check forwarding: <strong>{action.check}</strong></p> : null}
      {action.cancel ? <p>Switch off this rule: <strong>{action.cancel}</strong></p> : null}
      {action.notes ? <p>{action.notes}</p> : null}
    </article>
  )
}

function formatReviewedDate(value: string) {
  if (value !== CALL_FORWARDING_REVIEWED_ON && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const [year, month, day] = value.split("-").map(Number)
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" }).format(new Date(year, month - 1, day))
}
