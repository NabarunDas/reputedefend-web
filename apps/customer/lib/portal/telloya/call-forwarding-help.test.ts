import { afterEach, describe, expect, it, vi } from "vitest"
import {
  DEV_TELLOYA_MARKETING_ORIGIN,
  LOCAL_TELLOYA_MARKETING_ORIGIN,
  PRODUCTION_TELLOYA_MARKETING_ORIGIN,
  mapCarrierNameToGuideSlug,
  providerConnectionAssistance,
  resolveCallForwardingGuide,
  telloyaMarketingOrigin,
} from "./call-forwarding-help"

afterEach(() => vi.unstubAllEnvs())

describe("Call forwarding help destinations", () => {
  it("maps known carrier names to published guides and unknown names to the directory", () => {
    expect(mapCarrierNameToGuideSlug("EE")).toBe("ee")
    expect(mapCarrierNameToGuideSlug("O2")).toBe("o2")
    expect(mapCarrierNameToGuideSlug("Vodafone UK")).toBe("vodafone")
    expect(mapCarrierNameToGuideSlug("Tesco Mobile")).toBe("tesco-mobile")
    expect(mapCarrierNameToGuideSlug("BT Business")).toBe("bt-business")
    expect(mapCarrierNameToGuideSlug("Example Telecom")).toBeNull()
    expect(mapCarrierNameToGuideSlug("constructor")).toBeNull()
    expect(mapCarrierNameToGuideSlug("toString")).toBeNull()
    expect(mapCarrierNameToGuideSlug(null)).toBeNull()
  })

  it("uses environment-appropriate marketing origins", () => {
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "main")
    vi.stubEnv("NODE_ENV", "production")
    expect(telloyaMarketingOrigin()).toBe(PRODUCTION_TELLOYA_MARKETING_ORIGIN)

    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "develop")
    expect(telloyaMarketingOrigin()).toBe(DEV_TELLOYA_MARKETING_ORIGIN)

    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "cursor/feature")
    expect(telloyaMarketingOrigin()).toBe(PRODUCTION_TELLOYA_MARKETING_ORIGIN)

    vi.stubEnv("VERCEL_ENV", "")
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "")
    vi.stubEnv("NODE_ENV", "development")
    expect(telloyaMarketingOrigin()).toBe(LOCAL_TELLOYA_MARKETING_ORIGIN)
  })

  it("builds provider and directory hrefs without a sales enquiry path", () => {
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("NODE_ENV", "production")
    const ee = resolveCallForwardingGuide("EE")
    expect(ee.href).toBe("https://telloya.com/call-forwarding/ee")
    expect(ee.linkLabel).toBe("Open the EE guide")
    const directory = resolveCallForwardingGuide(null)
    expect(directory.href).toBe("https://telloya.com/call-forwarding")
    expect(directory.linkLabel).toMatch(/Help Centre/)
    expect(`${ee.href} ${directory.href}`).not.toMatch(/enquire/)
  })

  it("does not treat a handset guide or an inherited property name as a telephone provider", () => {
    expect(providerConnectionAssistance("iPhone").standing).toBe("handset")
    expect(providerConnectionAssistance("iPhone").suggestedLineType).toBeNull()
    expect(providerConnectionAssistance("Android").standing).toBe("handset")
    expect(providerConnectionAssistance("constructor").standing).toBe("unknown")
    expect(providerConnectionAssistance("O2").standing).toBe("unverified")
    expect(providerConnectionAssistance("EE").standing).toBe("confirmed")
    expect(providerConnectionAssistance("EE").suggestedLineType).toBe("mobile")
  })
})
