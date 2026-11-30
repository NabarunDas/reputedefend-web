-- OPS-DEV-R2 authenticated catalogue restore RPC (operator-applied, not a migration).
-- Apply once against profilerelaunch-clean-dev (zxrpyhqjlkkyjphctiam) after the 130-file
-- ledger and real Admin Auth bind. Do not run against rollback DEV or Production.
-- Pins approved Telloya fingerprints inside the function. Caller-supplied hashes are
-- not trusted alone. Re-approvals use new-environment attribution only.

BEGIN;

-- Drop any prior overload that trusted caller-supplied expected hashes.
DROP FUNCTION IF EXISTS public.admin_ops_dev_r2_restore_approved_catalogue_v1(text, uuid, text, text, text, text, text, jsonb);
DROP FUNCTION IF EXISTS public.admin_ops_dev_r2_restore_approved_catalogue_v1(text, uuid, text, text, jsonb);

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
  shared_review integer;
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
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL OR s->>'userId' IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorised');
  END IF;
  actor := (s->>'userId')::uuid;
  IF p_request IS NULL OR p_body IS NULL OR p_cancellation IS NULL OR p_confirmations IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  -- Transaction-level concurrency for multi-session hosts.
  SELECT pg_try_advisory_xact_lock(hashtext('ops-dev-r2-restore-catalogue')) INTO lock_ok;
  IF NOT lock_ok THEN
    RETURN jsonb_build_object('status', 'busy');
  END IF;

  SELECT * INTO prior FROM admin_private.ops_dev_r2_restore_receipts WHERE request_id = p_request FOR UPDATE;
  IF prior.request_id IS NOT NULL THEN
    IF prior.actor_id IS DISTINCT FROM actor THEN
      RETURN jsonb_build_object('status', 'conflict');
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

  -- Use core sha256(), not extensions.digest: PGlite rehearsals stub digest.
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
  SELECT count(*)::int INTO disposable_n
    FROM public.commercial_agreement_versions WHERE version_ref = 'TELLOYA-OPS-DEV-R1-DISPOSABLE';
  IF customers_n <> 0 OR businesses_n <> 0 OR enquiries_n <> 0 OR cases_n <> 0
    OR quotes_n <> 0 OR orders_n <> 0 OR subs_n <> 0 OR receipts_n <> 0 OR disposable_n <> 0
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
  SELECT count(*)::int INTO shared_review
    FROM public.paid_service_agreement_catalogue WHERE status <> 'APPROVED' OR NOT operative;
  SELECT count(*)::int INTO prices_approved
    FROM public.price_versions WHERE status = 'APPROVED';

  -- Partial / corrupt configuration fails closed until an operator remediates.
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

  -- Cooperative lock row: another in-flight restore fails closed.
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

  -- Existing solicitor/owner approval provenance stays on catalogue rows.
  -- These RPCs record new-environment restoration attribution only.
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

  IF (SELECT count(*)::int FROM public.plan_versions WHERE product_code = 'TELLOYA' AND status = 'APPROVED'
        AND amount_minor IN (4900, 7900, 12000)) <> 3 THEN
    RAISE EXCEPTION 'Telloya plan amounts mismatch';
  END IF;
  IF (SELECT count(*)::int FROM public.plan_components WHERE plan_version_id IN (plan_basic, plan_growth, plan_pro)
        AND component_code = 'TELLOYA' AND quantity_limit = 1 AND scope = 'LOCATION') <> 3 THEN
    RAISE EXCEPTION 'Telloya plan components mismatch';
  END IF;
  IF (SELECT count(*)::int FROM public.commercial_plan_conditions WHERE status = 'APPROVED'
        AND included_minutes IN (120, 300, 500)
        AND base_amount_minor IN (4900, 7900, 12000)
        AND guard_unit_amount_minor = 999
        AND overage_rate_minor = 25) <> 3 THEN
    RAISE EXCEPTION 'Telloya conditions mismatch';
  END IF;
  IF (SELECT count(*)::int FROM public.paid_service_agreement_catalogue WHERE status = 'APPROVED' AND operative) <> 6 THEN
    RAISE EXCEPTION 'shared agreements not operative';
  END IF;
  IF (SELECT count(*)::int FROM public.price_versions WHERE status = 'APPROVED') <> 5 THEN
    RAISE EXCEPTION 'approved prices missing';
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
