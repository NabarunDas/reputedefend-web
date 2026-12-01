import { describe, expect, it } from "vitest"
import { agreementBlocks, agreementBodyIncludesCancellation, offerAgreementSource } from "./agreement-render"
import { buildAgreementPdf, pdfPlainText } from "./agreement-pdf"
import { execFileSync } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  telloyaApprovedAgreementBody,
  telloyaApprovedAgreementCancellation,
  telloyaApprovedAgreementTitle,
  telloyaApprovedAgreementVersionRef,
} from "./telloya-approved-agreement-fixture"

type PdfWord = { xMin: number; yMin: number; xMax: number; yMax: number; text: string }

function popplerPages(pdf: Uint8Array): PdfWord[][] {
  const dir = mkdtempSync(join(tmpdir(), "telloya-agreement-pdf-"))
  const file = join(dir, "agreement.pdf")
  writeFileSync(file, pdf)
  const xml = execFileSync("pdftotext", ["-bbox", "-enc", "UTF-8", file, "-"], { encoding: "utf8" })
  return xml.split("<page ").slice(1).map(page => page.split("<word ").slice(1).map(chunk => {
    const attrs = chunk.slice(0, chunk.indexOf(">"))
    const number = (name: string) => Number(attrs.split(`${name}="`)[1]?.split("\"")[0])
    const text = chunk.slice(chunk.indexOf(">") + 1, chunk.indexOf("</word>"))
      .replaceAll("&amp;", "&")
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&quot;", "\"")
      .replaceAll("&apos;", "'")
      .replaceAll("&#39;", "'")
    return { xMin: number("xMin"), yMin: number("yMin"), xMax: number("xMax"), yMax: number("yMax"), text }
  }))
}

describe("Telloya approved agreement fixture structure", () => {
  it("matches the hosted B structural pattern and embeds cancellation once", () => {
    expect(telloyaApprovedAgreementBody.startsWith(`### ${telloyaApprovedAgreementTitle}`)).toBe(true)
    expect(telloyaApprovedAgreementVersionRef).toBe("TELLOYA-REVIEW-2026-11-28-B")
    expect(agreementBodyIncludesCancellation(telloyaApprovedAgreementBody, telloyaApprovedAgreementCancellation)).toBe(true)
    expect(offerAgreementSource(telloyaApprovedAgreementBody, telloyaApprovedAgreementCancellation))
      .toBe(telloyaApprovedAgreementBody.trim())

    const chunks = telloyaApprovedAgreementBody.trim().split(/\n\n+/)
    expect(chunks.length).toBeGreaterThanOrEqual(12)
    expect(chunks.some(chunk => chunk.includes("\n1.1 "))).toBe(true)

    const blocks = agreementBlocks(telloyaApprovedAgreementBody)
    expect(blocks.some(block => block.kind === "heading" && block.text === telloyaApprovedAgreementTitle)).toBe(true)
    expect(blocks.some(block => block.kind === "heading" && block.text === "1. Service")).toBe(true)
    expect(blocks.some(block => block.kind === "paragraph" && block.text.startsWith("1.1 "))).toBe(true)
    expect(blocks.some(block => block.kind === "paragraph" && block.text.includes(telloyaApprovedAgreementCancellation))).toBe(true)
    expect(blocks.filter(block => block.kind === "paragraph" && block.text.includes(telloyaApprovedAgreementCancellation))).toHaveLength(1)
    for (const block of blocks) {
      if (block.kind === "heading") expect(block.text).not.toMatch(/^#|^\*\*/)
      if (block.kind === "paragraph") expect(block.text).not.toContain("\n")
    }
  })

  it("builds a Poppler-readable PDF that identifies title/version and keeps wording inside margins", () => {
    const source = offerAgreementSource(telloyaApprovedAgreementBody, telloyaApprovedAgreementCancellation)
    const subtitle = `${telloyaApprovedAgreementTitle} · ${telloyaApprovedAgreementVersionRef}`
    const pdf = buildAgreementPdf(source, {
      subtitle,
      title: `${telloyaApprovedAgreementTitle} (${telloyaApprovedAgreementVersionRef})`,
    })
    const latin1 = Buffer.from(pdf).toString("latin1")
    expect(latin1).toContain(telloyaApprovedAgreementVersionRef)
    expect(latin1).toContain("Telloya")
    const text = pdfPlainText(pdf, [subtitle]).replace(/\s+/g, " ")
    expect(text).toContain("1.1 Telloya is an AI receptionist")
    expect(text).toContain(telloyaApprovedAgreementCancellation.slice(0, 40))
    expect(text).not.toContain("## ")
    expect(text).not.toContain("### ")
    expect((text.match(/Either party may end the subscription/g) ?? []).length).toBe(1)

    const pages = popplerPages(pdf)
    expect(pages.length).toBeGreaterThan(1)
    for (const page of pages) {
      for (const word of page.filter(entry => entry.yMin >= 100 && entry.yMin < 788)) {
        expect(word.xMin).toBeGreaterThanOrEqual(52)
        expect(word.xMax).toBeLessThanOrEqual(543)
      }
    }
  })
})
