-- OPS-DEV-R2 authenticated catalogue restore RPC (operator-applied, not a migration).
-- Apply once against profilerelaunch-clean-dev (zxrpyhqjlkkyjphctiam) after the 130-file
-- ledger and real Admin Auth bind. Do not run against rollback DEV or Production.
-- Preserves exact Telloya body/hashes supplied by the Admin app; re-approves shared
-- agreements via existing RPCs with new-environment attribution only.

BEGIN;

CREATE TABLE IF NOT EXISTS admin_private.ops_dev_r2_restore_receipts (
  request_id uuid PRIMARY KEY,
  actor_id uuid NOT NULL,
  status text NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE admin_private.ops_dev_r2_restore_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.ops_dev_r2_restore_receipts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE admin_private.ops_dev_r2_restore_receipts TO service_role;

CREATE OR REPLACE FUNCTION public.admin_ops_dev_r2_restore_approved_catalogue_v1(
  p_token text,
  p_request uuid,
  p_body text,
  p_cancellation text,
  p_confirmations jsonb,
  p_expected_body_sha text,
  p_expected_content_hash text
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
  stored_hash text;
  telloya_id constant uuid := '34a60592-d948-4f11-9f11-731ff93bf5ef';
  plan_basic constant uuid := '34a60592-d948-4f11-9f11-731ff93bf011';
  plan_growth constant uuid := '34a60592-d948-4f11-9f11-731ff93bf012';
  plan_pro constant uuid := '34a60592-d948-4f11-9f11-731ff93bf013';
  cond_basic constant uuid := '34a60592-d948-4f11-9f11-731ff93bf021';
  cond_growth constant uuid := '34a60592-d948-4f11-9f11-731ff93bf022';
  cond_pro constant uuid := '34a60592-d948-4f11-9f11-731ff93bf023';
  telloya_version constant text := 'TELLOYA-REVIEW-2026-11-28-B';
  telloya_title constant text := 'Telloya — Paid Service Agreement';
  omnibus jsonb;
  owner jsonb;
  statuses jsonb := '[]'::jsonb;
  snapshot jsonb;
  already boolean;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL OR s->>'userId' IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorised');
  END IF;
  actor := (s->>'userId')::uuid;
  IF p_request IS NULL OR p_body IS NULL OR p_cancellation IS NULL OR p_confirmations IS NULL
    OR p_expected_body_sha IS NULL OR p_expected_content_hash IS NULL
    OR char_length(p_expected_body_sha) <> 64 OR char_length(p_expected_content_hash) <> 64
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT * INTO prior FROM admin_private.ops_dev_r2_restore_receipts WHERE request_id = p_request;
  IF prior.request_id IS NOT NULL THEN
    IF prior.actor_id IS DISTINCT FROM actor THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN prior.result || jsonb_build_object('status', 'replay');
  END IF;

  body_sha := encode(extensions.digest(convert_to(p_body, 'UTF8'), 'sha256'), 'hex');
  IF body_sha IS DISTINCT FROM p_expected_body_sha THEN
    RETURN jsonb_build_object('status', 'hash_mismatch', 'field', 'body');
  END IF;
  IF octet_length(convert_to(p_body, 'UTF8')) <> 9986 THEN
    RETURN jsonb_build_object('status', 'hash_mismatch', 'field', 'body_bytes');
  END IF;
  IF char_length(p_cancellation) <> 888 THEN
    RETURN jsonb_build_object('status', 'hash_mismatch', 'field', 'cancellation');
  END IF;
  IF p_body LIKE '%TELLOYA-OPS-DEV-R1-DISPOSABLE%' OR p_body LIKE '%REVIEW CANDIDATE — NOT APPROVED%' THEN
    RETURN jsonb_build_object('status', 'forbidden_fixture');
  END IF;

  pack_hash := admin_private.commercial_agreement_hash_v1(
    'TELLOYA', telloya_version, telloya_title, p_body, p_cancellation, p_confirmations
  );
  IF pack_hash IS DISTINCT FROM p_expected_content_hash THEN
    RETURN jsonb_build_object('status', 'hash_mismatch', 'field', 'content_hash');
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.commercial_agreement_versions
    WHERE product_code = 'TELLOYA' AND version_ref = telloya_version AND status = 'APPROVED' AND content_hash = pack_hash
  ) AND (
    SELECT count(*)::int FROM public.plan_versions WHERE product_code = 'TELLOYA' AND status = 'APPROVED'
  ) = 3 AND (
    SELECT count(*)::int FROM public.paid_service_agreement_catalogue WHERE status = 'APPROVED' AND operative
  ) = 6
  INTO already;

  IF already THEN
    snapshot := jsonb_build_object(
      'telloyaApproved', 1,
      'telloyaPlans', 3,
      'sharedApproved', 6,
      'contentHash', pack_hash,
      'bodySha', body_sha
    );
    INSERT INTO admin_private.ops_dev_r2_restore_receipts(request_id, actor_id, status, result)
    VALUES (p_request, actor, 'already_restored', jsonb_build_object(
      'status', 'already_restored', 'contentHash', pack_hash, 'bodySha', body_sha, 'snapshot', snapshot
    ));
    RETURN jsonb_build_object('status', 'already_restored', 'contentHash', pack_hash, 'bodySha', body_sha, 'snapshot', snapshot);
  END IF;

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

  -- BASIC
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

  -- GROWTH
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

  -- PRO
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
  IF stored_hash IS DISTINCT FROM pack_hash THEN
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

  IF (SELECT count(*)::int FROM public.customers) <> 0
    OR (SELECT count(*)::int FROM public.enquiries) <> 0
    OR (SELECT count(*)::int FROM public.cases) <> 0
    OR (SELECT count(*)::int FROM public.commercial_agreement_versions WHERE version_ref = 'TELLOYA-OPS-DEV-R1-DISPOSABLE') <> 0
  THEN
    RAISE EXCEPTION 'restore validation refused non-zero journey or disposable fixture';
  END IF;
  IF (SELECT count(*)::int FROM public.plan_versions WHERE product_code = 'TELLOYA' AND status = 'APPROVED') <> 3 THEN
    RAISE EXCEPTION 'Telloya plans not restored';
  END IF;
  IF (SELECT count(*)::int FROM public.paid_service_agreement_catalogue WHERE status = 'APPROVED' AND operative) <> 6 THEN
    RAISE EXCEPTION 'shared agreements not operative';
  END IF;
  IF (SELECT count(*)::int FROM public.price_versions WHERE status = 'APPROVED') <> 5 THEN
    RAISE EXCEPTION 'approved prices missing';
  END IF;
  IF (SELECT status FROM public.seller_vat_position ORDER BY effective_from DESC LIMIT 1) IS DISTINCT FROM 'NOT_VAT_REGISTERED' THEN
    RAISE EXCEPTION 'seller VAT position unexpected';
  END IF;

  snapshot := jsonb_build_object(
    'telloyaApproved', 1,
    'telloyaPlans', 3,
    'sharedApproved', 6,
    'sharedPrices', 5,
    'contentHash', pack_hash,
    'bodySha', body_sha,
    'statuses', statuses
  );

  INSERT INTO admin_private.ops_dev_r2_restore_receipts(request_id, actor_id, status, result)
  VALUES (p_request, actor, 'restored', jsonb_build_object(
    'status', 'restored', 'contentHash', pack_hash, 'bodySha', body_sha, 'snapshot', snapshot, 'statuses', statuses
  ));

  RETURN jsonb_build_object(
    'status', 'restored',
    'contentHash', pack_hash,
    'bodySha', body_sha,
    'snapshot', snapshot,
    'statuses', statuses
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_ops_dev_r2_restore_approved_catalogue_v1(text, uuid, text, text, jsonb, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_ops_dev_r2_restore_approved_catalogue_v1(text, uuid, text, text, jsonb, text, text)
  TO service_role;

COMMIT;
