/**
 * Restore owner-approved Telloya + shared ProfileRelaunch catalogue on a disposable DB.
 * Hosted Admin execution uses the authenticated command + operator-applied restore RPC.
 * Never installs TELLOYA-OPS-DEV-R1-DISPOSABLE. Never invents solicitor sign-off.
 */

import { randomUUID } from "node:crypto"
import { CLEAN_BOOT_CATALOGUE } from "./dev-clean-boot"
import {
  APPROVED_TELLOYA_AGREEMENT_ID,
  APPROVED_TELLOYA_BODY_SHA256,
  HOSTED_TELLOYA_AGREEMENT,
  SHARED_AGREEMENT_VERSIONS,
  SHARED_PRICE_SEEDS,
  loadApprovedTelloyaPackage,
} from "./dev-clean-r2"
import { type Sql } from "./dev-clean-catalogue"

/** New-environment attribution for the omnibus row. Not a solicitor confirmation sentence. */
export const OMNIBUS_RESTORE_EVIDENCE =
  "OPS-DEV-R2 restore of already solicitor-approved PS-2026-10-14.2 on profilerelaunch-clean-dev. New environment attribution."

export function ownerRestoreEvidence(versionId: string): string {
  return `OPS-DEV-R2 restore of already owner-approved ${versionId} wording on profilerelaunch-clean-dev. Not solicitor confirmation.`
}

const planIds = {
  BASIC: "34a60592-d948-4f11-9f11-731ff93bf011",
  GROWTH: "34a60592-d948-4f11-9f11-731ff93bf012",
  PRO: "34a60592-d948-4f11-9f11-731ff93bf013",
} as const
const conditionIds = {
  BASIC: "34a60592-d948-4f11-9f11-731ff93bf021",
  GROWTH: "34a60592-d948-4f11-9f11-731ff93bf022",
  PRO: "34a60592-d948-4f11-9f11-731ff93bf023",
} as const

export async function installApprovedTelloyaCatalogue(db: Sql, actorId: string): Promise<{ contentHash: string; bodySha256: string }> {
  const pack = loadApprovedTelloyaPackage()
  const confirmationsJson = JSON.stringify(pack.confirmations)
  await db.query(
    `insert into public.product_catalogue(code, name, kind, status)
     values ('TELLOYA', 'Telloya', 'STANDALONE', 'APPROVED')
     on conflict (code) do update
       set status = 'APPROVED', updated_at = now()
       where public.product_catalogue.status <> 'RETIRED'`,
  )
  await db.query(
    `insert into public.commercial_agreement_versions(
       id, product_code, version_ref, title, body_text, cancellation_text, content_hash,
       required_confirmations, status, approved_by, approved_at
     )
     select $1, 'TELLOYA', $2, $3, $4, $5,
       admin_private.commercial_agreement_hash_v1('TELLOYA', $2, $3, $4, $5, $6::jsonb),
       $6::jsonb, 'APPROVED', $7, now()
     where not exists (
       select 1 from public.commercial_agreement_versions
       where product_code = 'TELLOYA' and version_ref = $2
     )`,
    [
      APPROVED_TELLOYA_AGREEMENT_ID,
      pack.versionRef,
      pack.title,
      pack.body,
      pack.cancellation,
      confirmationsJson,
      actorId,
    ],
  )

  let versionNumber = 92000
  for (const plan of CLEAN_BOOT_CATALOGUE.plans) {
    versionNumber += 1
    const planId = planIds[plan.tier]
    await db.query(
      `insert into public.plan_versions(
         id, product_code, version_number, tier_code, status, effective_from, billing_cadence, currency,
         amount_minor, tax_behaviour, terms_ref
       )
       select $1, 'TELLOYA', $2, $3, 'DRAFT', now() - interval '1 day', 'MONTH', 'GBP', $4, 'NOT_APPLICABLE', $5
       where not exists (select 1 from public.plan_versions where id = $1)`,
      [planId, versionNumber, plan.tier, plan.amountMinor, pack.versionRef],
    )
    await db.query(
      `insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope)
       select $1, 'TELLOYA', $2, 'LOCATION'
       where not exists (
         select 1 from public.plan_components where plan_version_id = $1 and component_code = 'TELLOYA'
       )`,
      [planId, CLEAN_BOOT_CATALOGUE.locationCap],
    )
    await db.query(
      `insert into public.commercial_plan_conditions(
         id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
         base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
         status, approved_by, approved_at
       )
       select $1, $2, $3, $4, $5, false, $6, $7, $8,
         admin_private.commercial_plan_conditions_hash_v1($3, $5, false, $6, $7, $8),
         'APPROVED', $9, now()
       where not exists (select 1 from public.commercial_plan_conditions where plan_version_id = $2)`,
      [
        conditionIds[plan.tier],
        planId,
        plan.tier,
        plan.label,
        plan.includedMinutes,
        plan.amountMinor,
        CLEAN_BOOT_CATALOGUE.guardLocationMinor,
        CLEAN_BOOT_CATALOGUE.overagePerMinuteMinor,
        actorId,
      ],
    )
    await db.query(
      `update public.plan_versions
       set status = 'APPROVED', approved_by = $2, approved_at = now()
       where id = $1 and status = 'DRAFT'`,
      [planId, actorId],
    )
  }

  const stored = await db.query<{ content_hash: string }>(
    `select content_hash from public.commercial_agreement_versions where version_ref = $1`,
    [pack.versionRef],
  )
  return { contentHash: stored.rows[0]?.content_hash ?? "", bodySha256: pack.bodySha256 }
}

