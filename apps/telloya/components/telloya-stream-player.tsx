"use client"

import { useEffect, useId, useRef, useState } from "react"
import Link from "next/link"
import { Play } from "lucide-react"
import { telloyaStreamPlayer } from "@/lib/telloya-stream"
import styles from "./telloya-stream-player.module.css"

const defaultPoster = {
  src: "/brand/telloya-hero-illustration.webp",
  mobileSrc: "/brand/telloya-hero-illustration-mobile.webp",
  width: 1672,
  height: 604,
}

type TelloyaStreamPoster = {
  src: string
  width: number
  height: number
  mobileSrc?: string
}

type PlayerPhase = "idle" | "loading" | "ready" | "error"

export function TelloyaStreamPlayer({
  poster = defaultPoster,
  description = telloyaStreamPlayer.description,
  descriptionPlacement = "before",
  emphasizePlay = false,
  framed = false,
}: {
  poster?: TelloyaStreamPoster
  description?: string
  descriptionPlacement?: "before" | "after"
  emphasizePlay?: boolean
  framed?: boolean
} = {}) {
  const [phase, setPhase] = useState<PlayerPhase>("idle")
  const frameRef = useRef<HTMLIFrameElement>(null)
  const descriptionId = useId()
  const statusId = useId()
  const transcriptId = useId()
  const active = phase !== "idle"
  const descriptionNode = (
    <div className={descriptionPlacement === "after" ? styles.descriptionAfter : styles.description}>
      <p id={descriptionId}>{description}</p>
      <p>{telloyaStreamPlayer.captionAlternative}</p>
    </div>
  )

  useEffect(() => {
    if (phase === "loading" || phase === "ready") frameRef.current?.focus()
  }, [phase])

  useEffect(() => {
    if (phase !== "loading") return
    const timer = window.setTimeout(() => setPhase("error"), telloyaStreamPlayer.loadTimeoutMs)
    return () => window.clearTimeout(timer)
  }, [phase])

  const statusText =
    phase === "loading"
      ? telloyaStreamPlayer.loadingLabel
      : phase === "error"
        ? telloyaStreamPlayer.errorLabel
        : phase === "ready"
          ? "The Telloya film player is ready."
          : ""

  return (
    <div className={framed ? styles.card : styles.player}>
      {framed ? <p className={styles.kicker}>Featured demonstration</p> : null}
      {descriptionPlacement === "before" ? descriptionNode : null}
      <div className={styles.shell}>
        {active ? (
          phase === "error" ? (
            <div className={styles.fallback} role="alert">
              <p>{telloyaStreamPlayer.errorLabel}</p>
              <button type="button" className={styles.retry} onClick={() => setPhase("loading")}>
                {telloyaStreamPlayer.retryLabel}
              </button>
              <Link href={telloyaStreamPlayer.sampleHref} className={styles.sampleLink}>
                {telloyaStreamPlayer.sampleLabel}
              </Link>
            </div>
          ) : (
            <iframe
              ref={frameRef}
              className={styles.frame}
              src={telloyaStreamPlayer.playbackSrc}
              title={telloyaStreamPlayer.title}
              aria-describedby={`${descriptionId} ${statusId}`}
              allow={telloyaStreamPlayer.allow}
              allowFullScreen
              onLoad={() => setPhase("ready")}
            />
          )
        ) : (
          <button
            type="button"
            className={styles.activate}
            aria-describedby={descriptionId}
            onClick={() => setPhase("loading")}
          >
            <picture>
              {poster.mobileSrc ? <source media="(max-width: 639px)" srcSet={poster.mobileSrc} /> : null}
              <img
                className={styles.poster}
                src={poster.src}
                alt=""
                width={poster.width}
                height={poster.height}
              />
            </picture>
            <span className={emphasizePlay ? `${styles.play} ${styles.playStrong}` : styles.play} aria-hidden="true">
              <Play size={22} />
              Play
            </span>
            <span className={styles.visuallyHidden}>{telloyaStreamPlayer.playLabel}</span>
          </button>
        )}
      </div>
      <p id={statusId} className={styles.visuallyHidden} aria-live="polite">
        {statusText}
      </p>
      {framed && !active ? <p className={styles.hint}>Click to play the demonstration video</p> : null}
      {descriptionPlacement === "after" ? descriptionNode : null}
      <details className={styles.transcript}>
        <summary>{telloyaStreamPlayer.transcriptControlLabel}</summary>
        <p id={transcriptId}>{telloyaStreamPlayer.transcriptNote}</p>
      </details>
    </div>
  )
}
