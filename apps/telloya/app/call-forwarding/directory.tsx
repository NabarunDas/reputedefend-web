"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import {
  categoryLabels,
  compatibilityLabels,
  filterDirectoryCards,
  type DirectoryCard,
  type ProviderCategory,
} from "@/lib/call-forwarding"
import styles from "./call-forwarding.module.css"

const categories: Array<{ id: "all" | ProviderCategory; label: string }> = [
  { id: "all", label: "All" },
  { id: "mobile", label: categoryLabels.mobile },
  { id: "landline", label: categoryLabels.landline },
  { id: "business", label: categoryLabels.business },
  { id: "device", label: categoryLabels.device },
]

export function ProviderDirectory({ providers }: { providers: DirectoryCard[] }) {
  const [query, setQuery] = useState("")
  const [category, setCategory] = useState<"all" | ProviderCategory>("all")
  const [includeLegacy, setIncludeLegacy] = useState(true)

  const results = useMemo(
    () => filterDirectoryCards(providers, { query, category, includeLegacy }),
    [providers, query, category, includeLegacy],
  )

  return (
    <div className={styles.directory}>
      <form className={styles.directoryControls} role="search" onSubmit={(event) => event.preventDefault()}>
        <label className={styles.searchLabel} htmlFor="provider-search">
          Search providers
          <input
            id="provider-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="EE, BT, iPhone, giffgaff…"
            autoComplete="off"
            enterKeyHint="search"
          />
        </label>
        <fieldset className={styles.filterGroup}>
          <legend>Category</legend>
          <div className={styles.filterRow}>
            {categories.map((item) => (
              <button
                key={item.id}
                type="button"
                className={category === item.id ? styles.filterActive : styles.filterButton}
                aria-pressed={category === item.id}
                onClick={() => setCategory(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </fieldset>
        <label className={styles.legacyToggle}>
          <input
            type="checkbox"
            checked={includeLegacy}
            onChange={(event) => setIncludeLegacy(event.target.checked)}
          />
          Include discontinued brands
        </label>
      </form>

      <p className={styles.resultCount} role="status" aria-live="polite">
        {results.length === 1 ? "1 provider" : `${results.length} providers`}
      </p>

      {results.length === 0 ? (
        <p className={styles.emptyResults}>
          No provider matches that search. If your network is missing, it may not support forwarding — speak to Telloya rather than guessing a similar brand&apos;s codes.
        </p>
      ) : (
        <ul className={styles.cardGrid}>
          {results.map((provider) => (
            <li key={provider.slug}>
              <article className={styles.providerCard}>
                <p className={styles.cardMeta}>
                  <span>{categoryLabels[provider.category]}</span>
                  <span className={`${styles.status} ${styles[`status_${provider.compatibility}`]}`}>
                    {compatibilityLabels[provider.compatibility]}
                  </span>
                  {provider.directoryStatus === "legacy" ? <span className={styles.legacyMark}>Discontinued</span> : null}
                </p>
                <h3>
                  <Link href={`/call-forwarding/${provider.slug}`}>{provider.name}</Link>
                </h3>
                <p>{provider.summary}</p>
                {provider.hostNetwork ? <p className={styles.hostNote}>Host network: {provider.hostNetwork}. Codes are not copied automatically.</p> : null}
                <Link className={styles.cardLink} href={`/call-forwarding/${provider.slug}`}>
                  Open {provider.name} guide
                </Link>
              </article>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