export async function restoreSharedAgreementApprovals(db: Sql, adminToken: string): Promise<{ statuses: string[] }> {
  const statuses: string[] = []
  const omnibus = await db.query<{ value: { status: string } }>(
    `select public.admin_confirm_paid_service_agreement_v1($1, $2::uuid, $3) as value`,
    [adminToken, randomUUID(), OMNIBUS_RESTORE_EVIDENCE],
  )
  statuses.push(omnibus.rows[0]?.value.status ?? "missing")
  for (const row of SHARED_AGREEMENT_VERSIONS.filter(item => item.kind === "owner")) {
    const result = await db.query<{ value: { status: string } }>(
      `select public.admin_record_owner_paid_service_agreement_approval_v1($1, $2::uuid, $3, $4) as value`,
      [adminToken, randomUUID(), row.versionId, ownerRestoreEvidence(row.versionId)],
    )
    statuses.push(result.rows[0]?.value.status ?? "missing")
  }
  return { statuses }
}

/**
 * Atomic disposable restore: one transaction for Telloya install + shared RPC re-approvals.
 * On any failure the whole unit rolls back. Safe to retry (idempotent inserts + RPC replay).
 */
export async function runApprovedCatalogueRestore(
  db: Sql,
  actorId: string,
  adminToken: string,
): Promise<{
  contentHash: string
  bodySha256: string
  statuses: string[]
  snapshot: Awaited<ReturnType<typeof collectApprovedConfigValidation>>
  failures: string[]
}> {
  await db.query("begin")
  try {
    const catalogue = await installApprovedTelloyaCatalogue(db, actorId)
    const shared = await restoreSharedAgreementApprovals(db, adminToken)
    const snapshot = await collectApprovedConfigValidation(db)
    const failures = assertApprovedConfig(snapshot)
    if (failures.length > 0) {
      await db.query("rollback")
      return { ...catalogue, statuses: shared.statuses, snapshot, failures }
    }
    await db.query("commit")
    return { ...catalogue, statuses: shared.statuses, snapshot, failures: [] }
  } catch (error) {
    try { await db.query("rollback") } catch { /* already aborted */ }
    throw error
  }
}

