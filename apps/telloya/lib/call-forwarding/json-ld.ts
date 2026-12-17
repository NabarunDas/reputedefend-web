import { brandName, brandSiteUrl } from "@/lib/brand"
import { telloyaOrganizationId } from "@/lib/organization-json-ld"
import { callForwardingLanding } from "./landing"
import type { ProviderGuide } from "./types"

export function landingJsonLd() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      breadcrumbList([
        { name: "Home", path: "/" },
        { name: "Call forwarding", path: "/call-forwarding" },
      ]),
      {
        "@type": "FAQPage",
        "@id": `${brandSiteUrl}/call-forwarding#faq`,
        name: callForwardingLanding.seo.title,
        mainEntity: callForwardingLanding.faq.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: { "@type": "Answer", text: item.a },
        })),
      },
    ],
  }
}

export function providerJsonLd(guide: ProviderGuide) {
  const path = `/call-forwarding/${guide.slug}`
  const graph: Record<string, unknown>[] = [
    breadcrumbList([
      { name: "Home", path: "/" },
      { name: "Call forwarding", path: "/call-forwarding" },
      { name: guide.name, path },
    ]),
    {
      "@type": "TechArticle",
      headline: guide.seoTitle,
      description: guide.seoDescription,
      dateModified: guide.lastReviewed,
      author: { "@type": "Organization", "@id": telloyaOrganizationId, name: brandName, url: brandSiteUrl },
      publisher: { "@type": "Organization", "@id": telloyaOrganizationId, name: brandName, url: brandSiteUrl },
      about: guide.name,
    },
  ]

  const verifiedSteps = guide.setupSteps.filter(Boolean)
  const hasPublishedCode = guide.actions.some((action) => action.activate && !action.confirmationRequired)
  if (hasPublishedCode && verifiedSteps.length > 0) {
    graph.push({
      "@type": "HowTo",
      name: `Set unanswered-call forwarding on ${guide.name}`,
      description: guide.recommendedForTelloya,
      step: verifiedSteps.map((text, index) => ({
        "@type": "HowToStep",
        position: index + 1,
        text,
      })),
    })
  }

  return { "@context": "https://schema.org", "@graph": graph }
}

function breadcrumbList(items: { name: string; path: string }[]) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: `${brandSiteUrl}${item.path}`,
    })),
  }
}
