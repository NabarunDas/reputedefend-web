import { readFileSync, readdirSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { findMigration, pendingMigrations } from "../recovery/manifest"
import { ADMIN_RECENT_SIGN_IN_MESSAGE } from "./reauth-copy"

const root = new URL("../../../../", import.meta.url)
const migrationName = "20261024085235_admin_recent_signin_30m_v1.sql"
const replaced = [
  "public.admin_record_save_v1",
  "public.admin_contact_verify_v1",
  "public.admin_membership_save_v1",
  "public.admin_authorization_command_v1",
  "public.admin_manager_access_command_v1",
  "public.admin_revoke_session_v1",
  "public.admin_catalogue_command_v1",
  "public.admin_job_replay_v1",
  "public.admin_dev_stripe_one_shot_claim_v1",
  "admin_private.admin_payment_command_core_v1",
  "public.payment_prepare_invoice_v1",
  "admin_private.guard_activate_v1",
  "admin_private.guard_issue_price_change_v1",
  "admin_private.guard_schedule_cancellation_v1",
  "admin_private.guard_undo_cancellation_v1",
  "admin_private.guard_request_immediate_cancellation_v1",
  "admin_private.guard_approve_refund_v1",
  "admin_private.guard_approve_immediate_cancellation_v1",
  "admin_private.guard_approve_credit_v1",
  "admin_private.guard_map_provider_price_v1",
  "admin_private.settings_reauth_ok_v1",
] as const

function read(path: string) {
  return readFileSync(new URL(path, root), "utf8")
}

describe("the Admin 30-minute recent-sign-in migration", () => {
  const sql = read(`supabase/migrations/${migrationName}`)

  it("replaces the audited functions and no unrelated timer", () => {
    expect(findMigration(migrationName)).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    // The location cap 20261106140000 is the DEV ledger head.
    // The test-call file 20261106120000 is applied immediately before it.
    // Do not replay 20261106140000. Do not apply 20261106140000 to Production.
    // Do not replay 20261106120000. Do not apply 20261106120000 to Production.
    // Forwarding instructions 20261106003939 were applied once.
    // Begin setup, preferences, AI configuration, the tier catalogue, the Guard add-on, and number allocation are applied earlier.
    // Do not replay 20261106003939. Do not apply 20261106003939 to Production.
    // Do not replay 20261105130000. Do not apply 20261105130000 to Production.
    // Do not replay 20261105120000. Do not apply 20261105120000 to Production.
    // Do not replay 20261104220000. Do not apply 20261104220000 to Production.
    // Do not replay 20261104190000. Do not apply it to Production.
        expect(pendingMigrations().map(entry => entry.filename)).toEqual(["20261214000000_telloya_setup_handover_projection_v1.sql", "20261214120000_commercial_subscription_lifecycle_reads_v1.sql", "20261218230000_telloya_managed_business_number_v1.sql", "20261219180000_telloya_enquiry_connection_preference_v1.sql", "20261220120000_telloya_offer_email_managed_number_v1.sql", "20261220180000_telloya_prepare_offer_managed_number_v1.sql", "20261220190000_telloya_offer_mail_managed_number_v1.sql", "20261220200000_customer_offer_eligibility_managed_number_v1.sql", "20261220210000_telloya_connection_agreement_v1.sql", "20261221120000_telloya_issued_offer_revision_v1.sql", "20261221140000_telloya_payment_prepare_managed_number_v1.sql", "20261221180000_telloya_post_payment_setup_v1.sql", "20261222120000_telloya_setup_defect_remediation_v1.sql", "20261222180000_telloya_mbn_provisioning_progress_v1.sql", "20261222210000_telloya_dev_test_number_release_v1.sql", "20261223120000_telloya_setup_activation_readiness_v1.sql", "20261223140000_telloya_customer_journey_polish_v1.sql", "20261223180000_telloya_receptionist_reapproval_v1.sql", "20261223200000_telloya_operational_e2e_v1.sql", "20261223210000_telloya_activation_lifecycle_v1.sql", "20261224120000_telloya_operational_inbound_caller_v1.sql", "20261224180000_telloya_e2e_remediation_v1.sql"])
    expect(findMigration("20261106200000_admin_commercial_initiate_agent_test_call_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    const created = sql.split("\n").filter(line => line.startsWith("CREATE OR REPLACE FUNCTION ") || line.startsWith("CREATE FUNCTION "))
    expect(created.map(line => line.replace(/^CREATE OR REPLACE FUNCTION |^CREATE FUNCTION /, "").split("(")[0])).toEqual([...replaced])
    expect(sql).not.toContain("interval '5 minutes'")
    expect(sql).not.toContain("job_backoff")
    expect(sql).not.toContain("48 hours 5 minutes")
    expect(sql).toContain("interval '30 minutes'")
    expect(sql).toContain("created_at >= now() - interval '30 minutes'")
    expect(sql).toContain("last_seen_at>now()-interval '30 minutes'")
  })

  it("leaves historical definitions and the already-applied email claim unchanged", () => {
    const historical = read("supabase/migrations/20260917183422_admin_client_workspace_v1.sql")
    expect(historical).toContain("interval '5 minutes'")
    const supersededEmail = read("supabase/migrations/20261022172455_quote_offer_email_v1.sql")
    expect(supersededEmail).toContain("interval '5 minutes'")
    const appliedEmail = read("supabase/migrations/20261023221042_dev_email_recent_login_30m_v1.sql")
    expect(appliedEmail).toContain("interval '30 minutes'")
    expect(appliedEmail).not.toContain("interval '5 minutes'")
    expect(sql).not.toMatch(/CREATE(?: OR REPLACE)? FUNCTION public\.admin_dev_send_email_claim_v1/)
  })

  it("uses one recent-sign-in sentence in Admin commands and screens", () => {
    expect(ADMIN_RECENT_SIGN_IN_MESSAGE).toBe(
      "For security, sign in again if your last Admin sign-in was more than 30 minutes ago.",
    )
    const allowed = new Set([
      "apps/admin/lib/evidence/storage.test.ts",
      "apps/admin/lib/evidence/command.test.ts",
      "apps/admin/lib/communications/database.test.ts",
    ])
    const hits: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(new URL(dir, root))) {
        const path = `${dir}${name}`
        if (name === "node_modules" || name === ".next") continue
        const statPath = new URL(path, root)
        try {
          const listed = readdirSync(statPath)
          walk(`${path}/`)
          void listed
        } catch {
          if (!/\.(ts|tsx|md)$/.test(name)) continue
          const relative = path.replace(/^\.\//, "")
          if (allowed.has(relative)) continue
          const recentSignInPhrase = ["five", "minutes"].join(" ")
          if (read(path).toLowerCase().includes(recentSignInPhrase)) hits.push(relative)
        }
      }
    }
    walk("apps/admin/")
    expect(hits).toEqual([])
  })
})
