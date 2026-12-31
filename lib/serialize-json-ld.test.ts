import { describe, expect, it } from "vitest"
import { serializeJsonLd } from "./serialize-json-ld"

describe("serializeJsonLd", () => {
  it("escapes < so a value cannot break out of a JSON-LD script", () => {
    expect(serializeJsonLd({ name: "Telloya <script>" })).toBe('{"name":"Telloya \\u003cscript>"}')
    expect(JSON.stringify({ name: "Telloya <script>" })).toBe('{"name":"Telloya <script>"}')
  })

  it("round-trips ordinary JSON-LD objects", () => {
    const schema = { "@type": "Organization", name: "ProfileRelaunch" }
    expect(JSON.parse(serializeJsonLd(schema))).toEqual(schema)
  })
})
