import { describe, expect, it } from "vitest"
import {
  DEV_CUSTOMER_PORTAL_HREF,
  PRODUCTION_CUSTOMER_PORTAL_HREF,
} from "../../../lib/customer-portal-href"
import { getCustomerPortalHref } from "./customer-portal"

const developPreview = {
  VERCEL_ENV: "preview",
  VERCEL_GIT_COMMIT_REF: "develop",
}

describe("Telloya Customer Portal destination", () => {
  it("sends develop Preview to the DEV portal even when TELLOYA_LAUNCHED is true", () => {
    expect(getCustomerPortalHref({
      ...developPreview,
      TELLOYA_LAUNCHED: "true",
    })).toBe(DEV_CUSTOMER_PORTAL_HREF)
    expect(getCustomerPortalHref({
      ...developPreview,
      TELLOYA_LAUNCHED: "true",
    })).not.toBe(PRODUCTION_CUSTOMER_PORTAL_HREF)
  })

  it("publishes Production only when VERCEL_ENV is production", () => {
    expect(getCustomerPortalHref({ VERCEL_ENV: "production" })).toBe(PRODUCTION_CUSTOMER_PORTAL_HREF)
    expect(getCustomerPortalHref({
      VERCEL_ENV: "production",
      TELLOYA_LAUNCHED: "false",
    })).toBe(PRODUCTION_CUSTOMER_PORTAL_HREF)
  })

  it("fails closed on non-approved previews instead of sending them to Production", () => {
    expect(getCustomerPortalHref({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "cursor/portal-isolation-8c12",
      TELLOYA_LAUNCHED: "true",
    })).toBeNull()
    expect(getCustomerPortalHref({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feature/test",
    })).toBeNull()
  })

  it("uses the approved DEV portal for local and Vercel development", () => {
    expect(getCustomerPortalHref({ VERCEL_ENV: "development" })).toBe(DEV_CUSTOMER_PORTAL_HREF)
    expect(getCustomerPortalHref({})).toBe(DEV_CUSTOMER_PORTAL_HREF)
  })

  it("fails closed on an unknown Vercel lane", () => {
    expect(getCustomerPortalHref({ VERCEL_ENV: "staging" })).toBeNull()
  })
})
