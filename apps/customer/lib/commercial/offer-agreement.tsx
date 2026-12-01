"use client"

import { useId, useState } from "react"
import { flushSync } from "react-dom"
import {
  agreementBlocks,
  agreementBodyIncludesCancellation,
  agreementInlineSegments,
  offerAgreementSource,
  type AgreementBlock,
} from "../../../../lib/commercial/agreement-render"
import { AGREEMENT_PDF_UNAVAILABLE, AgreementPdfError, buildAgreementPdf } from "../../../../lib/commercial/agreement-pdf"
import type { OfferAgreement } from "@/lib/portal/onboarding/offer-types"

function downloadOfferAgreement(agreement: OfferAgreement) {
  const source = offerAgreementSource(agreement.body, agreement.cancellation)
  const subtitle = `${agreement.title} · ${agreement.versionRef}`.slice(0, 110)
  const bytes = buildAgreementPdf(source, {
    subtitle,
    title: `${agreement.title} (${agreement.versionRef})`,
  })
  const blob = new Blob([Uint8Array.from(bytes)], { type: "application/pdf" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = `${agreement.title.replace(/[^\w.-]+/g, "-").replace(/^-|-$/g, "") || "service-agreement"}-${agreement.versionRef.replace(/[^\w.-]+/g, "-")}.pdf`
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

function BlockView({
  block,
  HeadingTag,
  headingId,
}: {
  block: AgreementBlock
  HeadingTag: "h3" | "h4"
  headingId?: string
}) {
  if (block.kind === "heading") {
    return <HeadingTag id={headingId}>{block.text}</HeadingTag>
  }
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

function cancellationHeadingIndex(blocks: readonly AgreementBlock[]): number {
  return blocks.findIndex(block => block.kind === "heading" && /cancellation/i.test(block.text))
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
  const visibleBlocks = blocks[0]?.kind === "heading" && blocks[0].text === agreement.title
    ? blocks.slice(1)
    : blocks
  const cancellationEmbedded = agreementBodyIncludesCancellation(agreement.body, agreement.cancellation)
  const embeddedCancellationHeading = cancellationHeadingIndex(visibleBlocks)
  const cancellationTargetId = "offer-agreement-cancellation"

  function jumpToCancellation() {
    flushSync(() => setOpen(true))
    document.getElementById(cancellationTargetId)?.scrollIntoView({ block: "nearest" })
  }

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
                downloadOfferAgreement(agreement)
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
          {" "}
          <button
            type="button"
            className="offer-agreement-jump"
            onClick={jumpToCancellation}
          >
            Jump to cancellation
          </button>
        </p>
      )}
      <article
        id={panelId}
        className={open ? "offer-agreement-document agreement-document" : "offer-agreement-document agreement-document is-collapsed"}
        aria-label={`${agreement.title} ${agreement.versionRef}`}
        hidden={!open}
      >
        {visibleBlocks.map((block, index) => (
          <BlockView
            key={index}
            block={block}
            HeadingTag="h3"
            headingId={index === embeddedCancellationHeading ? cancellationTargetId : undefined}
          />
        ))}
        {cancellationEmbedded ? (
          embeddedCancellationHeading < 0 ? (
            <p id={cancellationTargetId} className="offer-agreement-cancellation-anchor">
              Cancellation arrangements are included in the agreement wording above.
            </p>
          ) : (
            <p className="offer-agreement-cancellation-anchor">
              Cancellation arrangements are included in the agreement wording above.
            </p>
          )
        ) : (
          <>
            <h3 id={cancellationTargetId}>Cancellation</h3>
            <p><InlineText text={agreement.cancellation} /></p>
          </>
        )}
      </article>
    </section>
  )
}
