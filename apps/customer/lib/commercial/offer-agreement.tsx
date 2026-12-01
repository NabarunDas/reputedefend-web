"use client"

import { useId, useState } from "react"
import { flushSync } from "react-dom"
import {
  agreementBlocks,
  agreementInlineSegments,
  type AgreementBlock,
} from "../../../../lib/commercial/agreement-render"
import { AGREEMENT_PDF_UNAVAILABLE, AgreementPdfError, buildAgreementPdf } from "../../../../lib/commercial/agreement-pdf"
import type { OfferAgreement } from "@/lib/portal/onboarding/offer-types"

function downloadOfferAgreement(title: string, body: string, cancellation: string) {
  const source = `${body.trim()}\n\n## Cancellation\n\n${cancellation.trim()}`
  const bytes = buildAgreementPdf(source)
  const blob = new Blob([Uint8Array.from(bytes)], { type: "application/pdf" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = `${title.replace(/[^\w.-]+/g, "-").replace(/^-|-$/g, "") || "service-agreement"}.pdf`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

function InlineText({ text }: { text: string }) {
  return (
    <>
      {agreementInlineSegments(text).map((segment, index) => (
        segment.kind === "strong"
          ? <strong key={index}>{segment.text}</strong>
          : <span key={index}>{segment.text}</span>
      ))}
    </>
  )
}

function BlockView({ block, HeadingTag }: { block: AgreementBlock; HeadingTag: "h3" | "h4" }) {
  if (block.kind === "heading") return <HeadingTag>{block.text}</HeadingTag>
  if (block.kind === "list") {
    const ListTag = block.ordered ? "ol" : "ul"
    return (
      <ListTag>
        {block.items.map((item, index) => (
          <li key={index}><InlineText text={item} /></li>
        ))}
      </ListTag>
    )
  }
  return <p><InlineText text={block.text} /></p>
}

/**
 * Exact approved commercial agreement for the offer page.
 * Expandable, printable, and downloadable without changing wording or version.
 */
export function OfferAgreementDocument({
  agreement,
  defaultOpen = false,
  mode = "review",
}: {
  agreement: OfferAgreement
  defaultOpen?: boolean
  /** review = before acceptance; accepted = read-only after acceptance */
  mode?: "review" | "accepted"
}) {
  const panelId = useId()
  const [open, setOpen] = useState(defaultOpen)
  const [pdfError, setPdfError] = useState<string | null>(null)
  const blocks = agreementBlocks(agreement.body)

  return (
    <section className="offer-agreement-panel" aria-labelledby="offer-agreement-heading">
      <div className="offer-agreement-toolbar">
        <div className="offer-agreement-heading-copy">
          <h2 id="offer-agreement-heading">{agreement.title}</h2>
          <p className="offer-agreement-version">Agreement version {agreement.versionRef}</p>
        </div>
        <div className="offer-agreement-actions">
          <button
            type="button"
            className="portal-button secondary"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen(current => !current)}
          >
            {open ? "Hide full agreement" : "Read full agreement"}
          </button>
          <button
            type="button"
            className="portal-button secondary"
            onClick={() => {
              // Expand first so screen and print both show the authoritative wording.
              // The document also stays in the DOM when collapsed; print CSS unhides it.
              flushSync(() => setOpen(true))
              window.print()
            }}
          >
            Print / save
          </button>
          <button
            type="button"
            className="portal-button secondary"
            onClick={() => {
              try {
                downloadOfferAgreement(agreement.title, agreement.body, agreement.cancellation)
                setPdfError(null)
              } catch (error) {
                if (error instanceof AgreementPdfError) {
                  setPdfError(AGREEMENT_PDF_UNAVAILABLE)
                  return
                }
                throw error
              }
            }}
          >
            Download PDF
          </button>
        </div>
      </div>
      {pdfError ? <p role="alert">{pdfError}</p> : null}
      {open ? null : (
        <p className="offer-agreement-preview">
          {mode === "accepted"
            ? "Open the full agreement to review the exact approved wording that was accepted."
            : "Open the full agreement to review the exact approved wording before you accept."}
          {" "}Cancellation: {agreement.cancellation}
        </p>
      )}
      <article
        id={panelId}
        className={open ? "offer-agreement-document agreement-document" : "offer-agreement-document agreement-document is-collapsed"}
        aria-label={`${agreement.title} ${agreement.versionRef}`}
        hidden={!open}
      >
        {blocks.map((block, index) => (
          <BlockView key={index} block={block} HeadingTag="h3" />
        ))}
        <h3>Cancellation</h3>
        <p><InlineText text={agreement.cancellation} /></p>
      </article>
    </section>
  )
}
