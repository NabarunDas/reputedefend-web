import { describe, expect, it } from "vitest"
import {
  DEV_TELLOYA_MARKETING_ORIGIN,
  LOCAL_TELLOYA_MARKETING_ORIGIN,
  PRODUCTION_TELLOYA_MARKETING_ORIGIN,
  mapCarrierNameToGuideSlug,
  resolveCallForwardingGuide,
  telloyaMarketingOrigin,
} from "./call-forwarding-help"

describe("Call forwarding help destinations", () => {
  it("maps known carrier names to published guides and unknown names to the directory", () => {
    expect(mapCarrierNameToGuideSlug("EE")).toBe("ee")
    expect(mapCarrierNameToGuideSlug("O2")).toBe("o2")
    expect(mapCarrierNameToGuideSlug("Vodafone UK")).toBe("vodafone")
    expect(mapCarrierNameToGuideSlug("Tesco Mobile")).toBe("tesco-mobile")
    expect(mapCarrierNameToGuideSlug("BT Business")).toBe("bt-business")
    expect(mapCarrierNameToGuideSlug("Example Telecom")).toBeNull()
    expect(mapCarrierNameToGuideSlug(null)).toBeNull()
  })

  it("uses environment-appropriate marketing origins", () => {
    expect(telloyaMarketingOrigin({ VERCEL_ENV: "production", NODE_ENV: "production" })).toBe(PRODUCTION_TELLOYA_MARKETING_ORIGIN)
    expect(telloyaMarketingOrigin({ VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "develop" })).toBe(DEV_TELLOYA_MARKETING_ORIGIN)
    expect(telloyaMarketingOrigin({ VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "cursor/feature" })).toBe(PRODUCTION_TELLOYA_MARKETING_ORIGIN)
    expect(telloyaMarketingOrigin({ NODE_ENV: "development" })).toBe(LOCAL_TELLOYA_MARKETING_ORIGIN)
  })

  it("builds provider and directory hrefs without a sales enquiry path", () => {
    const ee = resolveCallForwardingGuide("EE", { VERCEL_ENV: "production" })
    expect(ee.href).toBe("https://telloya.com/call-forwarding/ee")
    expect(ee.linkLabel).toBe("Open the EE guide")
    const directory = resolveCallForwardingGuide(null, { VERCEL_ENV: "production" })
    expect(directory.href).toBe("https://telloya.com/call-forwarding")
    expect(directory.linkLabel).toMatch(/Help Centre/)
    expect(`${ee.href} ${directory.href}`).not.toMatch(/enquire/)
  })
})
