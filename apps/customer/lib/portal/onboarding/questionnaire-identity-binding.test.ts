import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  questionnaireIdentityBinding,
  sameQuestionnaireIdentityBinding,
} from "./questionnaire-identity-binding"

const origin = "https://customer.profilerelaunch.com"
const customerA = {
  customerId: "11111111-1111-4111-8111-111111111111",
  authUserId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
}
const customerB = {
  customerId: "22222222-2222-4222-8222-222222222222",
  authUserId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
}
const reference = "VC-26-W6WUPJ"

beforeEach(() => {
  vi.stubEnv("CUSTOMER_PORTAL_ENABLED", "true")
  vi.stubEnv("CUSTOMER_ORIGIN", origin)
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co")
  vi.stubEnv("SUPABASE_SECRET_KEY", "test-secret")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
})
afterEach(() => vi.unstubAllEnvs())

describe("questionnaire identity binding", () => {
  it("binds customer and auth identity to the reference and rejects a different identity on the same selector", () => {
    const original = questionnaireIdentityBinding({ ...customerA, reference })
    const same = questionnaireIdentityBinding({ ...customerA, reference })
    const otherCustomer = questionnaireIdentityBinding({ ...customerB, reference })
    const otherAuth = questionnaireIdentityBinding({
      customerId: customerA.customerId,
      authUserId: customerB.authUserId,
      reference,
    })
    expect(original).toMatch(/^[a-f0-9]{64}$/)
    expect(sameQuestionnaireIdentityBinding(original!, same!)).toBe(true)
    expect(sameQuestionnaireIdentityBinding(original!, otherCustomer!)).toBe(false)
    expect(sameQuestionnaireIdentityBinding(original!, otherAuth!)).toBe(false)
    expect(JSON.stringify(original)).not.toMatch(/11111111|aaaaaaaa|customerId|authUserId/)
  })
})
