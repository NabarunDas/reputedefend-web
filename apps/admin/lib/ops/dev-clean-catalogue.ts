/**
 * Disposable clean-boot catalogue installer.
 *
 * Hosted DEV/Production must not import this against a live connection.
 * The disposable agreement is labelled and is not TELLOYA-REVIEW-2026-11-28-B.
 */

import {
  CLEAN_BOOT_CATALOGUE,
  DISPOSABLE_AGREEMENT_BODY,
  DISPOSABLE_AGREEMENT_CANCELLATION,
  DISPOSABLE_AGREEMENT_CONFIRMATIONS,
  DISPOSABLE_AGREEMENT_TITLE,
  DISPOSABLE_AGREEMENT_VERSION_REF,
  HOSTED_TELLOYA_AGREEMENT,
} from "./dev-clean-boot"

export type Sql = {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>
  exec(sql: string): Promise<unknown>
}

const confirmationsJson = JSON.stringify(DISPOSABLE_AGREEMENT_CONFIRMATIONS)

const agreementId = "0d51c1ea-0000-4000-8000-000000000001"
const planIds = {
  BASIC: "0d51c1ea-0000-4000-8000-000000000011",
  GROWTH: "0d51c1ea-0000-4000-8000-000000000012",
  PRO: "0d51c1ea-0000-4000-8000-000000000013",
} as const
const conditionIds = {
  BASIC: "0d51c1ea-0000-4000-8000-000000000021",
  GROWTH: "0d51c1ea-0000-4000-8000-000000000022",
  PRO: "0d51c1ea-0000-4000-8000-000000000023",
} as const

export function hostedAgreementBodyMatches(contentHash: string | null | undefined): boolean {
  return contentHash === HOSTED_TELLOYA_AGREEMENT.contentHash
}

export async function installCleanDevCatalogue(db: Sql, actorId: string): Promise<{ agreementHash: string }> {
  await db.query(
    `insert into public.product_catalogue(code, name, kind, status)
     values ('TELLOYA', 'Telloya', 'STANDALONE', 'DRAFT')
     on conflict (code) do nothing`,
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
      agreementId,
      DISPOSABLE_AGREEMENT_VERSION_REF,
      DISPOSABLE_AGREEMENT_TITLE,
      DISPOSABLE_AGREEMENT_BODY,
      DISPOSABLE_AGREEMENT_CANCELLATION,
      confirmationsJson,
      actorId,
    ],
  )

  let versionNumber = 0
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
      [planId, versionNumber, plan.tier, plan.amountMinor, DISPOSABLE_AGREEMENT_VERSION_REF],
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

  const hash = await db.query<{ content_hash: string }>(
    `select content_hash from public.commercial_agreement_versions where id = $1`,
    [agreementId],
  )
  return { agreementHash: hash.rows[0]?.content_hash ?? "" }
}

export const CLEAN_BOOT_ZERO_JOURNEY_SQL = [
  "select count(*)::int as n from public.customers",
  "select count(*)::int as n from public.enquiries",
  "select count(*)::int as n from public.cases",
  "select count(*)::int as n from public.quotes",
  "select count(*)::int as n from public.service_orders",
  "select count(*)::int as n from public.commercial_subscriptions",
  "select count(*)::int as n from public.communications",
  "select count(*)::int as n from admin_private.jobs",
  "select count(*)::int as n from admin_private.job_outbox",
] as const

export async function countScalar(db: Sql, sql: string): Promise<number> {
  const result = await db.query<{ n: number }>(sql)
  return Number(result.rows[0]?.n ?? 0)
}

