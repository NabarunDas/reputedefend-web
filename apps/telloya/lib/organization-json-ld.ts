import { brandAssets, brandDescription, brandName, brandOperator, brandSiteUrl, operatorSiteUrl } from "@/lib/brand"
import { verifiedSocialHrefs } from "@/lib/social-profiles"

export const telloyaOrganizationId = `${brandSiteUrl}/#organization`

export function serializeJsonLd(value: unknown) {
  return JSON.stringify(value).replace(/</g, "\\u003c")
}

export function telloyaOrganizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": telloyaOrganizationId,
    name: brandName,
    url: brandSiteUrl,
    logo: `${brandSiteUrl}${brandAssets.logo}`,
    description: brandDescription,
    sameAs: verifiedSocialHrefs(),
    parentOrganization: {
      "@type": "Organization",
      name: brandOperator,
      url: operatorSiteUrl,
    },
  }
}
