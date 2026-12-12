import { getProviderIdentity } from "@/lib/call-forwarding"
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
  const identity = getProviderIdentity(slug)
  const sizeClass = size === "lg" ? styles.identityLg : size === "sm" ? styles.identitySm : styles.identityMd
  const kindClass = identity.kind === "logo" ? styles.identityLogo : styles.identityName

  return (
    <span
      className={`${styles.identity} ${kindClass} ${sizeClass}`}
      data-provider-mark={slug}
      data-identity-kind={identity.kind}
      aria-hidden="true"
      title={identity.kind === "logo" ? `${name} logo` : name}
    >
      {identity.kind === "logo" && identity.src ? (
        <img className={styles.identityImage} src={identity.src} alt="" />
      ) : (
        <span className={styles.identityNameText}>{name}</span>
      )}
    </span>
  )
}
