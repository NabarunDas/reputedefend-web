/**
 * Full-chain upgrade regression for public monitoring intake identity.
 * Seeds a portal-verified customer on explicit checkpoint 20270101180000,
 * applies only overlay 20270101200000, then calls the actual
 * create_monitoring_request_v1.
 * This does not connect to hosted DEV or Production, apply hosted DDL, enable
 * MONITORING_PERSISTENCE_ENABLED, or rewrite historical records.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, applyUpgrade, preparePlatform } from "../recovery/harness"
import { appliedMigrationHead, migrationHead } from "../recovery/manifest"

const PRE_OVERLAY_CHECKPOINT = "20270101180000"

const db = new PGlite()

const verifier = "c10d7160-0000-4000-8000-0000000000a7"
const alexAuth = "c10d7160-0000-4000-8000-0000000000d4"
const alex = "c10d7160-0000-4000-8000-0000000000a1"
const business = "c10d7160-0000-4000-8000-000000000011"
const location = "c10d7160-0000-4000-8000-000000000021"
const historicalRequest = "c10d7160-0000-4000-8000-000000000045"
const historicalSubmission = "c10d7160-0000-4000-8000-000000000046"

const canonicalName = "Verified Harbour Owner"
const canonicalEmail = "verified.harbour.upgrade@example.com"
const canonicalPhone = "+44 7700 900111"
const historicalSnapshot = {
  fullName: canonicalName,
  email: canonicalEmail,
  phone: canonicalPhone,
  source: "start-monitoring",
  marker: "PRE_OVERLAY_MONITORING_IDENTITY",
}

type MonitoringRow = {
  monitoring_request_id: string
  customer_id: string
  business_id: string
  location_id: string
  status: string
  was_existing: boolean
  customer_communication_id: string | null
  customer_communication_status: string | null
  customer_communication_recipient: string | null
  internal_communication_id: string | null
  internal_communication_status: string | null
  internal_communication_recipient: string | null
  intake_snapshot: {
    submittedContactName?: string
    submittedContactPhone?: string | null
    fullName?: string
    phone?: string
    email?: string
  }
}

type VerifiedIdentity = {
  customerId: string
  fullName: string
  email: string
  phone: string | null
  recordVersion: number
  updatedAt: string
  authUserId: string
  authEmail: string
  authConfirmed: boolean
  membershipStatus: string
  membershipVerifiedBy: string
  membershipEvidence: string
  emailVerifiedValue: string
  phoneVerifiedValue: string
  emailStillVerified: boolean
  phoneStillVerified: boolean
  historicalRequestId: string
  historicalStatus: string
  historicalSnapshot: unknown
  historicalCustomerId: string
}

async function loadIdentity(): Promise<VerifiedIdentity> {
  const customer = (await db.query<{
    id: string
    full_name: string
    email: string
    phone: string | null
    record_version: number
    updated_at: string
  }>(
    `select id, full_name, email, phone, record_version, updated_at::text as updated_at
     from public.customers where id = $1`,
    [alex],
  )).rows[0]
  const auth = (await db.query<{ id: string; email: string; confirmed: boolean }>(
    `select id, email, (email_confirmed_at is not null) as confirmed
     from auth.users where id = $1`,
    [alexAuth],
  )).rows[0]
  const membership = (await db.query<{
    status: string
    verified_by: string
    evidence: string
  }>(
    `select status, verified_by::text as verified_by, evidence
     from public.business_memberships
     where customer_id = $1 and business_id = $2`,
    [alex, business],
  )).rows[0]
  const proofs = (await db.query<{ channel: string; verified_value: string }>(
    `select channel, verified_value
     from public.customer_contact_verifications
     where customer_id = $1
     order by channel`,
    [alex],
  )).rows
  const verified = (await db.query<{ email_still_verified: boolean; phone_still_verified: boolean }>(
    `select
       exists(
         select 1
         from public.customer_contact_verifications v
         join public.customers c on c.id = v.customer_id
         where v.customer_id = $1 and v.channel = 'email' and v.verified_value = lower(c.email)
       ) as email_still_verified,
       exists(
         select 1
         from public.customer_contact_verifications v
         join public.customers c on c.id = v.customer_id
         where v.customer_id = $1 and v.channel = 'phone' and v.verified_value = c.phone
       ) as phone_still_verified`,
    [alex],
  )).rows[0]
  const historical = (await db.query<{
    id: string
    status: string
    intake_snapshot: unknown
    customer_id: string
  }>(
    `select id, status, intake_snapshot, customer_id
     from public.monitoring_requests where id = $1`,
    [historicalRequest],
  )).rows[0]
  return {
    customerId: customer.id,
    fullName: customer.full_name,
    email: customer.email,
    phone: customer.phone,
    recordVersion: customer.record_version,
    updatedAt: customer.updated_at,
    authUserId: auth.id,
    authEmail: auth.email,
    authConfirmed: auth.confirmed,
    membershipStatus: membership.status,
    membershipVerifiedBy: membership.verified_by,
    membershipEvidence: membership.evidence,
    emailVerifiedValue: proofs.find(row => row.channel === "email")?.verified_value ?? "",
    phoneVerifiedValue: proofs.find(row => row.channel === "phone")?.verified_value ?? "",
    emailStillVerified: verified.email_still_verified,
    phoneStillVerified: verified.phone_still_verified,
    historicalRequestId: historical.id,
    historicalStatus: historical.status,
    historicalSnapshot: historical.intake_snapshot,
    historicalCustomerId: historical.customer_id,
  }
}

async function seedVerifiedCustomer(): Promise<void> {
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${verifier}', 'admin@profilerelaunch.com', now()),
      ('${alexAuth}', '${canonicalEmail}', now());
    insert into public.customers(id, full_name, email, phone) values
      ('${alex}', '${canonicalName}', '${canonicalEmail}', '${canonicalPhone}');
    insert into public.businesses(id, display_name) values
      ('${business}', 'Verified Harbour Clinic');
    insert into public.locations(id, business_id, country, location_name) values
      ('${location}', '${business}', 'United Kingdom', 'Harbour Street');
  `)
  await db.query(
    `insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
     values ($1,'email',$2,$3,'Verified from a live call with the customer.'),
            ($1,'phone',$4,$3,'Verified from a live call with the customer.')`,
    [alex, canonicalEmail, verifier, canonicalPhone],
  )
  await db.query(
    `insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence)
     values ($1,$2,'verified', now(), $3, 'Companies House match discussed on a live call.')`,
    [alex, business, verifier],
  )
  await db.query(
    `insert into public.monitoring_requests(
      id, submission_key, customer_id, business_id, location_id, status,
      number_of_locations, source, intake_snapshot, terms_accepted_at, submitted_at
    ) values ($1,$2,$3,$4,$5,'REQUESTED',1,'START_MONITORING',$6::jsonb, now(), now())`,
    [historicalRequest, historicalSubmission, alex, business, location, JSON.stringify(historicalSnapshot)],
  )
}

async function monitoring(options: {
  email: string
  name: string
  business: string
  phone?: string | null
  profile?: string
}) {
  const key = crypto.randomUUID()
  const profile = options.profile ?? "https://maps.google.com/?cid=harbour-upgrade"
  const snapshot = {
    fullName: options.name,
    email: options.email,
    phone: options.phone ?? "",
    businessName: options.business,
    country: "United Kingdom",
    websiteUrl: "",
    businessProfileUrl: profile,
    numberOfLocations: 1,
    termsAccepted: true,
    source: "start-monitoring",
  }
  const result = await db.query<MonitoringRow>(
    `select monitoring_request_id, customer_id, business_id, location_id, status,
            was_existing, customer_communication_id, customer_communication_status,
            customer_communication_recipient, internal_communication_id,
            internal_communication_status, internal_communication_recipient,
            intake_snapshot
     from public.create_monitoring_request_v1(
       $1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, true, $10::jsonb, 'ops@example.com'
     )`,
    [
      key,
      options.name,
      options.email,
      options.phone ?? null,
      options.business,
      "United Kingdom",
      null,
      profile,
      1,
      JSON.stringify(snapshot),
    ],
  )
  return { key, row: result.rows[0] }
}

let beforeOverlay: VerifiedIdentity
let afterOverlay: VerifiedIdentity
let overlayFilenames: string[] = []

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db, { through: PRE_OVERLAY_CHECKPOINT })
  await seedVerifiedCustomer()
  beforeOverlay = await loadIdentity()
  const upgraded = await applyUpgrade(db, PRE_OVERLAY_CHECKPOINT, { stopBefore: "20270102120000" })
  overlayFilenames = upgraded.applied.map(item => item.entry.filename)
  afterOverlay = await loadIdentity()
}, 180000)

afterAll(async () => {
  await db.close()
})

describe("monitoring intake identity upgrade harness", () => {
  it("starts from explicit checkpoint 20270101180000 and applies only the identity overlay", () => {
    expect(PRE_OVERLAY_CHECKPOINT).toBe("20270101180000")
    expect(appliedMigrationHead.version).toBe("20270102140000")
    expect(appliedMigrationHead.appliedToDev).toBe(true)
    expect(migrationHead.filename).toBe("20270102160000_customer_guard_subscription_authority_current_v1.sql")
    expect(migrationHead.appliedToDev).toBe(false)
    expect(overlayFilenames).toEqual(["20270101200000_monitoring_preserve_customer_identity_v1.sql"])
  })

  it("does not rewrite a portal-verified identity or historical request when the overlay is applied", () => {
    expect(afterOverlay).toEqual(beforeOverlay)
    expect(afterOverlay).toMatchObject({
      customerId: alex,
      fullName: canonicalName,
      email: canonicalEmail,
      phone: canonicalPhone,
      recordVersion: 1,
      authUserId: alexAuth,
      authEmail: canonicalEmail,
      authConfirmed: true,
      membershipStatus: "verified",
      membershipVerifiedBy: verifier,
      membershipEvidence: "Companies House match discussed on a live call.",
      emailVerifiedValue: canonicalEmail,
      phoneVerifiedValue: canonicalPhone,
      emailStillVerified: true,
      phoneStillVerified: true,
      historicalRequestId: historicalRequest,
      historicalStatus: "REQUESTED",
      historicalSnapshot,
      historicalCustomerId: alex,
    })
  })

  it("keeps canonical verified identity when the actual RPC reuses the email after the overlay", async () => {
    const created = await monitoring({
      email: canonicalEmail,
      name: "Harbour QA Two Contact",
      business: "Harbour QA Two",
      phone: "+44 7700 900222",
    })
    const afterRpc = await loadIdentity()
    expect(afterRpc).toEqual(afterOverlay)
    expect(created.row.customer_id).toBe(alex)
    expect(created.row.monitoring_request_id).not.toBe(historicalRequest)
    expect(created.row.business_id).not.toBe(business)
    expect(created.row.was_existing).toBe(false)
    expect(created.row.status).toBe("REQUESTED")
    expect(created.row.intake_snapshot.submittedContactName).toBe("Harbour QA Two Contact")
    expect(created.row.intake_snapshot.submittedContactPhone).toBe("+44 7700 900222")
    expect(created.row.intake_snapshot.fullName).toBe("Harbour QA Two Contact")
    expect(created.row.intake_snapshot.email).toBe(canonicalEmail)
    expect(created.row.customer_communication_recipient).toBe(canonicalEmail)
    expect(created.row.customer_communication_status).toBe("PENDING")
    expect(created.row.internal_communication_recipient).toBe("ops@example.com")
    expect(created.row.internal_communication_status).toBe("PENDING")

    const customer = (await db.query<{ full_name: string; email: string; phone: string | null }>(
      "select full_name, email, phone from public.customers where id = $1",
      [alex],
    )).rows[0]
    expect(customer).toEqual({
      full_name: canonicalName,
      email: canonicalEmail,
      phone: canonicalPhone,
    })

    const requests = (await db.query<{ n: number }>(
      "select count(*)::int as n from public.monitoring_requests where customer_id = $1",
      [alex],
    )).rows[0]
    expect(requests.n).toBe(2)
    const historicalComms = (await db.query<{ n: number }>(
      "select count(*)::int as n from public.communications where monitoring_request_id = $1",
      [historicalRequest],
    )).rows[0]
    expect(historicalComms.n).toBe(0)
    const createdComms = (await db.query<{ n: number }>(
      "select count(*)::int as n from public.communications where monitoring_request_id = $1",
      [created.row.monitoring_request_id],
    )).rows[0]
    expect(createdComms.n).toBe(2)
  })
})
