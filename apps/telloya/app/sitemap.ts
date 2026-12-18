import type { MetadataRoute } from "next"
import { brandSiteUrl } from "@/lib/brand"
import { listSitemapPaths } from "@/lib/call-forwarding"
import { isSitePublic } from "@/lib/config"
import { telloyaManagedBusinessNumberEnabled } from "@/lib/managed-business-number"

export function telloyaSitemapDocument(
  indexable: boolean,
  includeBusinessNumber = telloyaManagedBusinessNumberEnabled(),
): MetadataRoute.Sitemap {
  if (!indexable) {
    return []
  }

  // /demo is an illustrative page. Indexing still depends on the launch check above.
  const routes = [
    "",
    "/how-it-works",
    "/demo",
    "/features",
    "/industries",
    "/pricing",
    "/relaunch-guard",
    ...(includeBusinessNumber ? ["/business-number"] : []),
    "/enquire",
    "/cookies",
    "/privacy",
    "/terms",
    ...listSitemapPaths(),
  ]

  return routes.map((route) => ({
    url: `${brandSiteUrl}${route}`,
    changeFrequency: "weekly" as const,
    priority: route === "" ? 1 : 0.8,
  }))
}

export default function sitemap(): MetadataRoute.Sitemap {
  return telloyaSitemapDocument(isSitePublic())
}
