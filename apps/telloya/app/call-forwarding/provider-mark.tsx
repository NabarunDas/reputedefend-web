import { getProviderMark } from "@/lib/call-forwarding"
import styles from "./call-forwarding.module.css"

export function ProviderMark({
  slug,
  name,
  size = "md",
}: {
  slug: string
  name: string
  size?: "sm" | "md" | "lg"
}) {
  const mark = getProviderMark(slug)
  const sizeClass = size === "lg" ? styles.markLg : size === "sm" ? styles.markSm : styles.markMd
  return (
    <span
      className={`${styles.mark} ${sizeClass}`}
      style={{ background: mark.background, color: mark.color, ["--mark-accent" as string]: mark.accent ?? "transparent" }}
      data-provider-mark={slug}
      aria-hidden="true"
      title={`${name} directory mark`}
    >
      <span className={styles.markWord}>{mark.initials}</span>
    </span>
  )
}
