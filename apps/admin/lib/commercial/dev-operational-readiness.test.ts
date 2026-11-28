import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const readiness = readFileSync(new URL("../../../../docs/customer-platform/03A-03-03-02-08-dev-operational-readiness.md", import.meta.url), "utf8")
const prerequisites = readFileSync(new URL("../../../../docs/customer-platform/03A-03-03-02-08-02-dev-test-prerequisites.md", import.meta.url), "utf8")
const commercial = readFileSync(new URL("../../../../docs/telloya/phase-c/commercial-readiness.md", import.meta.url), "utf8")

describe("controlled Retell DEV operational readiness", () => {
  it("records the applied initiation file and the DEV-only provider variables", () => {
    expect(commercial).not.toContain("unapplied initiation file")
    expect(commercial).toContain("`20261106200000_admin_commercial_initiate_agent_test_call_v1.sql` was applied once to DEV.")
    expect(readiness).toContain("TELLOYA_RETELL_DEV_API_KEY")
    expect(readiness).toContain("TELLOYA_RETELL_PRODUCTION_API_KEY")
    expect(readiness).toContain("ADMIN_COMMERCIAL_INITIATE_AGENT_TEST_CALL_ENABLED")
    expect(readiness).toContain("retell-client-js-sdk")
    expect(readiness).toContain("3.0.4")
    expect(readiness).toContain("POST https://api.retellai.com/v3/create-web-call")
    expect(readiness).toContain("600 seconds")
    expect(readiness).toContain("`pendingMigrations()` lists `20261128120000_commercial_recurring_billing_v1.sql` then `20261128130000_telloya_inbound_admission_usage_ingest_v1.sql` then `20261128140000_telloya_commercial_checkout_country_eligibility_v1.sql`")
    expect(readiness).toContain("`20261128120000`")
    expect(readiness).toContain("`20261128130000`")
    expect(readiness).toContain("`20261128140000`")
    expect(readiness).toContain("`20261113120000`")
    expect(readiness).toContain("I understand this controlled web call may incur a provider usage charge.")
    expect(readiness).toContain("max_call_duration_ms")
    expect(prerequisites).toContain("TELLOYA_ENQUIRY_ENABLED")
    expect(prerequisites).toContain("CUSTOMER_COMMERCIAL_PAYMENT_SETTLEMENT_ENABLED")
    expect(prerequisites).toContain("max_call_duration_ms")
    expect(prerequisites).toContain("300000")
    expect(prerequisites).toContain("GET https://api.retellai.com/get-agent/{agent_id}?version={integer}")
    expect(prerequisites).toContain("not ready for that call")
  })
})
