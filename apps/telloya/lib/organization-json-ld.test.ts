import { describe, expect, it } from "vitest"
import { brandAssets, brandName, brandOperator, brandSiteUrl, operatorSiteUrl } from "./brand"
import { serializeJsonLd, telloyaOrganizationId, telloyaOrganizationJsonLd } from "./organization-json-ld"
import { verifiedSocialHrefs } from "./social-profiles"

describe("Telloya Organization JSON-LD", () => {
  it("describes the Telloya brand with the operator relationship and verified sameAs only", () => {
    const schema = telloyaOrganizationJsonLd()
    expect(schema["@type"]).toBe("Organization")
    expect(schema["@id"]).toBe(telloyaOrganizationId)
    expect(schema.name).toBe(brandName)
    expect(schema.url).toBe(brandSiteUrl)
    expect(schema.logo).toBe(`${brandSiteUrl}${brandAssets.logo}`)
    expect(schema.sameAs).toEqual(verifiedSocialHrefs())
    expect(schema.sameAs.join(" ")).not.toMatch(/instagram|tiktok|youtu\.be|watch\?v=/i)
    expect(schema.parentOrganization).toEqual({
      "@type": "Organization",
      name: brandOperator,
      url: operatorSiteUrl,
    })
  })

  it("escapes < during JSON serialization", () => {
    expect(serializeJsonLd({ name: "Telloya <script>" })).toBe('{"name":"Telloya \\u003cscript>"}')
  })
})
