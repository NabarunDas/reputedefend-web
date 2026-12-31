import { organizationSchema, serviceSchema } from "@/lib/organization-schema"
import { serializeJsonLd } from "@/lib/serialize-json-ld"
import { websiteSchema } from "@/lib/website-schema"

export function OrganizationStructuredData() {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(organizationSchema()) }} />
}

/** Homepage only. Rendering this site-wide would duplicate WebSite on every page. */
export function WebsiteStructuredData() {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(websiteSchema()) }} />
}

export function ServiceStructuredData({
  name,
  description,
  path,
}: {
  name: string
  description: string
  path: string
}) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(serviceSchema({ name, description, path })) }} />
}

export function FaqStructuredData({ questions }: { questions: Array<{ q: string; a: string }> }) {
  const schema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: questions.map(({ q, a }) => ({
      "@type": "Question",
      name: q,
      acceptedAnswer: { "@type": "Answer", text: a },
    })),
  }

  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }} />
}