export async function collectCleanBootValidation(db: Sql): Promise<{
  customers: number
  enquiries: number
  cases: number
  quotes: number
  serviceOrders: number
  subscriptions: number
  communications: number
  jobs: number
  outbox: number
  businesses: number
  locations: number
  onboardingRequests: number
  paymentReceipts: number
  paymentAttempts: number
  paymentObligations: number
  legalHolds: number
  privacyRequests: number
  adminIdentity: number
  enabledAdmin: number
  adminIdentityFn: string | null
  sellerVat: string | null
  telloyaAgreements: number
  approvedTelloyaPlans: number
  approvedConditions: number
  telloyaLocationComponents: number
  hostedAgreementClaim: number
  rlsAdminIdentity: boolean
  rlsCustomers: boolean
}> {
  const n = (sql: string) => countScalar(db, sql)
  const seller = await db.query<{ status: string }>(
    "select status from public.seller_vat_position order by effective_from desc limit 1",
  )
  const rlsAdmin = await db.query<{ relrowsecurity: boolean }>(
    "select relrowsecurity from pg_class where relname = 'admin_identity' and relnamespace = 'public'::regnamespace",
  )
  const rlsCustomers = await db.query<{ relrowsecurity: boolean }>(
    "select relrowsecurity from pg_class where relname = 'customers' and relnamespace = 'public'::regnamespace",
  )
  return {
    customers: await n("select count(*)::int as n from public.customers"),
    enquiries: await n("select count(*)::int as n from public.enquiries"),
    cases: await n("select count(*)::int as n from public.cases"),
    quotes: await n("select count(*)::int as n from public.quotes"),
    serviceOrders: await n("select count(*)::int as n from public.service_orders"),
    subscriptions: await n("select count(*)::int as n from public.commercial_subscriptions"),
    communications: await n("select count(*)::int as n from public.communications"),
    jobs: await n("select count(*)::int as n from admin_private.jobs"),
    outbox: await n("select count(*)::int as n from admin_private.job_outbox"),
    businesses: await n("select count(*)::int as n from public.businesses"),
    locations: await n("select count(*)::int as n from public.locations"),
    onboardingRequests: await n("select count(*)::int as n from public.onboarding_requests"),
    paymentReceipts: await n("select count(*)::int as n from public.payment_receipts"),
    paymentAttempts: await n("select count(*)::int as n from public.payment_attempts"),
    paymentObligations: await n("select count(*)::int as n from public.payment_obligations"),
    legalHolds: await n("select count(*)::int as n from public.legal_holds"),
    privacyRequests: await n("select count(*)::int as n from public.privacy_requests"),
    adminIdentity: await n("select count(*)::int as n from public.admin_identity"),
    enabledAdmin: await n("select count(*)::int as n from public.admin_identity where enabled"),
    adminIdentityFn: (await db.query<{ id: string | null }>("select public.admin_identity_id_v1() as id")).rows[0]?.id ?? null,
    sellerVat: seller.rows[0]?.status ?? null,
    telloyaAgreements: await n("select count(*)::int as n from public.commercial_agreement_versions where product_code = 'TELLOYA' and status = 'APPROVED'"),
    approvedTelloyaPlans: await n("select count(*)::int as n from public.plan_versions where product_code = 'TELLOYA' and status = 'APPROVED'"),
    approvedConditions: await n("select count(*)::int as n from public.commercial_plan_conditions where status = 'APPROVED'"),
    telloyaLocationComponents: await n("select count(*)::int as n from public.plan_components where component_code = 'TELLOYA' and scope = 'LOCATION' and quantity_limit = 1"),
    hostedAgreementClaim: Number(
      (
        await db.query<{ n: number }>(
          "select count(*)::int as n from public.commercial_agreement_versions where version_ref = $1",
          [HOSTED_TELLOYA_AGREEMENT.versionRef],
        )
      ).rows[0]?.n ?? 0,
    ),
    rlsAdminIdentity: rlsAdmin.rows[0]?.relrowsecurity === true,
    rlsCustomers: rlsCustomers.rows[0]?.relrowsecurity === true,
  }
}

export function assertCleanJourney(snapshot: Awaited<ReturnType<typeof collectCleanBootValidation>>): string[] {
  const failures: string[] = []
  const zeros: Array<[string, number]> = [
    ["customers", snapshot.customers],
    ["enquiries", snapshot.enquiries],
    ["cases", snapshot.cases],
    ["quotes", snapshot.quotes],
    ["serviceOrders", snapshot.serviceOrders],
    ["subscriptions", snapshot.subscriptions],
    ["communications", snapshot.communications],
    ["jobs", snapshot.jobs],
    ["outbox", snapshot.outbox],
    ["businesses", snapshot.businesses],
    ["locations", snapshot.locations],
    ["onboardingRequests", snapshot.onboardingRequests],
    ["paymentReceipts", snapshot.paymentReceipts],
    ["paymentAttempts", snapshot.paymentAttempts],
    ["paymentObligations", snapshot.paymentObligations],
    ["legalHolds", snapshot.legalHolds],
    ["privacyRequests", snapshot.privacyRequests],
  ]
  for (const [name, value] of zeros) {
    if (value !== 0) failures.push(`${name} expected 0, got ${value}`)
  }
  if (snapshot.adminIdentity !== 1) failures.push(`admin_identity expected 1, got ${snapshot.adminIdentity}`)
  if (snapshot.enabledAdmin !== 1) failures.push(`enabled admin expected 1, got ${snapshot.enabledAdmin}`)
  if (!snapshot.adminIdentityFn) failures.push("admin_identity_id_v1 expected a UUID")
  if (snapshot.sellerVat !== "NOT_VAT_REGISTERED") failures.push(`seller VAT expected NOT_VAT_REGISTERED, got ${snapshot.sellerVat}`)
  if (snapshot.telloyaAgreements !== 1) failures.push(`approved Telloya agreements expected 1, got ${snapshot.telloyaAgreements}`)
  if (snapshot.approvedTelloyaPlans !== 3) failures.push(`approved Telloya plans expected 3, got ${snapshot.approvedTelloyaPlans}`)
  if (snapshot.approvedConditions !== 3) failures.push(`approved conditions expected 3, got ${snapshot.approvedConditions}`)
  if (snapshot.telloyaLocationComponents !== 3) failures.push(`location components expected 3, got ${snapshot.telloyaLocationComponents}`)
  if (snapshot.hostedAgreementClaim !== 0) {
    failures.push("disposable boot must not claim hosted TELLOYA-REVIEW-2026-11-28-B")
  }
  if (!snapshot.rlsAdminIdentity) failures.push("admin_identity RLS expected")
  if (!snapshot.rlsCustomers) failures.push("customers RLS expected")
  return failures
}

/** PGlite-only. Hosted DEV must use Auth Admin API + bind-admin.sql, never this insert. */
export async function linkDisposableAdmin(db: Sql, authUserId: string): Promise<void> {
  await db.query(
    `insert into auth.users(id, email, email_confirmed_at)
     values ($1, 'admin@profilerelaunch.com', now())
     on conflict (id) do update set email = excluded.email, email_confirmed_at = excluded.email_confirmed_at`,
    [authUserId],
  )
  await db.query(
    `update public.admin_identity
     set auth_user_id = $1, enabled = true
     where singleton`,
    [authUserId],
  )
}
