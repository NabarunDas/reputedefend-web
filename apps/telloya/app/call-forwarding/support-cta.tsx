import Link from "next/link"
import { ArrowUpRight } from "lucide-react"
import { callForwardingLanding } from "@/lib/call-forwarding"
import { telloyaManagedBusinessNumberEnabled } from "@/lib/managed-business-number"
import styles from "./call-forwarding.module.css"

export function CallForwardingSupportCta({
  prominence = "default",
  headingId,
}: {
  prominence?: "default" | "prominent"
  headingId: string
}) {
  const copy = callForwardingLanding.supportCta
  const managed = telloyaManagedBusinessNumberEnabled()
  const href = managed ? "/enquire?connection=managed" : copy.href
  const cta = managed ? "Ask about a business number" : copy.cta
  const description = managed
    ? `${copy.description} A dedicated managed business number can ring your existing mobile first without call forwarding.`
    : copy.description
  return (
    <section
      className={prominence === "prominent" ? `${styles.supportCta} ${styles.supportCtaProminent}` : styles.supportCta}
      aria-labelledby={headingId}
    >
      <h2 id={headingId} className={styles.supportCtaTitle}>
        {copy.heading}
      </h2>
      <p className={styles.supportCtaDescription}>{description}</p>
      <Link className={styles.ctaButton} href={href}>
        {cta} <ArrowUpRight size={18} aria-hidden="true" />
      </Link>
      <p className={styles.supportCtaNote}>{copy.note}</p>
    </section>
  )
}
