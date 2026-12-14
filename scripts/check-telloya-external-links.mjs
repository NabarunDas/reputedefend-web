import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))
const sources = [
  "apps/telloya/lib/call-forwarding/providers.ts",
  "apps/telloya/lib/legal-notices.ts",
]

const urls = new Set()
for (const relative of sources) {
  const text = readFileSync(new URL(relative, `file://${root}/`), "utf8")
  for (const match of text.matchAll(/https:\/\/[^\s"'`]+/g)) {
    urls.add(match[0].replace(/[),.;]+$/, ""))
  }
}

const results = []
for (const url of [...urls].sort()) {
  try {
    const response = await fetch(url, {
      method: "HEAD",
      redirect: "follow",
      signal: AbortSignal.timeout(8000),
      headers: { "user-agent": "TelloyaMarketingLinkCheck/1.0" },
    })
    results.push({ url, status: response.status, ok: response.ok, finalUrl: response.url })
  } catch (error) {
    results.push({ url, ok: false, error: error instanceof Error ? error.name : "unknown" })
  }
}

const uncertain = results.filter((item) => !item.ok)
console.log(`Checked ${results.length} Telloya marketing outbound URLs. Uncertain: ${uncertain.length}`)
for (const item of uncertain) {
  console.log(`- ${item.url} ${item.status ?? item.error ?? "failed"}`)
}

if (process.argv.includes("--strict") && uncertain.length) {
  process.exit(1)
}
