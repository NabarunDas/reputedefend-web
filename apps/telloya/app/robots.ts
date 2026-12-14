import type { MetadataRoute } from "next"
import { isSitePublic } from "@/lib/config"

export function telloyaRobotsDocument(indexable: boolean): MetadataRoute.Robots {
  if (!indexable) {
    return {
      rules: {
        userAgent: "*",
        disallow: "/",
      },
    }
  }

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [],
    },
    sitemap: "https://telloya.com/sitemap.xml",
  }
}

export default function robots(): MetadataRoute.Robots {
  return telloyaRobotsDocument(isSitePublic())
}
