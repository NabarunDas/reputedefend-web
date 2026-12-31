/**
 * Isolated PGlite coverage for the unapplied Telloya customer-email SQL
 * proposal. Does not connect to hosted DEV or Production and does not apply
 * the proposal to the migration ledger.
 */
import { readFileSync } from "node:fs"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { TELLOYA_PAYMENT_CONFIRMATION_LIVE_OFF, TELLOYA_PAYMENT_CONFIRMATION_OPENING } from "./telloya-payment"
import { composeTelloyaOfferEmail, TELLOYA_OFFER_COMPOSER_CONTRACT_V2 } from "./telloya-offer"
import { TELLOYA_SETUP_CATALOGUE_PROPOSAL } from "./telloya-setup-catalogue-proposal"

const proposal = readFileSync(
  new URL("../../docs/admin/20261231220000_telloya_customer_email_copy_draft_v1.sql", import.meta.url),
  "utf8",
)
const paymentSource = readFileSync(
  new URL("../../supabase/migrations/20261221180000_telloya_post_payment_setup_v1.sql", import.meta.url),
  "utf8",
)
const offerSource = readFileSync(
  new URL("../../supabase/migrations/20261223200000_telloya_operational_e2e_v1.sql", import.meta.url),
  "utf8",
)

const DEVELOP_ORIGIN = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"
const OFFER_HREF = `${DEVELOP_ORIGIN}/portal/onboarding/offer/VC-26-T49EBU`

function extractMarked(sql: string, begin: string, end: string) {
  const start = sql.indexOf(begin)
  const stop = sql.indexOf(end)
  if (start < 0 || stop < 0) throw new Error(`missing markers ${begin}`)
  return sql.slice(start + begin.length, stop).trim()
}

const PRELUDE = `
CREATE SCHEMA IF NOT EXISTS admin_private;
CREATE TABLE admin_private.communication_templates (
  template_key text NOT NULL,
  version integer NOT NULL,
  name text NOT NULL,
  subject_template text NOT NULL,
  body_text_template text NOT NULL,
  status text NOT NULL,
  reason text,
  PRIMARY KEY (template_key, version)
);
CREATE FUNCTION admin_private.telloya_offer_html_v1(p_value text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$
  SELECT replace(replace(replace(replace(replace(coalesce(p_value, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'), '''', '&#39;');
$fn$;
CREATE FUNCTION admin_private.telloya_offer_managed_display_v1(p_managed_text text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT CASE
    WHEN nullif(btrim(coalesce(p_managed_text, '')), '') IS NULL THEN NULL
    WHEN p_managed_text LIKE 'Managed Business Number included at %'
      THEN 'Included at ' || substr(p_managed_text, char_length('Managed Business Number included at ') + 1)
    ELSE p_managed_text
  END
$$;
CREATE FUNCTION admin_private.telloya_offer_composer_contract_id_v1() RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $fn$ SELECT 'TELLOYA_OFFER_COMPOSER_CONTRACT_V2'::text; $fn$;
CREATE FUNCTION admin_private.telloya_payment_confirmation_origin_ok_v1(p_origin text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT p_origin IS NOT NULL
    AND p_origin ~ '^https://profilerelaunch-customer-git-develop-[a-z0-9-]+\\.vercel\\.app$';
$$;
`

function seedBaseSql() {
  return TELLOYA_SETUP_CATALOGUE_PROPOSAL.map(row => `
    INSERT INTO admin_private.communication_templates (
      template_key, version, name, subject_template, body_text_template, status, reason
    ) VALUES (
      '${row.templateKey}',
      ${row.expectedBaseVersion},
      '${row.name.replaceAll("'", "''")}',
      '${row.expectedBaseSubject.replaceAll("'", "''")}',
      $seed$${row.expectedBaseBody}$seed$,
      'DRAFT',
      'verified base'
    );
  `).join("\n")
}

async function freshDb() {
  const db = new PGlite()
  await db.exec(PRELUDE)
  return db
}

