/**
 * Serialize JSON-LD for a <script type="application/ld+json"> HTML sink.
 * Plain JSON.stringify is not safe: `<` in a value can break out of the script.
 */
export function serializeJsonLd(value: unknown) {
  return JSON.stringify(value).replace(/</g, "\\u003c")
}
