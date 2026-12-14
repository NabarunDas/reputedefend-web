import { readFileSync } from "node:fs"

export const LEGAL_DRAFT_MARKER = "Draft for legal review"
export const DELETION_NOT_OPERATING_MARKER = "Automatic deletion after 90 days is not operating"
export const PROCESSOR_TRANSFER_UNVERIFIED_MARKER =
  "This notice does not certify signed processor contracts or a completed international-transfer assessment"

export function launchedLegalPublicationReadyFromText(text) {
  return (
    !text.includes(LEGAL_DRAFT_MARKER) &&
    !text.includes(DELETION_NOT_OPERATING_MARKER) &&
    !text.includes(PROCESSOR_TRANSFER_UNVERIFIED_MARKER)
  )
}

/** Build-time / source-file gate. Used by next.config so headers stay fail-closed. */
export function currentLegalPublicationReadyFromSource() {
  const source = readFileSync(new URL("./legal-notices.ts", import.meta.url), "utf8")
  return launchedLegalPublicationReadyFromText(source)
}