describe("unapplied Telloya customer email SQL proposal", () => {
  const db = new PGlite()

  beforeAll(async () => {
    await db.exec(PRELUDE)
    await db.exec(seedBaseSql())
    await db.exec(proposal)
  }, 30_000)

  afterAll(async () => {
    await db.close()
  })

  it("keeps the proposal out of supabase/migrations and does not approve rows", () => {
    expect(proposal).toContain("Unapplied DRAFT proposal only")
    expect(proposal).toContain("CREATE OR REPLACE FUNCTION admin_private.telloya_payment_confirmation_compose_v1(")
    expect(proposal).toContain("CREATE OR REPLACE FUNCTION admin_private.telloya_offer_compose_v1(")
    expect(proposal).toContain("p_managed_text text DEFAULT NULL")
    expect(proposal).not.toContain("telloya_offer_mail_compose_v2")
    expect(proposal).not.toMatch(/status\s*=\s*'APPROVED'/)
    expect(proposal).toContain("'DRAFT'")
    expect(proposal).toContain("fingerprint=sha256:2f93f390e5429ada0ffc7746ee99ae1c0ab4d44edaeac8687dd8337f8b8d507b")
  })

  it("inserts explicit DRAFT versions once and is repeat-safe", async () => {
    const first = await db.query<{ template_key: string; version: number; status: string }>(
      `SELECT template_key, version, status
       FROM admin_private.communication_templates
       ORDER BY template_key, version`,
    )
    await db.exec(proposal)
    const second = await db.query<{ template_key: string; version: number; status: string }>(
      `SELECT template_key, version, status
       FROM admin_private.communication_templates
       ORDER BY template_key, version`,
    )
    expect(second.rows).toEqual(first.rows)
    expect(first.rows.every(row => row.status === "DRAFT")).toBe(true)
    for (const row of TELLOYA_SETUP_CATALOGUE_PROPOSAL) {
      expect(first.rows).toContainEqual({
        template_key: row.templateKey,
        version: row.proposedVersion,
        status: "DRAFT",
      })
    }
    expect(first.rows.some(row => row.template_key === "TELLOYA_CONNECTION_READY" && row.version === 2)).toBe(true)
  })

  it("fails when CONNECTION_READY is missing and when an approved row would change", async () => {
    const missing = await freshDb()
    await missing.exec(seedBaseSql())
    await missing.exec(`DELETE FROM admin_private.communication_templates WHERE template_key = 'TELLOYA_CONNECTION_READY'`)
    await expect(missing.exec(proposal)).rejects.toThrow(/missing catalogue key\(s\): TELLOYA_CONNECTION_READY/)
    await missing.close()

    const approved = await freshDb()
    await approved.exec(seedBaseSql())
    await approved.exec(`UPDATE admin_private.communication_templates SET status = 'APPROVED' WHERE template_key = 'SETUP_CONSULTATION_ARRANGED'`)
    await expect(approved.exec(proposal)).rejects.toThrow(/approved\/retired row\(s\) must not change/)
    await approved.close()

    const drifted = await freshDb()
    await drifted.exec(seedBaseSql())
    await drifted.exec(`UPDATE admin_private.communication_templates SET body_text_template = 'changed' WHERE template_key = 'SETUP_CONSULTATION_ARRANGED' AND version = 1`)
    await expect(drifted.exec(proposal)).rejects.toThrow(/drifted from verified base/)
    await drifted.close()
  })

  it("composes payment confirmation with the TypeScript opening and keeps live-off, amounts, origin and escaping", async () => {
    const composed = (await db.query<{ value: { subject: string; text: string; html: string } }>(
      `SELECT admin_private.telloya_payment_confirmation_compose_v1(
        $1, 'Basic', '£49.00', NULL, NULL, '£49.00', 'pi_dev_preview', 'Alex Owner'
      ) AS value`,
      [DEVELOP_ORIGIN],
    )).rows[0].value
    expect(composed.subject).toBe("Your Telloya payment is confirmed")
    expect(composed.text).toContain(TELLOYA_PAYMENT_CONFIRMATION_OPENING)
    expect(composed.html).toContain("Let&#39;s get your receptionist ready for your business.")
    expect(composed.text).toContain(TELLOYA_PAYMENT_CONFIRMATION_LIVE_OFF)
    expect(composed.text).toContain("£49.00")
    expect(composed.text).toContain("pi_dev_preview")
    expect(composed.text).toContain(`${DEVELOP_ORIGIN}/portal/onboarding/setup`)
    expect(composed.text).toContain(`${DEVELOP_ORIGIN}/portal/payments`)
    expect(composed.text).toContain("Hello Alex Owner,")
    expect(composed.text).not.toContain("now answering")
    expect(composed.html).toContain("<!-- TELLOYA_PAYMENT_CONFIRMATION_V1 -->")

    const unnamed = (await db.query<{ value: { text: string } }>(
      `SELECT admin_private.telloya_payment_confirmation_compose_v1(
        $1, 'Basic', '£49.00', NULL, NULL, '£49.00', 'pi_dev_preview', NULL
      ) AS value`,
      [DEVELOP_ORIGIN],
    )).rows[0].value
    expect(unnamed.text).toContain("Hello,")
    expect(unnamed.text).not.toContain("Hello null")

    const escaped = (await db.query<{ value: { html: string; text: string } }>(
      `SELECT admin_private.telloya_payment_confirmation_compose_v1(
        $1, 'Basic', '£49.00', NULL, NULL, '£49.00', '<pi>', 'A & B'
      ) AS value`,
      [DEVELOP_ORIGIN],
    )).rows[0].value
    expect(escaped.html).toContain("A &amp; B")
    expect(escaped.html).toContain("&lt;pi&gt;")
    expect(escaped.text).toContain("A & B")

    const withAddon = (await db.query<{ value: { text: string } }>(
      `SELECT admin_private.telloya_payment_confirmation_compose_v1(
        $1, 'Basic', '£49.00', '£9.99', 'Relaunch Guard: £29.00', '£88.99', 'pi_dev_preview', 'Alex Owner'
      ) AS value`,
      [DEVELOP_ORIGIN],
    )).rows[0].value
    expect(withAddon.text).toContain("Managed Business Number: £9.99")
    expect(withAddon.text).toContain("Relaunch Guard: £29.00")
    expect(withAddon.text).toContain("£88.99")

    expect((await db.query<{ value: unknown }>(
      `SELECT admin_private.telloya_payment_confirmation_compose_v1(
        'https://evil.example', 'Basic', '£49.00', NULL, NULL, '£49.00', 'pi_dev_preview', 'Alex'
      ) AS value`,
    )).rows[0].value).toBeNull()
    expect((await db.query<{ value: unknown }>(
      `SELECT admin_private.telloya_payment_confirmation_compose_v1(
        $1, NULL, '£49.00', NULL, NULL, '£49.00', 'pi_dev_preview', 'Alex'
      ) AS value`,
      [DEVELOP_ORIGIN],
    )).rows[0].value).toBeNull()
  })

  it("composes offer SQL fallback with TS openings and next steps without changing the contract", async () => {
    const issued = (await db.query<{ value: { subject: string; text: string; html: string; composerContract: string; composerVersion: number } }>(
      `SELECT admin_private.telloya_offer_compose_v1(
        'TY-26-2MJESY', 'Alex Owner', 'Growth', '300 AI receptionist minutes',
        '£79.00', 'Not included', '£88.99', NULL, false, $1, $2
      ) AS value`,
      [OFFER_HREF, "Managed Business Number included at £9.99 / month with 1,000 mobile routing minutes"],
    )).rows[0].value
    const ts = composeTelloyaOfferEmail({
      enquiryRef: "TY-26-2MJESY",
      customerName: "Alex Owner",
      planLabel: "Growth",
      minutesText: "300 AI receptionist minutes",
      basePrice: "£79.00",
      guardText: "Not included",
      totalPrice: "£88.99",
      managedNumberText: "Managed Business Number included at £9.99 / month with 1,000 mobile routing minutes",
      reviewHref: OFFER_HREF,
    })
    expect(issued.composerContract).toBe(TELLOYA_OFFER_COMPOSER_CONTRACT_V2)
    expect(issued.composerVersion).toBe(2)
    expect(issued.subject).toBe(ts?.subject)
    expect(issued.text).toContain("Thank you for sharing your requirements. We've put together your Telloya proposal for you to review.")
    expect(issued.text).toContain("Review the offer in the Customer Portal.")
    expect(issued.text).toContain("recurring payment consent.")
    expect(ts?.text).toContain("Thank you for sharing your requirements. We've put together your Telloya proposal for you to review.")
    expect(ts?.text).toContain("Review the offer in the Customer Portal.")
    expect(issued.html.startsWith("<!-- TELLOYA_OFFER_COMPOSER_CONTRACT_V2 -->")).toBe(true)
    expect(issued.text).not.toContain(TELLOYA_OFFER_COMPOSER_CONTRACT_V2)
    expect(issued.text).toContain("This link is not a payment link.")
    expect(issued.text).toContain("Included at £9.99")
    expect(issued.text).toContain(OFFER_HREF)
    expect(issued.text).toContain("Telloya — a ProfileRelaunch company")
    expect(issued.text).toContain("The Telloya team")
    expect(issued.text).not.toContain("now answering")

    const draft = (await db.query<{ value: { subject: string; text: string } }>(
      `SELECT admin_private.telloya_offer_compose_v1(
        'TY-26-2MJESY', NULL, 'Basic', '120 minutes',
        '£49.00', 'Not included', '£49.00', 'Note <script>', true, NULL, NULL
      ) AS value`,
    )).rows[0].value
    expect(draft.subject).toBe("[Draft estimate] Your Telloya proposal — TY-26-2MJESY")
    expect(draft.text).toContain("Here's an illustrative proposal based on the details you've shared.")
    expect(draft.text).toContain("Hello,")
    expect(draft.text).not.toContain("Managed Business Number")
    expect(draft.text).toContain("Custom details: Note <script>")

    const escaped = (await db.query<{ value: { html: string } }>(
      `SELECT admin_private.telloya_offer_compose_v1(
        'TY-26-2MJESY', 'A & B', 'Basic', '120 minutes',
        '£49.00', 'Not included', '£49.00', NULL, false, $1, NULL
      ) AS value`,
      [OFFER_HREF],
    )).rows[0].value
    expect(escaped.html).toContain("A &amp; B")
  })

  it("does not edit the applied payment or offer composer migrations", () => {
    expect(paymentSource).not.toContain("Thank you for choosing Telloya!")
    expect(offerSource).toContain("Review your offer in the Customer Portal.")
    expect(offerSource).not.toContain("Review the offer in the Customer Portal.")
    expect(extractMarked(proposal, "-- PAYMENT_COMPOSE_PROPOSAL_BEGIN", "-- PAYMENT_COMPOSE_PROPOSAL_END"))
      .toContain("telloya_payment_confirmation_compose_v1")
    expect(extractMarked(proposal, "-- OFFER_COMPOSE_PROPOSAL_BEGIN", "-- OFFER_COMPOSE_PROPOSAL_END"))
      .toContain("p_managed_text text DEFAULT NULL")
  })
})
