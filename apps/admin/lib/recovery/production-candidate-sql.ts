/**
 * Production restatements of reviewed SQL. Source files stay in
 * supabase/migrations unchanged. These transforms run only inside the
 * disposable PGlite candidate rehearsal.
 */

const EMPTY_TEST_NUMBER_RELEASES = `(SELECT NULL::uuid AS subscription_id, NULL::uuid AS location_id, NULL::bigint AS cycle_seq WHERE false)`

/**
 * Non-destructive restatement of `20261113120000`. Removes top-level
 * DROP TABLE / DROP FUNCTION of the offer-mail test allowlist, then uses
 * CREATE TABLE IF NOT EXISTS. Later offer-mail functions still declare
 * those table types. Zero addresses are seeded.
 */
export function offerMailAllowlistProductionSql(source: string): string {
  let sql = source
  sql = sql.replace(/^DROP TABLE IF EXISTS[\s\S]*?;\n/gm, "")
  sql = sql.replace(
    /^DROP FUNCTION IF EXISTS (?:public|admin_private)\.telloya_offer_mail_test_[\s\S]*?;\n/gm,
    "",
  )
  sql = sql.replace(
    /CREATE TABLE admin_private\.(telloya_offer_mail_test_owner_grants|telloya_offer_mail_test_recipients)/g,
    "CREATE TABLE IF NOT EXISTS admin_private.$1",
  )
  if (/DROP\s+TABLE\s+IF\s+EXISTS/i.test(sql)) {
    throw new Error("offer-mail restatement still contains DROP TABLE IF EXISTS")
  }
  if (/DROP FUNCTION IF EXISTS (?:public|admin_private)\.telloya_offer_mail_test_/.test(sql)) {
    throw new Error("offer-mail restatement still drops the test-allowlist functions at the prelude")
  }
  return `-- Production restatement of 20261113120000: CREATE TABLE IF NOT EXISTS; table drops removed.\n${sql}`
}

/**
 * Production restatement of receptionist reapproval. Omits
 * `admin_private.commercial_test_number_releases` DDL and DML. Cycle SQL
 * treats that relation as empty so a later test-number release cannot start
 * a Production cycle. Connection-test release tables are unchanged.
 */
export function receptionistReapprovalProductionSql(source: string): string {
  let sql = source
  sql = sql.replace(/ALTER TABLE admin_private\.commercial_test_number_releases[\s\S]*?;\n/g, "")
  sql = sql.replace(/CREATE INDEX commercial_test_number_releases_cycle_idx[\s\S]*?;\n/g, "")
  sql = sql.replace(
    /\n\s*UNION ALL\n\s*SELECT 'release', id, created_at\n\s*FROM admin_private\.commercial_test_number_releases\n/g,
    "\n",
  )
  sql = sql.replace(
    /\n\s*ELSIF rec\.kind = 'release' THEN\n\s*UPDATE admin_private\.commercial_test_number_releases[\s\S]*?WHERE id = rec\.id;\n/g,
    "\n",
  )
  sql = sql.replace(
    /FROM admin_private\.commercial_test_number_releases release/g,
    `FROM ${EMPTY_TEST_NUMBER_RELEASES} release`,
  )
  if (sql.includes("commercial_test_number_releases")) {
    throw new Error("receptionist restatement still names commercial_test_number_releases")
  }
  return `-- Production restatement of 20261223180000: omits DEV test-number release table.\n${sql}`
}
