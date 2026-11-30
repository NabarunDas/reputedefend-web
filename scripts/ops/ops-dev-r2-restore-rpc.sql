-- OPS-DEV-R2 authenticated catalogue restore RPC (operator-applied, not a migration).
-- Apply once against profilerelaunch-clean-dev (zxrpyhqjlkkyjphctiam) after the 130-file
-- ledger and real Admin Auth bind. Do not run against rollback DEV or Production.
-- Pins approved Telloya fingerprints inside the function. Caller-supplied hashes are
-- not trusted alone. Re-approvals use new-environment attribution only.
--
-- Fail-closed target guard (required):
--   psql "$CLEAN_DEV_SUPABASE_DB_URL" -v ON_ERROR_STOP=1 \
--     -c "select set_config('ops.dev_r2_target_project_ref','zxrpyhqjlkkyjphctiam', false)" \
--     -f scripts/ops/ops-dev-r2-restore-rpc.sql

DO $guard$
DECLARE
  claimed text := nullif(current_setting('ops.dev_r2_target_project_ref', true), '');
BEGIN
  IF claimed IS DISTINCT FROM 'zxrpyhqjlkkyjphctiam' THEN
    RAISE EXCEPTION
      'OPS-DEV-R2 restore install refused: set ops.dev_r2_target_project_ref=zxrpyhqjlkkyjphctiam before running (got %). Never run against rollback DEV or Production.',
      coalesce(claimed, '<unset>');
  END IF;
END
$guard$;

BEGIN;

DROP FUNCTION IF EXISTS public.admin_ops_dev_r2_restore_approved_catalogue_v1(text, uuid, text, text, text, text, text, jsonb);
DROP FUNCTION IF EXISTS public.admin_ops_dev_r2_restore_approved_catalogue_v1(text, uuid, text, text, jsonb);
DROP FUNCTION IF EXISTS admin_private.ops_dev_r2_assert_exact_approved_catalogue_v1();

