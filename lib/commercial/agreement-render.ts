/**
 * Customer display of an agreement snapshot.
 *
 * The blocks are the stored wording with Markdown headings, lists and
 * emphasis turned into structure. Words are not removed. A hash is valid
 * only for the source body, including its heading markers, and not for
 * this display. No HTML is emitted here — callers must escape or render
 * text nodes only.
 */

export type AgreementBlock =
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }

export type InlineSegment =
  | { kind: "text"; text: string }
  | { kind: "strong"; text: string }

export function agreementBlocks(body: string): AgreementBlock[] {
  const normalized = body.replace(/\r\n/g, "\n").trim()
  if (!normalized) return []
  const blocks: AgreementBlock[] = []
  for (const chunk of normalized.split(/\n\n+/)) {
    const text = chunk.trim()
    if (!text) continue
    if (text.startsWith("## ")) {
      const heading = text.slice(3).trim()
      if (heading) blocks.push({ kind: "heading", text: heading })
      continue
    }
    const lines = text.split("\n").map(line => line.trimEnd())
    const bullet = lines.every(line => /^[-*]\s+\S/.test(line.trim()))
    const numbered = lines.every(line => /^\d+[.)]\s+\S/.test(line.trim()))
    if ((bullet || numbered) && lines.length > 0) {
      blocks.push({
        kind: "list",
        ordered: numbered,
        items: lines.map(line => line.trim().replace(/^[-*]\s+/, "").replace(/^\d+[.)]\s+/, "")),
      })
      continue
    }
    blocks.push({ kind: "paragraph", text: lines.join("\n") })
  }
  return blocks
}

export function agreementPlainText(blocks: readonly AgreementBlock[]): string {
  return blocks.map(block => {
    if (block.kind === "list") {
      return block.items.map((item, index) => (block.ordered ? `${index + 1}. ${item}` : `• ${item}`)).join("\n")
    }
    return block.text
  }).join("\n\n")
}

/** Split a plain agreement line into text and strong segments from `**…**`. */
export function agreementInlineSegments(text: string): InlineSegment[] {
  const segments: InlineSegment[] = []
  const pattern = /\*\*([^*]+)\*\*/g
  let cursor = 0
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0
    if (start > cursor) segments.push({ kind: "text", text: text.slice(cursor, start) })
    segments.push({ kind: "strong", text: match[1] })
    cursor = start + match[0].length
  }
  if (cursor < text.length) segments.push({ kind: "text", text: text.slice(cursor) })
  if (segments.length === 0) return [{ kind: "text", text }]
  return segments
}

function isAgreementVersionToken(value: string): boolean {
  if (!value.startsWith("PS-")) return false
  const parts = value.split(".")
  if (parts.length !== 2) return false
  const [dated, revision] = parts
  if (!dated.startsWith("PS-")) return false
  const date = dated.slice(3)
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && /^[A-Za-z0-9]+$/.test(revision)
}

function isHashToken(value: string): boolean {
  return /^[a-f0-9]{64}$/i.test(value)
}

/**
 * Removes the offer trigger's technical suffix from displayed terms.
 * The stored terms_reference column is not changed.
 * A terms line that is only an agreement version is omitted because the
 * agreement document below is the contract.
 */
export function customerFacingTerms(terms: string): string | null {
  let text = terms.trim()
  const marker = " SHA-256 "
  const shaAt = text.lastIndexOf(marker)
  if (shaAt >= 0) {
    const hash = text.slice(shaAt + marker.length).replace(/\.$/, "").trim()
    if (isHashToken(hash)) {
      const agreementAt = text.lastIndexOf(" Agreement ", shaAt)
      text = (agreementAt >= 0 ? text.slice(0, agreementAt) : text.slice(0, shaAt)).trim()
    }
  }
  const withoutStop = text.replace(/\.$/, "").trim()
  if (!withoutStop) return null
  if (withoutStop.startsWith("Agreement ")) {
    const version = withoutStop.slice("Agreement ".length).trim()
    if (isAgreementVersionToken(version)) return null
  }
  if (isAgreementVersionToken(withoutStop)) return null
  if (withoutStop.startsWith("Version ") && isAgreementVersionToken(withoutStop.slice("Version ".length).trim())) return null
  return text
}
