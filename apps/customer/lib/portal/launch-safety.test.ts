import { readdirSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const customerRoot = new URL("../..", import.meta.url)
const repoRoot = new URL("../../../..", import.meta.url)

function files(directory: URL, match: (name: string) => boolean): string[] {
  const found: string[] = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue
    const next = new URL(`${entry.name}/`, directory)
    if (entry.isDirectory()) found.push(...files(next, match))
    else if (match(entry.name)) found.push(`${directory.pathname}${entry.name}`)
  }
  return found
}

const portalViews = files(new URL("app/portal/", customerRoot), name => name.endsWith(".tsx") && !name.includes(".test."))

function hrefs(source: string) {
  return [...source.matchAll(/href=(?:\{`([^`]+)`\}|"([^"]+)"|'([^']+)')/g)].map(match => match[1] || match[2] || match[3])
}

function allowedPortalHref(href: string) {
  return [
    /^\/portal$/,
    /^\/portal\/cases$/,
    /^\/portal\/cases\?view=(?:active|previous|all)$/,
    /^\/portal\/cases\?view=\$\{[^}]+\}$/,
    /^\/portal\/cases\?view=\$\{[^}]+\}\&before=\$\{[^}]+\}\&ref=\$\{[^}]+\}$/,
    /^\/portal\/cases\/\$\{[^}]+\}$/,
    /^\/portal\/cases\/\$\{[^}]+\}\/(?:documents|service|payments|quotation)$/,
    /^\/portal\/cases\/\$\{destination\}\/service\$\{fragment\}$/,
    /^\/portal\/documents$/,
    /^\/portal\/payments$/,
    /^\/portal\/payments\?product=telloya$/,
    /^\/portal\/payments\/receipt\?selector=\$\{[^}]+\}$/,
    /^\/portal\/payments\/commercial-receipt\?selector=\$\{[^}]+\}$/,
    /^\/portal\/payments\/invoice\?reference=\$\{[^}]+\}\&selector=\$\{[^}]+\}$/,
    /^\/portal\/guard$/,
    /^\/portal\/guard\/\$\{[^}]+\}$/,
    /^\/portal\/guard\/document\?selector=\$\{[^}]+\}$/,
    /^\/portal\/messages$/,
    /^\/portal\/messages\?product=telloya$/,
    /^\/portal\/messages\?before=\$\{[^}]+\}\&selector=\$\{[^}]+\}$/,
    /^\/portal\/messages\/\$\{[^}]+\}$/,
    /^\/portal\/messages#\$\{[^}]+\}$/,
    /^\/portal\/messages#case-\$\{item\.reference\}$/,
    /^\/portal\/account$/,
    /^\/portal\/products$/,
    /^\/portal\/onboarding$/,
    /^\/portal\/onboarding\/offer\/\$\{[^}]+\}$/,
    /^\/portal\/onboarding\/setup$/,
    /^\/portal\/onboarding\/setup\/visual(?:\?state=approval)?$/,
    /^\/portal\/onboarding\/setup\/\$\{[^}]+\}\/(?:questionnaire|connection|receptionist)$/,
    /^\/portal\/recovery$/,
    /^\/portal\/permissions$/,
    /^\/portal\/telloya$/,
    /^\/portal\/telloya\/(?:calls|enquiries|usage|settings)$/,
    /^\/portal\/telloya\/(?:calls|enquiries|usage|settings)\$\{[^}]+\}$/,
    /^\/portal\/telloya\/enquiries\/\$\{[^}]+\}$/,
    /^\/portal\/telloya\/enquiries\/\$\{[^}]+\}\$\{[^}]+\}$/,
    /^\/portal\/telloya\/enquiries\$\{[^}]+\}$/,
    /^\/portal\/telloya\/(?:calls|enquiries|usage)\?location=\$\{[^}]+\}$/,
    /^\/portal\/telloya\/visual(?:\?surface=\$\{[^}]+\})?$/,
    /^\/api\/portal\/documents\/download\?reference=\$\{[^}]+\}\&selector=\$\{[^}]+\}$/,
    /^\/api\/portal\/documents\/archive\?reference=\$\{[^}]+\}$/,
    /^\/api\/portal\/payments\/receipt\?selector=\$\{[^}]+\}$/,
    /^\/api\/portal\/payments\/commercial-receipt\?selector=\$\{[^}]+\}$/,
    /^\/api\/portal\/payments\/invoice\?reference=\$\{[^}]+\}\&selector=\$\{[^}]+\}$/,
    /^\/api\/portal\/payments\/invoice-document\?reference=\$\{[^}]+\}\&selector=\$\{[^}]+\}$/,
    /^\/api\/portal\/service\/quotation\?reference=\$\{[^}]+\}$/,
    /^\/api\/portal\/guard\/document\?selector=\$\{[^}]+\}$/,
  ].some(pattern => pattern.test(href))
}

describe("customer portal launch safety", () => {
  it("keeps portal links on real routes and out of query secrets", () => {
    const linkFiles = [
      ...portalViews,
      new URL("lib/portal/cases/model.ts", customerRoot).pathname,
      new URL("lib/portal/cases/workspace.ts", customerRoot).pathname,
      new URL("lib/portal/products/present.ts", customerRoot).pathname,
    ]
    const found = linkFiles.flatMap(file => {
      const source = readFileSync(file, "utf8")
      const templates = [...source.matchAll(/`(\/(?:portal|api\/portal)[^`]*)`/g)].map(match => match[1])
      return [...hrefs(source), ...templates].map(href => ({ file, href }))
    })
    const portalHrefs = found.filter(item => item.href.startsWith("/portal") || item.href.startsWith("/api/portal"))
    const rejected = portalHrefs.filter(item => !allowedPortalHref(item.href))
    expect(rejected).toEqual([])
    const joined = portalHrefs.map(item => item.href).join("\n")
    expect(joined).not.toMatch(/relaunch-guard|next=|email=|token=|otp=|secret=/i)
    expect(joined).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)
  })

  it("does not render portal content as HTML and does not host a marketing login form", () => {
    const markup = portalViews.map(file => readFileSync(file, "utf8")).join("\n")
    expect(markup).not.toContain("dangerouslySetInnerHTML")
    expect(markup).not.toMatch(/tabIndex=\{?[1-9]/)
    const marketing = [
      ...files(new URL("app/", repoRoot), name => name.endsWith(".tsx") && !name.includes(".test.")),
      ...files(new URL("components/", repoRoot), name => name.endsWith(".tsx") && !name.includes(".test.")),
    ]
    const leaked = marketing.filter(file => /href=["'`]\/login|type=["'`]password/.test(readFileSync(file, "utf8")))
    expect(leaked).toEqual([])
    const header = readFileSync(new URL("components/header.tsx", repoRoot), "utf8")
    expect(header).toContain("Customer login")
    expect(header).not.toMatch(/<form|type=["']password/)
  })

  it("keeps portal and invite unavailable copy off the action-lane Secure action phrase", () => {
    const closed = [
      new URL("app/page.tsx", customerRoot).pathname,
      new URL("app/login/page.tsx", customerRoot).pathname,
      new URL("app/login/invite/[token]/page.tsx", customerRoot).pathname,
      new URL("app/login/invite/continue/page.tsx", customerRoot).pathname,
    ].map(file => readFileSync(file, "utf8")).join("\n")
    expect(closed).not.toMatch(/Secure action/)
    expect(closed).toMatch(/Customer portal unavailable/)
    expect(closed).toMatch(/invitation is not available right now/)
  })

  it("keeps messages and account read-only and the portal gate exact", () => {
    const messages = readFileSync(new URL("app/portal/messages/messages-view.tsx", customerRoot), "utf8")
    const account = readFileSync(new URL("app/portal/account/account-view.tsx", customerRoot), "utf8")
    const config = readFileSync(new URL("lib/portal/config.ts", customerRoot), "utf8")
    expect(messages).not.toMatch(/<textarea|<input|compose/i)
    expect(account).not.toMatch(/<textarea|<input|admin_record_save_v1|admin_contact_verify_v1/)
    expect(config).toContain('process.env.CUSTOMER_PORTAL_ENABLED === "true"')
    expect(config).not.toMatch(/process\.env\.CUSTOMER_AUTH_ENABLED/)
    const views = portalViews.map(file => readFileSync(file, "utf8")).join("\n")
    expect(views).not.toMatch(/\b(RPC|UUID|webhook)\b|service role|\boperator\b/i)
    const settings = readFileSync(new URL("app/portal/telloya/telloya-view.tsx", customerRoot), "utf8")
    expect(settings).not.toMatch(/>Contact support</)
    expect(settings).toMatch(/Email us about changes/)
    expect(settings).toMatch(/>View messages</)
    const connection = readFileSync(new URL("app/portal/onboarding/setup/[reference]/connection/connection-form.tsx", customerRoot), "utf8")
    expect(connection).not.toMatch(/message Telloya from this portal/)
    expect(connection).toMatch(/email Telloya rather than sending another sales enquiry/)
  })

  it("wraps long portal text and respects reduced motion at the recorded widths", () => {
    const css = readFileSync(new URL("app/globals.css", customerRoot), "utf8")
    expect(css).toContain("overflow-x: clip")
    expect(css).toContain("overflow-wrap: anywhere")
    expect(css).toContain("@media (prefers-reduced-motion: reduce)")
    expect(css).toContain("@media (max-width: 359px)")
    expect(css).toContain("@media (max-width: 480px)")
    expect(css).toContain("@media (min-width: 768px)")
    expect(css).toContain("@media (min-width: 1024px)")
    expect(css).toMatch(/\.portal-nav-list[\s\S]*overflow-x: auto/)
    expect(css).toMatch(/@media \(max-width: 480px\) \{[\s\S]*\.portal-nav-list \{[^}]*flex-wrap: wrap/)
    expect(css).toContain("scroll-margin-inline: 1rem")
    expect(css).toMatch(/\.payments-page h1,[\s\S]*\.messages-page h1,[\s\S]*scroll-margin-top:\s*5\.75rem/)
    const nav = readFileSync(new URL("app/portal/portal-nav.tsx", customerRoot), "utf8")
    const portalLink = readFileSync(new URL("components/portal-link.tsx", customerRoot), "utf8")
    expect(nav).toContain("<PortalLink ")
    expect(portalLink).toContain("<Link ")
    expect(portalLink).toContain("<a ")
    expect(nav).not.toContain("tabIndex={-1}")
  })
})
