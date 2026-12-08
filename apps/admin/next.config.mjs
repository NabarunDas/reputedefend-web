import { existsSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { adminContentSecurityPolicy, controlledTestContentSecurityPolicy } from "../../lib/security/content-security-policy.mjs"
import { blockedBrowserPermissions, controlledTestBrowserPermissions, controlledTestPermissionSources } from "../../lib/security/permissions-policy.mjs"

const repositoryRoot = fileURLToPath(new URL("../..", import.meta.url))

// The header probe writes this marker so its dev server can use its own
// dist directory beside one that is already running. The file is absent in
// deployment, and the value cannot point outside `.next`.
function headerProbeDist() {
  if (process.env.NODE_ENV === "production") return undefined
  const marker = "/tmp/reputedefend-admin-header-probe-dist"
  if (!existsSync(marker)) return undefined
  const value = readFileSync(marker, "utf8").trim()
  return /^\.next\/[a-z0-9-]+$/.test(value) ? value : undefined
}

const probeDist = headerProbeDist()

const config = {
  ...(probeDist ? { distDir: probeDist } : {}),
  poweredByHeader: false,
  // next dev blocks hydration from 127.0.0.1 unless the host is named here.
  allowedDevOrigins: ["127.0.0.1"],
  outputFileTracingRoot: repositoryRoot,
  turbopack: { root: repositoryRoot },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
        { key: "Cache-Control", value: "private, no-store, max-age=0" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Strict-Transport-Security", value: "max-age=63072000" },
        { key: "Permissions-Policy", value: blockedBrowserPermissions },
        // The customer app keeps the private policy unchanged. Admin adds only
        // https://profilerelaunch.com for the public logo in stored email HTML.
        // No other external image host is allowed. The sandboxed preview stays
        // opaque. The other cross-origin browser request is the presigned
        // evidence upload to S3. Inline event handlers stay blocked. Script
        // eval is added only while NODE_ENV is development.
        { key: "Content-Security-Policy", value: adminContentSecurityPolicy() },
      ],
    },
    // Listed after the catch-all so these documents replace Permissions-Policy
    // and Content-Security-Policy. Next keeps one value per header name. A
    // second Content-Security-Policy would be enforced as well, and the
    // stricter connect-src would still block signalling.
    ...controlledTestPermissionSources.map(source => ({
      source,
      headers: [
        { key: "Permissions-Policy", value: controlledTestBrowserPermissions },
        { key: "Content-Security-Policy", value: controlledTestContentSecurityPolicy() },
      ],
    })),
    ]
  },
}

export default config