CREATE TABLE IF NOT EXISTS admin_private.ops_dev_r2_restore_receipts (
  request_id uuid PRIMARY KEY,
  actor_id uuid NOT NULL,
  status text NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS admin_private.ops_dev_r2_restore_lock (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  held_by uuid,
  held_at timestamptz
);

INSERT INTO admin_private.ops_dev_r2_restore_lock(singleton)
VALUES (true)
ON CONFLICT (singleton) DO NOTHING;

ALTER TABLE admin_private.ops_dev_r2_restore_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_private.ops_dev_r2_restore_lock ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.ops_dev_r2_restore_receipts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE admin_private.ops_dev_r2_restore_lock FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE admin_private.ops_dev_r2_restore_receipts TO service_role;
GRANT ALL ON TABLE admin_private.ops_dev_r2_restore_lock TO service_role;

-- Returns NULL when the live catalogue matches the pinned approved configuration.
-- Otherwise returns a short field name for fail-closed responses.
CREATE OR REPLACE FUNCTION admin_private.ops_dev_r2_assert_exact_approved_catalogue_v1()
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  telloya_version constant text := 'TELLOYA-REVIEW-2026-11-28-B';
  pinned_content_hash constant text := '3594efd8dea748f4dd311daccd294c3040ee98d468eb6681353173a3e4b9dfd4';
  pinned_body_sha constant text := '9e6df517277bd030ff61f557d2778654ab2cfc6ebc59b7205db0980944c4fb26';
  pinned_cancel_sha constant text := 'b6216e17ec52c2e9a34a127c80d2172495ae5b17b1b7af7970678d198c3e2cf1';
  plan_basic constant uuid := '34a60592-d948-4f11-9f11-731ff93bf011';
  plan_growth constant uuid := '34a60592-d948-4f11-9f11-731ff93bf012';
  plan_pro constant uuid := '34a60592-d948-4f11-9f11-731ff93bf013';
  n integer;
  body_sha text;
  cancel_sha text;
BEGIN
  SELECT count(*)::int INTO n
  FROM public.commercial_agreement_versions
  WHERE product_code = 'TELLOYA' AND version_ref = telloya_version
    AND status = 'APPROVED' AND content_hash = pinned_content_hash
    AND title = 'Telloya — Paid Service Agreement';
  IF n <> 1 THEN RETURN 'telloya_agreement'; END IF;

  SELECT encode(sha256(convert_to(body_text, 'UTF8')), 'hex'),
         encode(sha256(convert_to(cancellation_text, 'UTF8')), 'hex')
    INTO body_sha, cancel_sha
  FROM public.commercial_agreement_versions
  WHERE version_ref = telloya_version;
  IF body_sha IS DISTINCT FROM pinned_body_sha OR cancel_sha IS DISTINCT FROM pinned_cancel_sha THEN
    RETURN 'telloya_fingerprints';
  END IF;

  -- Exact tier → price → minutes mappings with no rollover and matching condition fingerprints.
  SELECT count(*)::int INTO n FROM public.plan_versions pv
  JOIN public.commercial_plan_conditions c ON c.plan_version_id = pv.id
  JOIN public.plan_components pc ON pc.plan_version_id = pv.id
    AND pc.component_code = 'TELLOYA' AND pc.quantity_limit = 1 AND pc.scope = 'LOCATION'
  WHERE pv.product_code = 'TELLOYA' AND pv.status = 'APPROVED' AND c.status = 'APPROVED'
    AND c.minutes_rollover = false
    AND pv.billing_cadence = 'MONTH' AND pv.currency = 'GBP' AND pv.tax_behaviour = 'NOT_APPLICABLE'
    AND pv.terms_ref = telloya_version
    AND (
      (pv.id = plan_basic AND pv.tier_code = 'BASIC' AND pv.amount_minor = 4900
        AND c.tier_code = 'BASIC' AND c.included_minutes = 120 AND c.base_amount_minor = 4900
        AND c.guard_unit_amount_minor = 999 AND c.overage_rate_minor = 25
        AND c.content_hash = admin_private.commercial_plan_conditions_hash_v1('BASIC', 120, false, 4900, 999, 25))
      OR (pv.id = plan_growth AND pv.tier_code = 'GROWTH' AND pv.amount_minor = 7900
        AND c.tier_code = 'GROWTH' AND c.included_minutes = 300 AND c.base_amount_minor = 7900
        AND c.guard_unit_amount_minor = 999 AND c.overage_rate_minor = 25
        AND c.content_hash = admin_private.commercial_plan_conditions_hash_v1('GROWTH', 300, false, 7900, 999, 25))
      OR (pv.id = plan_pro AND pv.tier_code = 'PRO' AND pv.amount_minor = 12000
        AND c.tier_code = 'PRO' AND c.included_minutes = 500 AND c.base_amount_minor = 12000
        AND c.guard_unit_amount_minor = 999 AND c.overage_rate_minor = 25
        AND c.content_hash = admin_private.commercial_plan_conditions_hash_v1('PRO', 500, false, 12000, 999, 25))
    );
  IF n <> 3 THEN RETURN 'telloya_plans'; END IF;

  SELECT count(*)::int INTO n FROM public.plan_versions
  WHERE product_code = 'TELLOYA' AND status = 'APPROVED';
  IF n <> 3 THEN RETURN 'telloya_plans'; END IF;

  -- Shared agreements: exact hashes + approval evidence (solicitor for omnibus, owner for service-specific).
  SELECT count(*)::int INTO n FROM public.paid_service_agreement_catalogue
  WHERE status = 'APPROVED' AND operative
    AND (
      (version_id = 'PS-2026-10-14.2' AND content_hash = '0a8da28dfddcbab53daf037ba952b2f55c5cbf1d4122bebfbcdc285e36c43bc4'
        AND solicitor_confirmed_at IS NOT NULL)
      OR (version_id = 'PS-2026-10-22.GR' AND content_hash = '705a8fe4aa51242ed3d01102a920a2ca22391fa4aa6f60e2c449d14b437f8eb3'
        AND owner_approved_at IS NOT NULL)
      OR (version_id = 'PS-2026-10-22.GV' AND content_hash = '56334ee14bb3c31b4144e339738cefbd28039c5a163785cc9aa7c9f8b85bbbe9'
        AND owner_approved_at IS NOT NULL)
      OR (version_id = 'PS-2026-10-22.MR' AND content_hash = '725e0d769943852cef1ffe9dc12a0282bdd6c9ac7a7b2ef4c0fa16cbf637a269'
        AND owner_approved_at IS NOT NULL)
      OR (version_id = 'PS-2026-10-22.MV' AND content_hash = '62a1ee6fbd1cc196103c1ae281592ed857c84df4e13a5158aa7334794ebbc784'
        AND owner_approved_at IS NOT NULL)
      OR (version_id = 'PS-2026-10-22.GD' AND content_hash = '51da445b47ea6f2cc4671b3192c068c78ce81548a7f36a38e6ccc92607905f23'
        AND owner_approved_at IS NOT NULL)
    );
  IF n <> 6 THEN RETURN 'shared_agreements'; END IF;

  SELECT count(*)::int INTO n FROM public.paid_service_agreement_catalogue
  WHERE status = 'APPROVED' AND operative;
  IF n <> 6 THEN RETURN 'shared_agreements'; END IF;

  SELECT count(*)::int INTO n FROM public.price_versions
  WHERE status = 'APPROVED' AND (
    (service_code = 'GUIDED_RELAUNCH' AND amount_minor = 9900)
    OR (service_code = 'GUIDED_REVIEW' AND amount_minor = 5900)
    OR (service_code = 'MANAGED_RELAUNCH' AND amount_minor = 29900)
    OR (service_code = 'MANAGED_REVIEW' AND amount_minor = 14900)
    OR (service_code = 'RELAUNCH_GUARD' AND amount_minor = 999)
  );
  IF n <> 5 THEN RETURN 'shared_prices'; END IF;

  SELECT count(*)::int INTO n FROM public.price_versions WHERE status = 'APPROVED';
  IF n <> 5 THEN RETURN 'shared_prices'; END IF;

  IF (SELECT status FROM public.seller_vat_position ORDER BY effective_from DESC LIMIT 1)
     IS DISTINCT FROM 'NOT_VAT_REGISTERED'
  THEN
    RETURN 'seller_vat';
  END IF;

  IF (SELECT status FROM public.product_catalogue WHERE code = 'TELLOYA') IS DISTINCT FROM 'APPROVED' THEN
    RETURN 'telloya_catalogue';
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.ops_dev_r2_assert_exact_approved_catalogue_v1()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_private.ops_dev_r2_assert_exact_approved_catalogue_v1()
  TO service_role;

CREATE OR REPLACE FUNCTION public.admin_ops_dev_r2_restore_approved_catalogue_v1(
  p_token text,
  p_request uuid,
  p_body text,
  p_cancellation text,
  p_confirmations jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  s jsonb;
  actor uuid;
  prior admin_private.ops_dev_r2_restore_receipts;
  pack_hash text;
  body_sha text;
  cancel_sha text;
  stored_hash text;
  ledger_rows integer;
  ledger_head text;
  telloya_rows integer;
  telloya_approved integer;
  plans_approved integer;
  conditions_approved integer;
  shared_operative integer;
  prices_approved integer;
  customers_n integer;
  businesses_n integer;
  enquiries_n integer;
  cases_n integer;
  quotes_n integer;
  orders_n integer;
  subs_n integer;
  receipts_n integer;
  disposable_n integer;
  communications_n integer;
  jobs_n integer;
  pending_outbox_n integer;
  telloya_id constant uuid := '34a60592-d948-4f11-9f11-731ff93bf5ef';
  plan_basic constant uuid := '34a60592-d948-4f11-9f11-731ff93bf011';
  plan_growth constant uuid := '34a60592-d948-4f11-9f11-731ff93bf012';
  plan_pro constant uuid := '34a60592-d948-4f11-9f11-731ff93bf013';
  cond_basic constant uuid := '34a60592-d948-4f11-9f11-731ff93bf021';
  cond_growth constant uuid := '34a60592-d948-4f11-9f11-731ff93bf022';
  cond_pro constant uuid := '34a60592-d948-4f11-9f11-731ff93bf023';
  telloya_version constant text := 'TELLOYA-REVIEW-2026-11-28-B';
  telloya_title constant text := 'Telloya — Paid Service Agreement';
  pinned_body_sha constant text := '9e6df517277bd030ff61f557d2778654ab2cfc6ebc59b7205db0980944c4fb26';
  pinned_cancel_sha constant text := 'b6216e17ec52c2e9a34a127c80d2172495ae5b17b1b7af7970678d198c3e2cf1';
  pinned_content_hash constant text := '3594efd8dea748f4dd311daccd294c3040ee98d468eb6681353173a3e4b9dfd4';
  pinned_ledger_count constant integer := 130;
  pinned_ledger_head constant text := '20261128140000';
  omnibus jsonb;
  owner jsonb;
  statuses jsonb := '[]'::jsonb;
  snapshot jsonb;
  already boolean;
  lock_ok boolean;
  stale_field text;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL OR s->>'userId' IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorised');
  END IF;
  actor := (s->>'userId')::uuid;
  IF p_request IS NULL OR p_body IS NULL OR p_cancellation IS NULL OR p_confirmations IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT pg_try_advisory_xact_lock(hashtext('ops-dev-r2-restore-catalogue')) INTO lock_ok;
  IF NOT lock_ok THEN
    RETURN jsonb_build_object('status', 'busy');
  END IF;

  SELECT * INTO prior FROM admin_private.ops_dev_r2_restore_receipts WHERE request_id = p_request FOR UPDATE;
  IF prior.request_id IS NOT NULL THEN
    IF prior.actor_id IS DISTINCT FROM actor THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    stale_field := admin_private.ops_dev_r2_assert_exact_approved_catalogue_v1();
    IF stale_field IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'stale_config', 'field', stale_field);
    END IF;
    RETURN prior.result || jsonb_build_object('status', 'replay');
  END IF;

  SELECT count(*)::int, max(version)
    INTO ledger_rows, ledger_head
    FROM supabase_migrations.schema_migrations;
  IF ledger_rows IS DISTINCT FROM pinned_ledger_count OR ledger_head IS DISTINCT FROM pinned_ledger_head THEN
    RETURN jsonb_build_object(
      'status', 'ledger_mismatch',
      'ledgerRows', coalesce(ledger_rows, 0),
      'ledgerHead', ledger_head
    );
  END IF;

  body_sha := encode(sha256(convert_to(p_body, 'UTF8')), 'hex');
  cancel_sha := encode(sha256(convert_to(p_cancellation, 'UTF8')), 'hex');
  IF body_sha IS DISTINCT FROM pinned_body_sha THEN
    RETURN jsonb_build_object('status', 'hash_mismatch', 'field', 'body');
  END IF;
  IF cancel_sha IS DISTINCT FROM pinned_cancel_sha THEN
    RETURN jsonb_build_object('status', 'hash_mismatch', 'field', 'cancellation');
  END IF;
  IF octet_length(convert_to(p_body, 'UTF8')) <> 9986 THEN
    RETURN jsonb_build_object('status', 'hash_mismatch', 'field', 'body_bytes');
  END IF;
  IF char_length(p_cancellation) <> 888 THEN
    RETURN jsonb_build_object('status', 'hash_mismatch', 'field', 'cancellation_chars');
  END IF;
  IF p_body LIKE '%TELLOYA-OPS-DEV-R1-DISPOSABLE%' OR p_body LIKE '%REVIEW CANDIDATE — NOT APPROVED%' THEN
    RETURN jsonb_build_object('status', 'forbidden_fixture');
  END IF;

  pack_hash := admin_private.commercial_agreement_hash_v1(
    'TELLOYA', telloya_version, telloya_title, p_body, p_cancellation, p_confirmations
  );
  IF pack_hash IS DISTINCT FROM pinned_content_hash THEN
    RETURN jsonb_build_object('status', 'hash_mismatch', 'field', 'content_hash');
  END IF;

  SELECT count(*)::int INTO customers_n FROM public.customers;
  SELECT count(*)::int INTO businesses_n FROM public.businesses;
  SELECT count(*)::int INTO enquiries_n FROM public.enquiries;
  SELECT count(*)::int INTO cases_n FROM public.cases;
  SELECT count(*)::int INTO quotes_n FROM public.quotes;
  SELECT count(*)::int INTO orders_n FROM public.service_orders;
  SELECT count(*)::int INTO subs_n FROM public.commercial_subscriptions;
  SELECT count(*)::int INTO receipts_n FROM public.payment_receipts;
  SELECT count(*)::int INTO communications_n FROM public.communications;
  SELECT count(*)::int INTO jobs_n FROM admin_private.jobs;
  SELECT count(*)::int INTO pending_outbox_n
    FROM admin_private.job_outbox WHERE promoted_at IS NULL;
  SELECT count(*)::int INTO disposable_n
    FROM public.commercial_agreement_versions WHERE version_ref = 'TELLOYA-OPS-DEV-R1-DISPOSABLE';
  IF customers_n <> 0 OR businesses_n <> 0 OR enquiries_n <> 0 OR cases_n <> 0
    OR quotes_n <> 0 OR orders_n <> 0 OR subs_n <> 0 OR receipts_n <> 0
    OR communications_n <> 0 OR jobs_n <> 0 OR pending_outbox_n <> 0
    OR disposable_n <> 0
  THEN
    RETURN jsonb_build_object('status', 'baseline_not_empty');
  END IF;

  SELECT count(*)::int INTO telloya_rows
    FROM public.commercial_agreement_versions WHERE product_code = 'TELLOYA';
  SELECT count(*)::int INTO telloya_approved
    FROM public.commercial_agreement_versions
    WHERE product_code = 'TELLOYA' AND version_ref = telloya_version AND status = 'APPROVED' AND content_hash = pinned_content_hash;
  SELECT count(*)::int INTO plans_approved
    FROM public.plan_versions WHERE product_code = 'TELLOYA' AND status = 'APPROVED';
  SELECT count(*)::int INTO conditions_approved
    FROM public.commercial_plan_conditions WHERE status = 'APPROVED';
  SELECT count(*)::int INTO shared_operative
    FROM public.paid_service_agreement_catalogue WHERE status = 'APPROVED' AND operative;
  SELECT count(*)::int INTO prices_approved
    FROM public.price_versions WHERE status = 'APPROVED';

  IF telloya_rows > 0 AND telloya_approved <> 1 THEN
    RETURN jsonb_build_object('status', 'partial_state', 'field', 'telloya_agreement');
  END IF;
  IF plans_approved NOT IN (0, 3) OR (plans_approved = 3 AND conditions_approved <> 3) THEN
    RETURN jsonb_build_object('status', 'partial_state', 'field', 'telloya_plans');
  END IF;
  IF shared_operative NOT IN (0, 6) THEN
    RETURN jsonb_build_object('status', 'partial_state', 'field', 'shared_agreements');
  END IF;
  IF prices_approved <> 5 THEN
    RETURN jsonb_build_object('status', 'partial_state', 'field', 'shared_prices');
  END IF;
  IF (SELECT status FROM public.seller_vat_position ORDER BY effective_from DESC LIMIT 1)
     IS DISTINCT FROM 'NOT_VAT_REGISTERED'
  THEN
    RETURN jsonb_build_object('status', 'partial_state', 'field', 'seller_vat');
  END IF;

  already := (telloya_approved = 1 AND plans_approved = 3 AND conditions_approved = 3 AND shared_operative = 6);
  IF already THEN
    stale_field := admin_private.ops_dev_r2_assert_exact_approved_catalogue_v1();
    IF stale_field IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'stale_config', 'field', stale_field);
    END IF;
    snapshot := jsonb_build_object(
      'telloyaApproved', 1,
      'telloyaPlans', 3,
      'telloyaConditions', 3,
      'sharedApproved', 6,
      'sharedPrices', 5,
      'contentHash', pinned_content_hash,
      'bodySha', pinned_body_sha,
      'cancellationSha', pinned_cancel_sha
    );
    INSERT INTO admin_private.ops_dev_r2_restore_receipts(request_id, actor_id, status, result)
    VALUES (p_request, actor, 'already_restored', jsonb_build_object(
      'status', 'already_restored',
      'contentHash', pinned_content_hash,
      'bodySha', pinned_body_sha,
      'cancellationSha', pinned_cancel_sha,
      'snapshot', snapshot
    ));
    RETURN jsonb_build_object(
      'status', 'already_restored',
      'contentHash', pinned_content_hash,
      'bodySha', pinned_body_sha,
      'cancellationSha', pinned_cancel_sha,
      'snapshot', snapshot
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM admin_private.ops_dev_r2_restore_lock
    WHERE singleton
      AND held_by IS NOT NULL
      AND held_by IS DISTINCT FROM actor
      AND held_at > now() - interval '15 minutes'
  ) THEN
    RETURN jsonb_build_object('status', 'busy');
  END IF;
  UPDATE admin_private.ops_dev_r2_restore_lock
    SET held_by = actor, held_at = now()
    WHERE singleton;

  INSERT INTO public.product_catalogue(code, name, kind, status)
  VALUES ('TELLOYA', 'Telloya', 'STANDALONE', 'APPROVED')
  ON CONFLICT (code) DO UPDATE
    SET status = 'APPROVED', updated_at = now()
    WHERE public.product_catalogue.status <> 'RETIRED';

  INSERT INTO public.commercial_agreement_versions(
    id, product_code, version_ref, title, body_text, cancellation_text, content_hash,
    required_confirmations, status, approved_by, approved_at
  )
  SELECT telloya_id, 'TELLOYA', telloya_version, telloya_title, p_body, p_cancellation, pack_hash,
    p_confirmations, 'APPROVED', actor, now()
  WHERE NOT EXISTS (
    SELECT 1 FROM public.commercial_agreement_versions
    WHERE product_code = 'TELLOYA' AND version_ref = telloya_version
  );

  INSERT INTO public.plan_versions(
    id, product_code, version_number, tier_code, status, effective_from, billing_cadence, currency,
    amount_minor, tax_behaviour, terms_ref
  )
  SELECT plan_basic, 'TELLOYA', 92001, 'BASIC', 'DRAFT', now() - interval '1 day', 'MONTH', 'GBP', 4900, 'NOT_APPLICABLE', telloya_version
  WHERE NOT EXISTS (SELECT 1 FROM public.plan_versions WHERE id = plan_basic);
  INSERT INTO public.plan_components(plan_version_id, component_code, quantity_limit, scope)
  SELECT plan_basic, 'TELLOYA', 1, 'LOCATION'
  WHERE NOT EXISTS (SELECT 1 FROM public.plan_components WHERE plan_version_id = plan_basic AND component_code = 'TELLOYA');
  INSERT INTO public.commercial_plan_conditions(
    id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
    base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
    status, approved_by, approved_at
  )
  SELECT cond_basic, plan_basic, 'BASIC', 'Basic', 120, false, 4900, 999, 25,
    admin_private.commercial_plan_conditions_hash_v1('BASIC', 120, false, 4900, 999, 25),
    'APPROVED', actor, now()
  WHERE NOT EXISTS (SELECT 1 FROM public.commercial_plan_conditions WHERE plan_version_id = plan_basic);
  UPDATE public.plan_versions SET status = 'APPROVED', approved_by = actor, approved_at = now()
  WHERE id = plan_basic AND status = 'DRAFT';

  INSERT INTO public.plan_versions(
    id, product_code, version_number, tier_code, status, effective_from, billing_cadence, currency,
    amount_minor, tax_behaviour, terms_ref
  )
  SELECT plan_growth, 'TELLOYA', 92002, 'GROWTH', 'DRAFT', now() - interval '1 day', 'MONTH', 'GBP', 7900, 'NOT_APPLICABLE', telloya_version
  WHERE NOT EXISTS (SELECT 1 FROM public.plan_versions WHERE id = plan_growth);
  INSERT INTO public.plan_components(plan_version_id, component_code, quantity_limit, scope)
  SELECT plan_growth, 'TELLOYA', 1, 'LOCATION'
  WHERE NOT EXISTS (SELECT 1 FROM public.plan_components WHERE plan_version_id = plan_growth AND component_code = 'TELLOYA');
  INSERT INTO public.commercial_plan_conditions(
    id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
    base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
    status, approved_by, approved_at
  )
  SELECT cond_growth, plan_growth, 'GROWTH', 'Growth', 300, false, 7900, 999, 25,
    admin_private.commercial_plan_conditions_hash_v1('GROWTH', 300, false, 7900, 999, 25),
    'APPROVED', actor, now()
  WHERE NOT EXISTS (SELECT 1 FROM public.commercial_plan_conditions WHERE plan_version_id = plan_growth);
  UPDATE public.plan_versions SET status = 'APPROVED', approved_by = actor, approved_at = now()
  WHERE id = plan_growth AND status = 'DRAFT';

  INSERT INTO public.plan_versions(
    id, product_code, version_number, tier_code, status, effective_from, billing_cadence, currency,
    amount_minor, tax_behaviour, terms_ref
  )
  SELECT plan_pro, 'TELLOYA', 92003, 'PRO', 'DRAFT', now() - interval '1 day', 'MONTH', 'GBP', 12000, 'NOT_APPLICABLE', telloya_version
  WHERE NOT EXISTS (SELECT 1 FROM public.plan_versions WHERE id = plan_pro);
  INSERT INTO public.plan_components(plan_version_id, component_code, quantity_limit, scope)
  SELECT plan_pro, 'TELLOYA', 1, 'LOCATION'
  WHERE NOT EXISTS (SELECT 1 FROM public.plan_components WHERE plan_version_id = plan_pro AND component_code = 'TELLOYA');
  INSERT INTO public.commercial_plan_conditions(
    id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
    base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
    status, approved_by, approved_at
  )
  SELECT cond_pro, plan_pro, 'PRO', 'Pro', 500, false, 12000, 999, 25,
    admin_private.commercial_plan_conditions_hash_v1('PRO', 500, false, 12000, 999, 25),
    'APPROVED', actor, now()
  WHERE NOT EXISTS (SELECT 1 FROM public.commercial_plan_conditions WHERE plan_version_id = plan_pro);
  UPDATE public.plan_versions SET status = 'APPROVED', approved_by = actor, approved_at = now()
  WHERE id = plan_pro AND status = 'DRAFT';

  SELECT cav.content_hash INTO stored_hash
  FROM public.commercial_agreement_versions AS cav WHERE cav.version_ref = telloya_version;
  IF stored_hash IS DISTINCT FROM pinned_content_hash THEN
    RAISE EXCEPTION 'stored Telloya content_hash mismatch';
  END IF;

  omnibus := public.admin_confirm_paid_service_agreement_v1(
    p_token,
    gen_random_uuid(),
    'OPS-DEV-R2 restore of already solicitor-approved PS-2026-10-14.2 on profilerelaunch-clean-dev. New environment attribution.'
  );
  statuses := statuses || jsonb_build_array(omnibus->>'status');
  IF coalesce(omnibus->>'status', '') NOT IN ('confirmed', 'replay', 'already_confirmed') THEN
    RAISE EXCEPTION 'omnibus restore refused: %', omnibus->>'status';
  END IF;

  owner := public.admin_record_owner_paid_service_agreement_approval_v1(
    p_token, gen_random_uuid(), 'PS-2026-10-22.GR',
    'OPS-DEV-R2 restore of already owner-approved PS-2026-10-22.GR wording on profilerelaunch-clean-dev. Not solicitor confirmation.'
  );
  statuses := statuses || jsonb_build_array(owner->>'status');
  IF coalesce(owner->>'status', '') NOT IN ('confirmed', 'replay', 'already_confirmed') THEN
    RAISE EXCEPTION 'owner restore refused: %', owner->>'status';
  END IF;
  owner := public.admin_record_owner_paid_service_agreement_approval_v1(
    p_token, gen_random_uuid(), 'PS-2026-10-22.GV',
    'OPS-DEV-R2 restore of already owner-approved PS-2026-10-22.GV wording on profilerelaunch-clean-dev. Not solicitor confirmation.'
  );
  statuses := statuses || jsonb_build_array(owner->>'status');
  IF coalesce(owner->>'status', '') NOT IN ('confirmed', 'replay', 'already_confirmed') THEN
    RAISE EXCEPTION 'owner restore refused: %', owner->>'status';
  END IF;
  owner := public.admin_record_owner_paid_service_agreement_approval_v1(
    p_token, gen_random_uuid(), 'PS-2026-10-22.MR',
    'OPS-DEV-R2 restore of already owner-approved PS-2026-10-22.MR wording on profilerelaunch-clean-dev. Not solicitor confirmation.'
  );
  statuses := statuses || jsonb_build_array(owner->>'status');
  IF coalesce(owner->>'status', '') NOT IN ('confirmed', 'replay', 'already_confirmed') THEN
    RAISE EXCEPTION 'owner restore refused: %', owner->>'status';
  END IF;
  owner := public.admin_record_owner_paid_service_agreement_approval_v1(
    p_token, gen_random_uuid(), 'PS-2026-10-22.MV',
    'OPS-DEV-R2 restore of already owner-approved PS-2026-10-22.MV wording on profilerelaunch-clean-dev. Not solicitor confirmation.'
  );
  statuses := statuses || jsonb_build_array(owner->>'status');
  IF coalesce(owner->>'status', '') NOT IN ('confirmed', 'replay', 'already_confirmed') THEN
    RAISE EXCEPTION 'owner restore refused: %', owner->>'status';
  END IF;
  owner := public.admin_record_owner_paid_service_agreement_approval_v1(
    p_token, gen_random_uuid(), 'PS-2026-10-22.GD',
    'OPS-DEV-R2 restore of already owner-approved PS-2026-10-22.GD wording on profilerelaunch-clean-dev. Not solicitor confirmation.'
  );
  statuses := statuses || jsonb_build_array(owner->>'status');
  IF coalesce(owner->>'status', '') NOT IN ('confirmed', 'replay', 'already_confirmed') THEN
    RAISE EXCEPTION 'owner restore refused: %', owner->>'status';
  END IF;

  stale_field := admin_private.ops_dev_r2_assert_exact_approved_catalogue_v1();
  IF stale_field IS NOT NULL THEN
    RAISE EXCEPTION 'post-restore catalogue validation failed: %', stale_field;
  END IF;

  snapshot := jsonb_build_object(
    'telloyaApproved', 1,
    'telloyaPlans', 3,
    'telloyaConditions', 3,
    'sharedApproved', 6,
    'sharedPrices', 5,
    'contentHash', pinned_content_hash,
    'bodySha', pinned_body_sha,
    'cancellationSha', pinned_cancel_sha,
    'statuses', statuses
  );

  INSERT INTO admin_private.ops_dev_r2_restore_receipts(request_id, actor_id, status, result)
  VALUES (p_request, actor, 'restored', jsonb_build_object(
    'status', 'restored',
    'contentHash', pinned_content_hash,
    'bodySha', pinned_body_sha,
    'cancellationSha', pinned_cancel_sha,
    'snapshot', snapshot,
    'statuses', statuses
  ));

  UPDATE admin_private.ops_dev_r2_restore_lock
    SET held_by = NULL, held_at = NULL
    WHERE singleton AND held_by = actor;

  RETURN jsonb_build_object(
    'status', 'restored',
    'contentHash', pinned_content_hash,
    'bodySha', pinned_body_sha,
    'cancellationSha', pinned_cancel_sha,
    'snapshot', snapshot,
    'statuses', statuses
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_ops_dev_r2_restore_approved_catalogue_v1(text, uuid, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_ops_dev_r2_restore_approved_catalogue_v1(text, uuid, text, text, jsonb)
  TO service_role;

COMMIT;
