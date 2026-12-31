"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import {
  categoryLabels,
  compatibilityLabels,
  filterDirectoryCards,
  trademarkDisclaimer,
  type DirectoryCard,
  type ProviderCategory,
} from "@/lib/call-forwarding"
import { ProviderMark } from "./provider-mark"
import styles from "./call-forwarding.module.css"

const categories: Array<{ id: "all" | ProviderCategory; label: string }> = [
  { id: "all", label: "All" },
  { id: "mobile", label: categoryLabels.mobile },
  { id: "landline", label: categoryLabels.landline },
  { id: "business", label: categoryLabels.business },
]

export function ProviderDirectory({ providers }: { providers: DirectoryCard[] }) {
  const [query, setQuery] = useState("")
  const [category, setCategory] = useState<"all" | ProviderCategory>("all")
  const [includeLegacy, setIncludeLegacy] = useState(false)

  const results = useMemo(
    () => filterDirectoryCards(providers.filter(provider => provider.category !== "device"), { query, category, includeLegacy }),
    [providers, query, category, includeLegacy],
  )

  const devices = providers.filter(provider => provider.category === "device")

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
            placeholder="EE, BT, Vodafone, giffgaff…"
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
          No provider matches that search. Try another name, choose All, or reset filters.
          <button
            type="button"
            className={styles.filterButton}
            onClick={() => {
              setQuery("")
              setCategory("all")
              setIncludeLegacy(false)
              document.getElementById("provider-search")?.focus()
            }}
          >
            Reset filters
          </button>
        </p>
      ) : (
        <>
          <nav className={styles.logoChooser} aria-label="Choose a provider">
            <ul className={styles.logoMosaic}>
              {results.map((provider) => {
                return (
                  <li key={`mark-${provider.slug}`}>
                    <Link
                      className={styles.logoTile}
                      href={`/call-forwarding/${provider.slug}`}
                      aria-label={provider.name}
                    >
                      <ProviderMark slug={provider.slug} name={provider.name} />
                      <span className={styles.tileLabel}>{provider.name}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
            <p className={styles.logoNote}>{trademarkDisclaimer}</p>
          </nav>
          <ul className={styles.cardGrid}>
            {results.map((provider) => (
              <li key={provider.slug}>
                <article className={styles.providerCard}>
                  <div className={styles.cardHead}>
                    <ProviderMark slug={provider.slug} name={provider.name} />
                    <div>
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
                    </div>
                  </div>
                  <p>{provider.summary}</p>
                  <Link className={styles.cardLink} href={`/call-forwarding/${provider.slug}`}>
                    Open {provider.name} guide
                  </Link>
                </article>
              </li>
            ))}
          </ul>
        </>
      )}
      <section className={styles.deviceGuides} aria-labelledby="device-guides-title">
        <h3 id="device-guides-title">Using an iPhone or Android phone?</h3>
        <p>These guides explain your phone’s settings. Your telephone provider and plan still determine whether forwarding is available.</p>
        <nav aria-label="Phone setup guides">
          <ul className={styles.deviceGrid}>
            {devices.map(device => (
              <li key={device.slug}>
                <Link className={styles.deviceLink} href={`/call-forwarding/${device.slug}`}>
                  <ProviderMark slug={device.slug} name={device.name} />
                  <span><strong>{device.name}</strong><small>View phone settings</small></span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </section>
    </div>
  )
}