export async function collectApprovedConfigValidation(db: Sql) {
  const n = async (sql: string, params: unknown[] = []) =>
    Number((await db.query<{ n: number }>(sql, params)).rows[0]?.n ?? 0)
  const seller = await db.query<{ status: string }>(
    "select status from public.seller_vat_position order by effective_from desc limit 1",
  )
  const bodySha = await db.query<{ sha: string }>(
    `select encode(sha256(convert_to(body_text, 'UTF8')), 'hex') as sha
     from public.commercial_agreement_versions
     where version_ref = $1`,
    [HOSTED_TELLOYA_AGREEMENT.versionRef],
  )
  return {
    customers: await n("select count(*)::int as n from public.customers"),
    businesses: await n("select count(*)::int as n from public.businesses"),
    enquiries: await n("select count(*)::int as n from public.enquiries"),
    cases: await n("select count(*)::int as n from public.cases"),
    quotes: await n("select count(*)::int as n from public.quotes"),
    serviceOrders: await n("select count(*)::int as n from public.service_orders"),
    subscriptions: await n("select count(*)::int as n from public.commercial_subscriptions"),
    communications: await n("select count(*)::int as n from public.communications"),
    jobs: await n("select count(*)::int as n from admin_private.jobs"),
    paymentReceipts: await n("select count(*)::int as n from public.payment_receipts"),
    disposableAgreements: await n(
      "select count(*)::int as n from public.commercial_agreement_versions where version_ref = 'TELLOYA-OPS-DEV-R1-DISPOSABLE'",
    ),
    telloyaCatalogueStatus: (await db.query<{ status: string }>(
      "select status from public.product_catalogue where code = 'TELLOYA'",
    )).rows[0]?.status ?? null,
    telloyaApproved: await n(
      "select count(*)::int as n from public.commercial_agreement_versions where product_code = 'TELLOYA' and status = 'APPROVED' and version_ref = $1",
      [HOSTED_TELLOYA_AGREEMENT.versionRef],
    ),
    telloyaBodySha: bodySha.rows[0]?.sha ?? null,
    telloyaPlans: await n("select count(*)::int as n from public.plan_versions where product_code = 'TELLOYA' and status = 'APPROVED'"),
    telloyaConditions: await n("select count(*)::int as n from public.commercial_plan_conditions where status = 'APPROVED'"),
    sharedAgreements: await n("select count(*)::int as n from public.paid_service_agreement_catalogue"),
    sharedApproved: await n("select count(*)::int as n from public.paid_service_agreement_catalogue where status = 'APPROVED' and operative"),
    sharedPrices: await n("select count(*)::int as n from public.price_versions where status = 'APPROVED'"),
    sellerVat: seller.rows[0]?.status ?? null,
    rlsCustomers: (await db.query<{ relrowsecurity: boolean }>(
      "select relrowsecurity from pg_class where relname = 'customers' and relnamespace = 'public'::regnamespace",
    )).rows[0]?.relrowsecurity === true,
  }
}

export function assertApprovedConfig(snapshot: Awaited<ReturnType<typeof collectApprovedConfigValidation>>): string[] {
  const failures: string[] = []
  const zeros: Array<[string, number]> = [
    ["customers", snapshot.customers],
    ["businesses", snapshot.businesses],
    ["enquiries", snapshot.enquiries],
    ["cases", snapshot.cases],
    ["quotes", snapshot.quotes],
    ["serviceOrders", snapshot.serviceOrders],
    ["subscriptions", snapshot.subscriptions],
    ["communications", snapshot.communications],
    ["jobs", snapshot.jobs],
    ["paymentReceipts", snapshot.paymentReceipts],
    ["disposableAgreements", snapshot.disposableAgreements],
  ]
  for (const [name, value] of zeros) {
    if (value !== 0) failures.push(`${name} expected 0, got ${value}`)
  }
  if (snapshot.telloyaCatalogueStatus !== "APPROVED") {
    failures.push(`product_catalogue('TELLOYA') expected APPROVED, got ${snapshot.telloyaCatalogueStatus}`)
  }
  if (snapshot.telloyaApproved !== 1) failures.push(`approved Telloya -B expected 1, got ${snapshot.telloyaApproved}`)
  if (snapshot.telloyaBodySha !== APPROVED_TELLOYA_BODY_SHA256) failures.push("Telloya body SHA-256 mismatch on stored row")
  if (snapshot.telloyaPlans !== 3) failures.push(`Telloya plans expected 3, got ${snapshot.telloyaPlans}`)
  if (snapshot.telloyaConditions !== 3) failures.push(`Telloya conditions expected 3, got ${snapshot.telloyaConditions}`)
  if (snapshot.sharedAgreements !== SHARED_AGREEMENT_VERSIONS.length) {
    failures.push(`shared agreements expected ${SHARED_AGREEMENT_VERSIONS.length}, got ${snapshot.sharedAgreements}`)
  }
  if (snapshot.sharedApproved !== SHARED_AGREEMENT_VERSIONS.length) {
    failures.push(`operative shared agreements expected ${SHARED_AGREEMENT_VERSIONS.length}, got ${snapshot.sharedApproved}`)
  }
  if (snapshot.sharedPrices !== SHARED_PRICE_SEEDS.length) {
    failures.push(`approved prices expected ${SHARED_PRICE_SEEDS.length}, got ${snapshot.sharedPrices}`)
  }
  if (snapshot.sellerVat !== "NOT_VAT_REGISTERED") failures.push(`seller VAT expected NOT_VAT_REGISTERED, got ${snapshot.sellerVat}`)
  if (!snapshot.rlsCustomers) failures.push("customers RLS expected")
  return failures
}
