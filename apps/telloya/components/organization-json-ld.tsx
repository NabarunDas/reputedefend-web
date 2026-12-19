import { serializeJsonLd, telloyaOrganizationJsonLd } from "@/lib/organization-json-ld"

export function TelloyaOrganizationJsonLd() {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(telloyaOrganizationJsonLd()) }}
    />
  )
}
