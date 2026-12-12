import Link from "next/link"
import { ArrowUpRight } from "lucide-react"
import { callForwardingLanding } from "@/lib/call-forwarding"
import styles from "./call-forwarding.module.css"

export function CallForwardingSupportCta({
  prominence = "default",
  headingId,
}: {
  prominence?: "default" | "prominent"
  headingId: string
}) {
  const copy = callForwardingLanding.supportCta
  return (
    <section
      className={prominence === "prominent" ? `${styles.supportCta} ${styles.supportCtaProminent}` : styles.supportCta}
      aria-labelledby={headingId}
    >
      <h2 id={headingId} className={styles.supportCtaTitle}>
        {copy.heading}
      </h2>
      <p className={styles.supportCtaDescription}>{copy.description}</p>
      <Link className={styles.ctaButton} href={copy.href}>
        {copy.cta} <ArrowUpRight size={18} aria-hidden="true" />
      </Link>
      <p className={styles.supportCtaNote}>{copy.note}</p>
    </section>
  )
}
