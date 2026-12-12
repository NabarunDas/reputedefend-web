"use client"

import { useState } from "react"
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
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const showLogo = identity.kind === "logo" && !!identity.src && failedSrc !== identity.src
  const sizeClass = size === "lg" ? styles.identityLg : size === "sm" ? styles.identitySm : styles.identityMd
  const kindClass = showLogo ? styles.identityLogo : styles.identityName

  return (
    <span
      className={`${styles.identity} ${kindClass} ${sizeClass}`}
      data-provider-mark={slug}
      data-identity-kind={showLogo ? "logo" : "name-card"}
      aria-hidden="true"
      title={name}
    >
      {showLogo ? (
        <img className={styles.identityImage} src={identity.src} alt="" onError={() => setFailedSrc(identity.src ?? null)} />
      ) : (
        <span className={styles.identityNameText}>{name}</span>
      )}
    </span>
  )
}
