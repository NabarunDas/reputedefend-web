import { readFileSync, readdirSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { findMigration, pendingMigrations } from "../recovery/manifest"
import {
  telloyaCatalogueProposal,
  telloyaDraftAgreement,
  telloyaDraftMarker,
  telloyaLocationPolicy,
  telloyaOwnerApprovedPolicy,
  telloyaProposedMonthlyMinor,
  telloyaTaxDecision,
  telloyaUnapprovedCustomRehearsal,
} from "./telloya-catalogue-proposal"

const agreementDoc = readFileSync(new URL("../../../../docs/telloya/phase-c/draft-customer-agreement.md", import.meta.url), "utf8")
const proposalDoc = readFileSync(new URL("../../../../docs/telloya/phase-c/catalogue-proposal.md", import.meta.url), "utf8")
const proposedSql = readFileSync(new URL("../../../../docs/telloya/phase-c/proposed-location-number-constraint.sql", import.meta.url), "utf8")
const lifecycleDoc = readFileSync(new URL("../../../../docs/telloya/phase-c/number-lifecycle.md", import.meta.url), "utf8")
const capMigration = readFileSync(new URL("../../../../supabase/migrations/20261106140000_telloya_standard_location_cap_v1.sql", import.meta.url), "utf8")
const migrations = readdirSync(new URL("../../../../supabase/migrations/", import.meta.url))

describe("Telloya catalogue proposal", () => {
  it("records the approved prices and the approved location policy", () => {
    expect(telloyaCatalogueProposal.prices).toEqual({
      basicMinor: 4900,
      basicMinutes: 120,
      growthMinor: 7900,
      growthMinutes: 300,
      proMinor: 12000,
      proMinutes: 500,
      guardLocationMinor: 999,
      managedBusinessNumberMinor: 999,
      managedBusinessNumberRoutingMinutes: 1000,
      overagePerMinuteMinor: 25,
    })
    expect(telloyaCatalogueProposal.currency).toBe("GBP")
    expect(Object.values(telloyaCatalogueProposal.prices)).not.toContain(telloyaUnapprovedCustomRehearsal.amountMinor)
    expect(telloyaLocationPolicy.status).toBe("APPROVED")
    expect(telloyaLocationPolicy.approvedOn).toBe("2026-11-06")
    expect(telloyaLocationPolicy.standardLocations).toBe(1)
    expect(telloyaLocationPolicy.standardNumbers).toBe(1)
    expect(telloyaLocationPolicy.selectedAlternative).toBe("one-location-standard")
    expect(telloyaLocationPolicy.alternatives.map(item => item.id)).toEqual([
      "one-location-standard",
      "several-locations-same-price",
      "price-per-location",
      "unlimited-locations",
    ])
    expect(telloyaLocationPolicy.missingConstraints.map(item => item.id)).toEqual([
      "number-correction-keeps-previous-reservation",
    ])
    expect(telloyaTaxDecision.status).toBe("OWNER_POLICY_APPROVED_TECHNICAL_PENDING")
    expect(telloyaTaxDecision.productionTaxBehaviour).toBeNull()
    expect(telloyaTaxDecision.localDraftPlaceholder).toBe("EXCLUSIVE")
    expect(telloyaTaxDecision.ukNotVatRegisteredPolicy).toMatch(/not VAT-registered/)
    expect(telloyaTaxDecision.internationalPolicy).toMatch(/country/)
    expect(telloyaTaxDecision.statement).not.toContain("NOT_APPLICABLE is the production")
  })

  it("prices Guard per confirmed location and does not price a Custom quotation", () => {
    expect(telloyaProposedMonthlyMinor("BASIC", 0)).toBe(4900)
    expect(telloyaProposedMonthlyMinor("GROWTH", 0)).toBe(7900)
    expect(telloyaProposedMonthlyMinor("GROWTH", 1)).toBe(8899)
    expect(telloyaProposedMonthlyMinor("GROWTH", 2)).toBe(9898)
    expect(telloyaProposedMonthlyMinor("PRO", 1)).toBe(12999)
    expect(telloyaProposedMonthlyMinor("BASIC", 0, true)).toBe(5899)
    expect(telloyaProposedMonthlyMinor("GROWTH", 0, true)).toBe(8899)
    expect(telloyaProposedMonthlyMinor("PRO", 0, true)).toBe(12999)
    expect(telloyaProposedMonthlyMinor("BASIC", 1, true)).toBe(6898)
    expect(telloyaProposedMonthlyMinor("GROWTH", 1, true)).toBe(9898)
    expect(telloyaProposedMonthlyMinor("PRO", 1, true)).toBe(13998)
    expect(() => telloyaProposedMonthlyMinor("GROWTH", 1.5)).toThrow(/whole number/)
    expect(telloyaUnapprovedCustomRehearsal).toMatchObject({
      status: "NOT AN APPROVED PRICE",
      locations: 2,
      numbers: 2,
      amountMinor: 25000,
    })
  })

  it("keeps the draft agreement and the constraint proposal out of the migration chain", () => {
    expect(telloyaDraftAgreement.body.startsWith(telloyaDraftMarker)).toBe(true)
    expect(telloyaDraftAgreement.body).not.toContain("TEST ONLY")
    expect(telloyaDraftAgreement.body).toContain("do not roll over")
    expect(telloyaDraftAgreement.body).toContain("OWNER_APPROVED on 7 November 2026")
    expect(telloyaDraftAgreement.body).toContain("LEGAL_REVIEW_REQUIRED")
    expect(telloyaDraftAgreement.body).toContain("not make this Telloya Service Agreement legally approved")
    expect(telloyaOwnerApprovedPolicy).toMatchObject({
      status: "OWNER_APPROVED",
      approvedOn: "2026-11-07",
      minutesRollover: false,
      overageRateMinor: 25,
      agreementStatus: "LEGAL_REVIEW_REQUIRED",
      partialMinuteBilling: { status: "REVIEW_BEFORE_CHARGE" },
    })
    expect(telloyaDraftAgreement.body).toContain("£0.25 per minute")
    expect(telloyaDraftAgreement.body).toContain("£9.99")
    expect(telloyaDraftAgreement.confirmations.map(item => item.key)).toEqual([
      "business_authority",
      "recurring_payment",
      "forwarding_duty",
    ])
    expect(agreementDoc).toContain(telloyaDraftAgreement.body)
    expect(agreementDoc).toContain("not approved for a customer")
    expect(proposalDoc).toContain("20261106003939")
    expect(proposalDoc).toContain("115")
    expect(proposalDoc).toContain("OWNER DECISION REQUIRED")
    expect(proposalDoc).toContain("Do not insert the `TELLOYA-TEST-` fixture")
    expect(proposalDoc).toContain("**Approved.**")
    expect(proposalDoc).toContain("standard-tier-cap-applied-on-dev")
    expect(proposalDoc).toContain("number-correction-keeps-previous-reservation")
    expect(proposalDoc).toContain(telloyaUnapprovedCustomRehearsal.statement)
    expect(proposedSql).toContain("must not be applied")
    expect(proposedSql).not.toContain("DELETE FROM admin_private.commercial_provider_number_owners")
    expect(lifecycleDoc).toContain("PROVIDER_CONFIRMED")
    expect(lifecycleDoc).toContain("Operator attestation is not provider confirmation")
    expect(capMigration).toContain("standard Telloya plan includes exactly one location")
    expect(capMigration).toContain("approved plan financial fields are immutable")
    expect(capMigration).toContain("approved Telloya plan requires one Telloya location component")
    expect(capMigration).toContain("overlapping approved plan versions are not allowed")
    expect(capMigration).toContain("Do not apply 20261106140000 to DEV")
    expect(capMigration).not.toContain("DELETE FROM admin_private.commercial_provider_number_owners")
    expect(migrations).toContain("20261106140000_telloya_standard_location_cap_v1.sql")
    expect(migrations).not.toContain("proposed-location-number-constraint.sql")
    expect(migrations).toContain("20261106120000_admin_commercial_verify_agent_test_call_v1.sql")
        expect(pendingMigrations().map(entry => entry.filename)).toEqual(["20261214000000_telloya_setup_handover_projection_v1.sql", "20261214120000_commercial_subscription_lifecycle_reads_v1.sql", "20261218230000_telloya_managed_business_number_v1.sql", "20261219180000_telloya_enquiry_connection_preference_v1.sql", "20261220120000_telloya_offer_email_managed_number_v1.sql", "20261220180000_telloya_prepare_offer_managed_number_v1.sql", "20261220190000_telloya_offer_mail_managed_number_v1.sql", "20261220200000_customer_offer_eligibility_managed_number_v1.sql", "20261220210000_telloya_connection_agreement_v1.sql", "20261221120000_telloya_issued_offer_revision_v1.sql", "20261221140000_telloya_payment_prepare_managed_number_v1.sql", "20261221180000_telloya_post_payment_setup_v1.sql", "20261222120000_telloya_setup_defect_remediation_v1.sql", "20261222180000_telloya_mbn_provisioning_progress_v1.sql", "20261222210000_telloya_dev_test_number_release_v1.sql", "20261223120000_telloya_setup_activation_readiness_v1.sql", "20261223140000_telloya_customer_journey_polish_v1.sql", "20261223180000_telloya_receptionist_reapproval_v1.sql", "20261223200000_telloya_operational_e2e_v1.sql", "20261223210000_telloya_activation_lifecycle_v1.sql", "20261224120000_telloya_operational_inbound_caller_v1.sql", "20261224180000_telloya_e2e_remediation_v1.sql"])
    expect(findMigration("20261106200000_admin_commercial_initiate_agent_test_call_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
  })
})
