import { existsSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const idleGuard = readFileSync(new URL("../apps/customer/app/portal/idle-guard.tsx", import.meta.url), "utf8")
const adminLoading = readFileSync(new URL("../apps/admin/app/loading.tsx", import.meta.url), "utf8")
const customerError = readFileSync(new URL("../apps/customer/app/error.tsx", import.meta.url), "utf8")
const telloyaError = readFileSync(new URL("../apps/telloya/app/error.tsx", import.meta.url), "utf8")
const connectivity = readFileSync(new URL("./connectivity-notice.tsx", import.meta.url), "utf8")
const search = readFileSync(new URL("../apps/admin/app/search/page.tsx", import.meta.url), "utf8")
const directory = readFileSync(new URL("../apps/telloya/app/call-forwarding/directory.tsx", import.meta.url), "utf8")

describe("core UI states applicability", () => {
  it("covers the genuine missing loading, error, checking, offline and zero-search surfaces", () => {
    expect(adminLoading).toContain("Preparing this workspace page.")
    expect(customerError).toContain("We couldn’t load this page")
    expect(telloyaError).toContain("We couldn’t load this page")
    expect(idleGuard).toContain("Checking your session.")
    expect(idleGuard).not.toMatch(/if \(phase === "checking"\) return null/)
    expect(connectivity).toContain("You’re offline. Check your connection and try again.")
    expect(connectivity).toContain("is-clear")
    expect(connectivity).toContain("navigator.onLine")
    expect(connectivity).not.toContain("localStorage")
    expect(connectivity).not.toContain("serviceWorker")
    expect(readFileSync(new URL("../components/case-intake-form.tsx", import.meta.url), "utf8")).toContain("ConnectivityNotice")
    expect(readFileSync(new URL("../components/start-monitoring-form.tsx", import.meta.url), "utf8")).toContain("ConnectivityNotice")
    expect(search).toContain("Clear search")
    expect(search).toContain("Some search sources could not be read")
    expect(directory).toContain("Reset filters")
    expect(directory).toContain('document.getElementById("provider-search")?.focus()')
    expect(idleGuard).toContain("PORTAL_SESSION_CONFIRM_TIMEOUT_MS")
    expect(readFileSync(new URL("../apps/customer/app/portal/telloya/enquiry-review-form.tsx", import.meta.url), "utf8")).toContain("Saving reviewed…")
    expect(readFileSync(new URL("../apps/customer/app/portal/onboarding/offer/[selector]/payment-form.tsx", import.meta.url), "utf8")).toContain("Opening secure payment…")
    expect(readFileSync(new URL("../apps/customer/app/portal/onboarding/setup/[reference]/connection/connection-form.tsx", import.meta.url), "utf8")).toContain("Saving confirmation…")
  })

  it("does not invent a favourite control or a hold-to-confirm gesture", () => {
    expect(existsSync(new URL("./liquid-heart.tsx", import.meta.url))).toBe(false)
    expect(idleGuard).not.toContain("hold-to-confirm")
    expect(search).not.toContain("hold-to-confirm")
    expect(directory).not.toContain("hold-to-confirm")
  })
})
