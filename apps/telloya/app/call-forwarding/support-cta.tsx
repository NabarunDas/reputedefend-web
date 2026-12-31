import Link from "next/link"
import { ArrowUpRight } from "lucide-react"
import { callForwardingLanding } from "@/lib/call-forwarding"
import { telloyaManagedBusinessNumberEnabled } from "@/lib/managed-business-number"
import { formatGbpPrice, managedBusinessNumberAddon } from "@/lib/pricing"
import styles from "./call-forwarding.module.css"

export function CallForwardingSupportCta({
  prominence = "default",
  headingId,
}: {
  prominence?: "default" | "prominent"
  headingId: string
}) {
  const copy = callForwardingLanding.supportCta
  const alternative = callForwardingLanding.managedAlternative
  const managed = telloyaManagedBusinessNumberEnabled() && prominence === "prominent"
  const heading = managed ? alternative.heading : copy.heading
  const description = managed ? alternative.body : copy.description
  const href = managed ? alternative.href : copy.href
  const cta = managed ? alternative.cta : copy.cta
  const note = managed ? alternative.note : copy.note
  return (
    <section
      className={prominence === "prominent" ? `${styles.supportCta} ${styles.supportCtaProminent}` : styles.supportCta}
      aria-labelledby={headingId}
    >
      <h2 id={headingId} className={styles.supportCtaTitle}>
        {heading}
      </h2>
      <p className={styles.supportCtaDescription}>{description}</p>
      {managed ? (
        <p className={styles.supportCtaPrice}>
          {alternative.priceLabel}: {formatGbpPrice(managedBusinessNumberAddon.monthlyPriceGbp)}/month additional.
        </p>
      ) : null}
      <div className={styles.ctaActions}>
        <Link className={styles.ctaButton} href={href}>
          {cta} <ArrowUpRight size={18} aria-hidden="true" />
        </Link>
        {managed ? (
          <Link className={styles.ctaSecondary} href={alternative.enquireHref}>
            {alternative.enquireCta} <ArrowUpRight size={18} aria-hidden="true" />
          </Link>
        ) : null}
      </div>
      <p className={styles.supportCtaNote}>{note}</p>
    </section>
  )
}
