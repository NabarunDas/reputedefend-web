-- Gate B G-B-09 follow-up: payment command receipts are idempotency evidence
-- only. They must not independently authorise retrieve, resume, replace,
-- cancel or create of a provider checkout after the current session, owned
-- case, selector, action, order, obligation, attempt or lane is no longer
-- eligible.
--
-- Source-only. Do not apply without owner approval. Do not apply to Production.
-- Never replay 20270102120000. Never replay 20270101200000.
-- Never replay 20270101180000.
-- Preserve current signatures, role grants, SECURITY DEFINER, empty
-- search_path, original request fingerprint/receipt lock, audit and version
-- behaviour. Do not rewrite historical rows. Do not reset customer data.
-- Do not switch buckets. Do not enable MONITORING_PERSISTENCE_ENABLED.

BEGIN;

CREATE FUNCTION admin_private.customer_payment_cached_current_v1(
  p_cached jsonb,
  p_actor uuid,
  p_customer_id uuid,
  p_reference text,
  p_selector text,
  p_operation text,
  p_action_id uuid,
  p_data jsonb,
  p_portal boolean
) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  a public.customer_actions;
  cs public.cases;
  ord public.service_orders;
  ob public.payment_obligations;
  op public.provider_operations;
  att public.payment_attempts;
  nxt public.provider_operations;
  next_att public.payment_attempts;
  v_customer uuid;
  v_case uuid;
  v_email text;
  v_status text;
  v_eligible boolean;
  matches integer;
  named_op uuid;
  named_attempt uuid;
  named_order uuid;
  named_obligation uuid;
  named_customer uuid;
  named_refresh uuid;
  walk uuid;
  walk_kind text;
  digest text;
  replacement_key uuid;
  n integer;
  current jsonb;
  elig jsonb;
  found boolean;
BEGIN
  IF p_cached IS NULL OR p_actor IS NULL THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  v_status := p_cached->>'status';
  IF v_status IS NULL OR v_status NOT IN ('success', 'resume', 'needs_cancel', 'confirming') THEN
    RETURN p_cached;
  END IF;
  IF p_operation IS NULL OR p_operation NOT IN ('confirm_consent', 'start_checkout', 'refresh_checkout') THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF p_operation IN ('start_checkout', 'refresh_checkout')
    AND NOT admin_private.payment_external_lane_allowed_v1(p_data->>'declaredLivemode')
  THEN
    RETURN jsonb_build_object('status', 'denied', 'reason', 'lane_mismatch');
  END IF;

  IF p_portal THEN
    IF p_customer_id IS NULL OR p_reference IS NULL OR p_selector IS NULL THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    v_case := admin_private.customer_portal_owned_case_v1(p_customer_id, p_reference);
    IF v_case IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    SELECT * INTO cs FROM public.cases WHERE id = v_case AND customer_id = p_customer_id FOR UPDATE;
    IF cs.id IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    SELECT count(*) INTO matches
    FROM public.customer_actions action
    WHERE action.case_id = v_case AND action.customer_id = p_customer_id
      AND admin_private.customer_portal_action_selector_v1(action.id) = p_selector;
    IF matches <> 1 THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    SELECT * INTO a
    FROM public.customer_actions action
    WHERE action.case_id = v_case AND action.customer_id = p_customer_id
      AND admin_private.customer_portal_action_selector_v1(action.id) = p_selector
    FOR UPDATE;
    IF a.id IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    SELECT email INTO v_email FROM public.customers WHERE id = p_customer_id;
    IF v_email IS NULL OR lower(a.expected_email_snapshot) IS DISTINCT FROM lower(v_email) THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    v_customer := p_customer_id;
  ELSE
    IF p_action_id IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    SELECT * INTO a FROM public.customer_actions WHERE id = p_action_id FOR UPDATE;
    IF a.id IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    v_customer := coalesce(p_customer_id, a.customer_id);
    IF v_customer IS NULL OR a.customer_id IS DISTINCT FROM v_customer THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF a.case_id IS NOT NULL THEN
      SELECT * INTO cs FROM public.cases WHERE id = a.case_id AND customer_id = v_customer FOR UPDATE;
      IF cs.id IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    END IF;
  END IF;

  IF p_operation = 'confirm_consent' AND a.kind <> 'MANAGED_PAYMENT_SETUP' THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF p_operation = 'start_checkout' AND a.kind NOT IN ('GUIDED_PAYMENT', 'MANAGED_PAYMENT_SETUP', 'PAYMENT_RECOVERY') THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF p_operation = 'refresh_checkout' AND a.kind <> 'GUIDED_PAYMENT' THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  v_eligible := admin_private.customer_action_eligible_v1(a);

  IF v_status = 'success'
    AND nullif(p_cached->>'providerOperationId', '') IS NULL
    AND nullif(p_cached->>'checkoutSessionId', '') IS NULL
    AND nullif(p_cached->>'paymentIntentId', '') IS NULL
  THEN
    IF NOT v_eligible THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    IF p_operation IS DISTINCT FROM 'confirm_consent' AND nullif(p_cached->>'consentId', '') IS NULL THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    RETURN p_cached;
  END IF;

  BEGIN
    named_op := nullif(p_cached->>'providerOperationId', '')::uuid;
    named_attempt := nullif(p_cached->>'attemptId', '')::uuid;
    named_order := nullif(p_cached->>'serviceOrderId', '')::uuid;
    named_obligation := nullif(p_cached->>'obligationId', '')::uuid;
    named_customer := nullif(p_cached->>'customerId', '')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END;

  SELECT * INTO ord FROM public.service_orders WHERE id = a.service_order_id FOR UPDATE;
  IF ord.id IS NULL OR ord.customer_id IS DISTINCT FROM v_customer THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF named_order IS NOT NULL AND named_order IS DISTINCT FROM ord.id THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF named_customer IS NOT NULL AND named_customer IS DISTINCT FROM v_customer THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  IF a.payment_obligation_id IS NOT NULL THEN
    SELECT * INTO ob FROM public.payment_obligations WHERE id = a.payment_obligation_id AND service_order_id = ord.id FOR UPDATE;
    IF ob.id IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    IF named_obligation IS NOT NULL AND named_obligation IS DISTINCT FROM ob.id THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF NOT v_eligible THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    IF ob.state = 'PAID' THEN RETURN jsonb_build_object('status', 'confirming'); END IF;
    IF ob.state = 'VOID' THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    IF admin_private.obligation_has_blocking_invoice_v1(ob.id) THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
  ELSIF a.kind <> 'MANAGED_PAYMENT_SETUP' THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  IF v_status = 'confirming' THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF NOT v_eligible THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  IF named_op IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  IF p_operation IN ('start_checkout', 'refresh_checkout') THEN
    elig := admin_private.evaluate_commercial_eligibility_v1(
      ord.business_id, ord.service_code, ord.tax_behaviour, ord.currency, ord.amount_minor, ord.location_id, false
    );
    IF coalesce(elig->>'ok', 'false') IS DISTINCT FROM 'true' THEN
      RETURN jsonb_build_object(
        'status', 'eligibility_blocked',
        'reason', coalesce(elig->>'reason', 'pending_review'),
        'message', admin_private.commercial_eligibility_message_v1()
      );
    END IF;
  END IF;

  SELECT * INTO op FROM public.provider_operations WHERE id = named_op;
  IF op.id IS NULL OR op.customer_id IS DISTINCT FROM v_customer
    OR op.service_order_id IS DISTINCT FROM ord.id
    OR (ob.id IS NOT NULL AND op.obligation_id IS DISTINCT FROM ob.id)
  THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF a.kind = 'GUIDED_PAYMENT' AND op.kind IS DISTINCT FROM 'CREATE_CHECKOUT_SESSION' THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF a.kind = 'PAYMENT_RECOVERY' AND op.kind NOT IN ('CREATE_RECOVERY_SESSION', 'CANCEL_PAYMENT_INTENT') THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF a.kind = 'MANAGED_PAYMENT_SETUP' AND op.kind IS DISTINCT FROM 'CREATE_SETUP_SESSION' THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  IF v_status = 'needs_cancel' THEN
    SELECT * INTO att FROM public.payment_attempts WHERE id = named_attempt FOR UPDATE;
    IF att.id IS NULL OR att.obligation_id IS DISTINCT FROM ob.id
      OR att.service_order_id IS DISTINCT FROM ord.id
      OR att.stripe_payment_intent_id IS DISTINCT FROM p_cached->>'paymentIntentId'
      OR att.stripe_payment_intent_id IS NULL
      OR att.purpose NOT IN ('CHECKOUT', 'OFF_SESSION')
    THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF att.status = 'SUCCEEDED' THEN RETURN jsonb_build_object('status', 'confirming'); END IF;
    IF att.status NOT IN ('CREATED', 'SUBMITTED', 'REQUIRES_ACTION') THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF op.kind IS DISTINCT FROM 'CANCEL_PAYMENT_INTENT'
      OR op.status NOT IN ('PENDING', 'SUBMITTED')
      OR op.idempotency_key IS DISTINCT FROM NULLIF(p_cached->>'idempotencyKey', '')::uuid
      OR op.obligation_id IS DISTINCT FROM ob.id
      OR op.service_order_id IS DISTINCT FROM ord.id
      OR op.customer_id IS DISTINCT FROM v_customer
    THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    RETURN jsonb_build_object(
      'status', 'needs_cancel',
      'paymentIntentId', att.stripe_payment_intent_id,
      'attemptId', att.id,
      'providerOperationId', op.id,
      'idempotencyKey', op.idempotency_key,
      'serviceOrderId', ord.id,
      'obligationId', ob.id,
      'customerId', ord.customer_id
    );
  END IF;

  SELECT * INTO att FROM public.payment_attempts
    WHERE obligation_id = ob.id AND status IN ('CREATED', 'SUBMITTED', 'REQUIRES_ACTION')
      AND purpose = CASE a.kind WHEN 'PAYMENT_RECOVERY' THEN 'RECOVERY' ELSE 'CHECKOUT' END
    ORDER BY created_at ASC LIMIT 1;
  IF a.kind = 'MANAGED_PAYMENT_SETUP' THEN
    SELECT * INTO nxt FROM public.provider_operations
      WHERE service_order_id = ord.id AND kind = 'CREATE_SETUP_SESSION' AND status IN ('PENDING', 'SUBMITTED')
      ORDER BY created_at ASC LIMIT 1;
    IF nxt.id IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    IF nxt.id IS DISTINCT FROM op.id THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    RETURN jsonb_build_object(
      'status', 'success',
      'providerOperationId', nxt.id,
      'idempotencyKey', nxt.idempotency_key,
      'attemptId', NULL,
      'amountMinor', 0,
      'currency', ord.currency,
      'mode', 'setup',
      'checkoutSessionId', nxt.provider_object_id,
      'offSession', true,
      'serviceOrderId', ord.id,
      'obligationId', NULL,
      'customerId', ord.customer_id,
      'orderRef', ord.public_ref
    );
  END IF;
  IF att.id IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  SELECT * INTO nxt FROM public.provider_operations WHERE id = att.provider_operation_id;
  IF nxt.id IS NULL OR nxt.customer_id IS DISTINCT FROM v_customer
    OR nxt.service_order_id IS DISTINCT FROM ord.id
    OR nxt.obligation_id IS DISTINCT FROM ob.id
    OR nxt.status NOT IN ('PENDING', 'SUBMITTED')
    OR nxt.kind IS DISTINCT FROM op.kind
  THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF att.status NOT IN ('CREATED', 'SUBMITTED', 'REQUIRES_ACTION') THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  IF nxt.id IS DISTINCT FROM op.id THEN
    walk := op.id;
    n := 0;
    WHILE n < 8 AND walk IS NOT NULL AND walk IS DISTINCT FROM nxt.id LOOP
      digest := md5('checkout-refresh:' || walk::text);
      replacement_key := (
        substr(digest, 1, 8) || '-' || substr(digest, 9, 4) || '-' ||
        '4' || substr(digest, 14, 3) || '-' || '8' || substr(digest, 18, 3) || '-' ||
        substr(digest, 21, 12)
      )::uuid;
      SELECT id, kind INTO walk, walk_kind FROM public.provider_operations WHERE idempotency_key = replacement_key;
      IF walk IS NOT NULL AND walk_kind IS DISTINCT FROM op.kind THEN
        RETURN jsonb_build_object('status', 'unavailable');
      END IF;
      n := n + 1;
    END LOOP;
    IF walk IS DISTINCT FROM nxt.id THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
  ELSIF named_attempt IS NOT NULL AND named_attempt IS DISTINCT FROM att.id THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  IF p_operation = 'refresh_checkout' THEN
    BEGIN
      named_refresh := NULLIF(p_data->>'namedProviderOperation', '')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END;
    IF named_refresh IS NOT NULL
      AND named_refresh IS DISTINCT FROM nxt.id
      AND named_refresh IS DISTINCT FROM named_op
    THEN
      walk := named_refresh;
      found := false;
      n := 0;
      WHILE n < 8 AND walk IS NOT NULL LOOP
        digest := md5('checkout-refresh:' || walk::text);
        replacement_key := (
          substr(digest, 1, 8) || '-' || substr(digest, 9, 4) || '-' ||
          '4' || substr(digest, 14, 3) || '-' || '8' || substr(digest, 18, 3) || '-' ||
          substr(digest, 21, 12)
        )::uuid;
        SELECT id INTO walk FROM public.provider_operations WHERE idempotency_key = replacement_key;
        IF walk IS NOT DISTINCT FROM nxt.id THEN
          found := true;
          EXIT;
        END IF;
        n := n + 1;
      END LOOP;
      IF NOT found THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    END IF;
  END IF;

  SELECT * INTO next_att FROM public.payment_attempts WHERE provider_operation_id = nxt.id;
  current := jsonb_build_object(
    'status', 'success',
    'providerOperationId', nxt.id,
    'idempotencyKey', nxt.idempotency_key,
    'attemptId', coalesce(next_att.id, att.id),
    'amountMinor', coalesce(ob.amount_minor, 0),
    'currency', ord.currency,
    'mode', 'payment',
    'offSession', false,
    'customerId', ord.customer_id,
    'serviceOrderId', ord.id,
    'obligationId', ob.id,
    'orderRef', ord.public_ref,
    'checkoutSessionId', coalesce(next_att.stripe_checkout_session_id, att.stripe_checkout_session_id)
  );
  IF nxt.id IS DISTINCT FROM op.id THEN
    current := current || jsonb_build_object('replay', true);
  END IF;
  RETURN current;
END;
$$;
REVOKE ALL ON FUNCTION admin_private.customer_payment_cached_current_v1(
  jsonb, uuid, uuid, text, text, text, uuid, jsonb, boolean
) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.customer_portal_payment_command_v1(
  p_token_hash text,
  p_request uuid,
  p_reference text,
  p_selector text,
  p_operation text,
  p_data jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $command$
DECLARE
  v_customer uuid;
  v_auth uuid;
  v_email text;
  v_case uuid;
  a public.customer_actions;
  fp text;
  cached jsonb;
  matches integer;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' THEN RETURN NULL; END IF;
  SELECT customer_id, auth_user_id, email INTO v_customer, v_auth, v_email
  FROM admin_private.customer_portal_actor_v1(p_token_hash);
  IF v_customer IS NULL OR v_auth IS NULL OR v_email IS NULL THEN RETURN NULL; END IF;
  IF p_request IS NULL OR p_reference IS NULL OR p_selector IS NULL OR p_operation IS NULL OR p_data IS NULL
    OR p_reference !~ '^(PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$'
    OR p_selector !~ '^ca-[a-f0-9]{64}$'
    OR p_operation NOT IN ('confirm_consent', 'start_checkout')
    OR jsonb_typeof(p_data) <> 'object' OR octet_length(p_data::text) > 4096
  THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  IF p_operation = 'confirm_consent' AND p_data IS DISTINCT FROM '{"accepted":true}'::jsonb THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF p_operation = 'start_checkout' AND (
    p_data->>'idempotencyKey' IS NULL
    OR p_data->>'idempotencyKey' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR NOT (
      p_data = jsonb_build_object('idempotencyKey', p_data->>'idempotencyKey')
      OR (
        p_data->>'declaredLivemode' IN ('true', 'false')
        AND p_data = jsonb_build_object('idempotencyKey', p_data->>'idempotencyKey', 'declaredLivemode', p_data->>'declaredLivemode')
      )
    )
  ) THEN RETURN jsonb_build_object('status', 'invalid'); END IF;
  IF p_operation = 'start_checkout' AND NOT admin_private.payment_external_lane_allowed_v1(p_data->>'declaredLivemode') THEN
    RETURN jsonb_build_object('status','denied','reason','lane_mismatch');
  END IF;
  fp := md5(jsonb_build_array(p_reference, p_selector, p_operation, p_data)::text);
  cached := admin_private.customer_action_receipt_v1(v_auth, p_request, fp);
  IF cached IS NOT NULL THEN
    RETURN admin_private.customer_payment_cached_current_v1(
      cached, v_auth, v_customer, p_reference, p_selector, p_operation, NULL, p_data, true
    );
  END IF;
  v_case := admin_private.customer_portal_owned_case_v1(v_customer, p_reference);
  IF v_case IS NULL THEN RETURN jsonb_build_object('status', 'not_found'); END IF;
  SELECT count(*) INTO matches
  FROM public.customer_actions action
  WHERE action.case_id = v_case AND action.customer_id = v_customer
    AND admin_private.customer_portal_action_selector_v1(action.id) = p_selector;
  IF matches <> 1 THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  SELECT * INTO a
  FROM public.customer_actions action
  WHERE action.case_id = v_case AND action.customer_id = v_customer
    AND admin_private.customer_portal_action_selector_v1(action.id) = p_selector
  FOR UPDATE;
  IF a.id IS NULL OR lower(a.expected_email_snapshot) IS DISTINCT FROM lower(v_email) THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF p_operation = 'confirm_consent' AND a.kind <> 'MANAGED_PAYMENT_SETUP' THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF p_operation = 'start_checkout' AND a.kind NOT IN ('GUIDED_PAYMENT', 'MANAGED_PAYMENT_SETUP', 'PAYMENT_RECOVERY') THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  RETURN admin_private.customer_payment_apply_v1(
    a.id, v_auth, p_request, fp, p_operation, p_data, 'CUSTOMER_PORTAL', v_customer, v_case, v_email
  );
END;
$command$;

CREATE OR REPLACE FUNCTION public.customer_portal_checkout_attempt_v1(
  p_token_hash text, p_reference text, p_selector text, p_request uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_customer uuid; v_auth uuid; v_email text; v_case uuid; a public.customer_actions;
  ord public.service_orders; ob public.payment_obligations; att public.payment_attempts; op public.provider_operations;
  matches integer; fp text; cached jsonb; elig jsonb;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' THEN RETURN NULL; END IF;
  SELECT customer_id, auth_user_id, email INTO v_customer, v_auth, v_email
  FROM admin_private.customer_portal_actor_v1(p_token_hash);
  IF v_customer IS NULL OR v_auth IS NULL OR v_email IS NULL THEN RETURN NULL; END IF;
  IF p_reference IS NULL OR p_selector IS NULL
    OR p_reference !~ '^(PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$'
    OR p_selector !~ '^ca-[a-f0-9]{64}$'
  THEN RETURN jsonb_build_object('status','unavailable'); END IF;
  IF p_request IS NOT NULL THEN
    fp := md5(jsonb_build_array(p_reference, p_selector, 'refresh_checkout')::text);
    cached := admin_private.customer_action_receipt_v1(v_auth, p_request, fp);
    IF cached IS NOT NULL THEN
      RETURN admin_private.customer_payment_cached_current_v1(
        cached, v_auth, v_customer, p_reference, p_selector, 'refresh_checkout', NULL,
        jsonb_build_object(
          'declaredLivemode',
          CASE WHEN admin_private.payment_expected_livemode_v1() THEN 'true' ELSE 'false' END
        ),
        true
      );
    END IF;
  END IF;
  v_case := admin_private.customer_portal_owned_case_v1(v_customer, p_reference);
  IF v_case IS NULL THEN RETURN jsonb_build_object('status','not_found'); END IF;
  SELECT count(*) INTO matches FROM public.customer_actions action
  WHERE action.case_id = v_case AND action.customer_id = v_customer
    AND admin_private.customer_portal_action_selector_v1(action.id) = p_selector;
  IF matches <> 1 THEN RETURN jsonb_build_object('status','unavailable'); END IF;
  SELECT * INTO a FROM public.customer_actions action
  WHERE action.case_id = v_case AND action.customer_id = v_customer
    AND admin_private.customer_portal_action_selector_v1(action.id) = p_selector;
  IF a.id IS NULL OR a.kind <> 'GUIDED_PAYMENT'
    OR lower(a.expected_email_snapshot) IS DISTINCT FROM lower(v_email)
    OR NOT admin_private.customer_action_eligible_v1(a)
  THEN RETURN jsonb_build_object('status','unavailable'); END IF;
  SELECT * INTO ord FROM public.service_orders WHERE id = a.service_order_id AND customer_id = v_customer;
  SELECT * INTO ob FROM public.payment_obligations WHERE id = a.payment_obligation_id AND service_order_id = ord.id;
  IF ord.id IS NULL OR ob.id IS NULL OR ob.state IN ('PAID','VOID') OR ob.kind <> 'UPFRONT' THEN
    RETURN jsonb_build_object('status', CASE WHEN ob.state = 'PAID' THEN 'confirming' ELSE 'none' END);
  END IF;
  IF admin_private.obligation_has_blocking_invoice_v1(ob.id) THEN
    RETURN jsonb_build_object('status','none');
  END IF;
  IF NOT admin_private.payment_external_lane_allowed_v1(
    CASE WHEN admin_private.payment_expected_livemode_v1() THEN 'true' ELSE 'false' END
  ) THEN
    RETURN jsonb_build_object('status','denied','reason','lane_mismatch');
  END IF;
  elig := admin_private.evaluate_commercial_eligibility_v1(
    ord.business_id, ord.service_code, ord.tax_behaviour, ord.currency, ord.amount_minor, ord.location_id, false
  );
  IF coalesce(elig->>'ok', 'false') IS DISTINCT FROM 'true' THEN
    RETURN jsonb_build_object(
      'status', 'eligibility_blocked',
      'reason', coalesce(elig->>'reason', 'pending_review'),
      'message', admin_private.commercial_eligibility_message_v1()
    );
  END IF;
  SELECT * INTO att FROM public.payment_attempts
    WHERE obligation_id = ob.id AND status IN ('CREATED','SUBMITTED','REQUIRES_ACTION') AND purpose = 'CHECKOUT'
    ORDER BY created_at ASC LIMIT 1;
  IF att.id IS NULL OR att.stripe_checkout_session_id IS NULL
    OR att.service_order_id IS DISTINCT FROM ord.id
    OR att.obligation_id IS DISTINCT FROM ob.id
  THEN
    RETURN jsonb_build_object('status','none');
  END IF;
  SELECT * INTO op FROM public.provider_operations WHERE id = att.provider_operation_id;
  IF op.id IS NULL OR op.kind <> 'CREATE_CHECKOUT_SESSION' OR op.customer_id <> v_customer
    OR op.service_order_id IS DISTINCT FROM ord.id
    OR op.obligation_id IS DISTINCT FROM ob.id
    OR op.status NOT IN ('PENDING','SUBMITTED')
  THEN
    RETURN jsonb_build_object('status','none');
  END IF;
  RETURN jsonb_build_object(
    'status', CASE
      WHEN EXISTS (
        SELECT 1 FROM public.payment_attempts prev
        WHERE prev.obligation_id = ob.id AND prev.id <> att.id AND prev.status = 'CANCELLED'
          AND prev.failure_code = 'checkout_expired' AND prev.failed_at > now() - interval '2 minutes'
      ) THEN 'resume' ELSE 'recorded' END,
    'providerOperationId', op.id, 'idempotencyKey', op.idempotency_key, 'attemptId', att.id,
    'amountMinor', ob.amount_minor, 'currency', ob.currency, 'mode', 'payment',
    'customerId', ord.customer_id, 'serviceOrderId', ord.id, 'obligationId', ob.id,
    'orderRef', ord.public_ref, 'checkoutSessionId', att.stripe_checkout_session_id
  );
END; $$;

CREATE OR REPLACE FUNCTION public.customer_portal_checkout_refresh_v1(
  p_token_hash text, p_request uuid, p_reference text, p_selector text, p_operation uuid, p_livemode boolean DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_customer uuid; v_auth uuid; v_email text; v_case uuid; a public.customer_actions;
  ord public.service_orders; ob public.payment_obligations; op public.provider_operations;
  matches integer; fp text; cached jsonb; replaced jsonb; nxt public.payment_attempts; elig jsonb;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' THEN RETURN NULL; END IF;
  SELECT customer_id, auth_user_id, email INTO v_customer, v_auth, v_email
  FROM admin_private.customer_portal_actor_v1(p_token_hash);
  IF v_customer IS NULL OR v_auth IS NULL OR v_email IS NULL THEN RETURN NULL; END IF;
  IF p_request IS NULL OR p_reference IS NULL OR p_selector IS NULL OR p_operation IS NULL
    OR p_reference !~ '^(PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$'
    OR p_selector !~ '^ca-[a-f0-9]{64}$'
  THEN RETURN jsonb_build_object('status','unavailable'); END IF;
  fp := md5(jsonb_build_array(p_reference, p_selector, 'refresh_checkout')::text);
  cached := admin_private.customer_action_receipt_v1(v_auth, p_request, fp);
  IF cached IS NOT NULL THEN
    RETURN admin_private.customer_payment_cached_current_v1(
      cached, v_auth, v_customer, p_reference, p_selector, 'refresh_checkout', NULL,
      jsonb_strip_nulls(jsonb_build_object(
        'declaredLivemode', CASE
          WHEN p_livemode IS TRUE THEN 'true'
          WHEN p_livemode IS FALSE THEN 'false'
          ELSE NULL
        END,
        'namedProviderOperation', p_operation::text
      )),
      true
    );
  END IF;
  v_case := admin_private.customer_portal_owned_case_v1(v_customer, p_reference);
  IF v_case IS NULL THEN RETURN jsonb_build_object('status','not_found'); END IF;
  SELECT count(*) INTO matches FROM public.customer_actions action
  WHERE action.case_id = v_case AND action.customer_id = v_customer
    AND admin_private.customer_portal_action_selector_v1(action.id) = p_selector;
  IF matches <> 1 THEN RETURN jsonb_build_object('status','unavailable'); END IF;
  SELECT * INTO a FROM public.customer_actions action
  WHERE action.case_id = v_case AND action.customer_id = v_customer
    AND admin_private.customer_portal_action_selector_v1(action.id) = p_selector
  FOR UPDATE;
  IF a.id IS NULL OR a.kind <> 'GUIDED_PAYMENT'
    OR lower(a.expected_email_snapshot) IS DISTINCT FROM lower(v_email)
    OR NOT admin_private.customer_action_eligible_v1(a)
  THEN RETURN jsonb_build_object('status','unavailable'); END IF;
  SELECT * INTO ord FROM public.service_orders WHERE id = a.service_order_id AND customer_id = v_customer;
  SELECT * INTO ob FROM public.payment_obligations WHERE id = a.payment_obligation_id AND service_order_id = ord.id FOR UPDATE;
  IF ord.id IS NULL OR ob.id IS NULL THEN RETURN jsonb_build_object('status','unavailable'); END IF;
  IF ob.state = 'PAID' THEN RETURN jsonb_build_object('status','confirming'); END IF;
  IF ob.state = 'VOID' OR ob.kind <> 'UPFRONT' THEN RETURN jsonb_build_object('status','denied'); END IF;
  elig := admin_private.evaluate_commercial_eligibility_v1(
    ord.business_id, ord.service_code, ord.tax_behaviour, ord.currency, ord.amount_minor, ord.location_id, false
  );
  IF coalesce(elig->>'ok', 'false') IS DISTINCT FROM 'true' THEN
    RETURN jsonb_build_object(
      'status', 'eligibility_blocked',
      'reason', coalesce(elig->>'reason', 'pending_review'),
      'message', admin_private.commercial_eligibility_message_v1()
    );
  END IF;
  SELECT * INTO op FROM public.provider_operations WHERE id = p_operation;
  IF op.id IS NULL OR op.customer_id <> v_customer OR op.obligation_id IS DISTINCT FROM ob.id
    OR op.service_order_id IS DISTINCT FROM ord.id OR op.kind <> 'CREATE_CHECKOUT_SESSION'
  THEN RETURN jsonb_build_object('status','denied','reason','stale'); END IF;
  replaced := public.payment_replace_expired_checkout_v1(op.id, p_livemode);
  IF replaced->>'status' = 'denied' AND replaced->>'reason' = 'already_succeeded' THEN
    RETURN jsonb_build_object('status','confirming');
  END IF;
  IF replaced->>'status' IS DISTINCT FROM 'success' OR replaced->>'providerOperationId' IS NULL THEN
    RETURN replaced;
  END IF;
  SELECT * INTO nxt FROM public.payment_attempts WHERE provider_operation_id = (replaced->>'providerOperationId')::uuid;
  replaced := replaced || jsonb_build_object(
    'amountMinor', ob.amount_minor, 'currency', ob.currency, 'mode', 'payment',
    'customerId', ord.customer_id, 'serviceOrderId', ord.id, 'obligationId', ob.id,
    'orderRef', ord.public_ref, 'attemptId', COALESCE(nxt.id, NULLIF(replaced->>'attemptId','')::uuid),
    'checkoutSessionId', nxt.stripe_checkout_session_id
  );
  INSERT INTO admin_private.customer_action_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, v_auth, fp, replaced);
  RETURN replaced;
END; $$;

CREATE OR REPLACE FUNCTION admin_private.customer_payment_apply_v1(
  p_action_id uuid,
  p_actor uuid,
  p_request uuid,
  p_fingerprint text,
  p_operation text,
  p_data jsonb,
  p_channel text,
  p_customer uuid,
  p_case uuid,
  p_bound_email text
) RETURNS jsonb
LANGUAGE plpgsql
SET search_path=''
AS $apply$
DECLARE
  a public.customer_actions;
  fp text;
  cached jsonb;
  result jsonb;
  ord public.service_orders;
  qv public.quote_versions;
  consent public.payment_consents;
  ob public.payment_obligations;
  op public.provider_operations;
  elig jsonb;
  att public.payment_attempts;
  n integer;
  prior public.payment_attempts;
BEGIN
  IF p_operation = 'start_checkout' AND NOT admin_private.payment_external_lane_allowed_v1(p_data->>'declaredLivemode') THEN
    RETURN jsonb_build_object('status','denied','reason','lane_mismatch');
  END IF;
  IF p_action_id IS NULL OR p_actor IS NULL OR p_request IS NULL OR p_fingerprint IS NULL
    OR p_operation IS NULL OR p_operation NOT IN ('confirm_consent', 'start_checkout')
    OR p_data IS NULL OR jsonb_typeof(p_data) <> 'object'
    OR p_channel IS NULL OR p_channel NOT IN ('CUSTOMER_OTP', 'CUSTOMER_PORTAL')
  THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  fp := p_fingerprint;
  SELECT * INTO a FROM public.customer_actions WHERE id = p_action_id FOR UPDATE;
  IF a.id IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  IF p_customer IS NOT NULL AND a.customer_id IS DISTINCT FROM p_customer THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF p_case IS NOT NULL AND a.case_id IS DISTINCT FROM p_case THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF p_bound_email IS NOT NULL AND lower(a.expected_email_snapshot) IS DISTINCT FROM lower(p_bound_email) THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF NOT admin_private.customer_action_eligible_v1(a) THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  SELECT * INTO ord FROM public.service_orders WHERE id = a.service_order_id FOR UPDATE;
  IF ord.id IS NULL OR ord.customer_id IS DISTINCT FROM a.customer_id THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF p_customer IS NOT NULL AND ord.customer_id IS DISTINCT FROM p_customer THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF p_case IS NOT NULL AND ord.case_id IS DISTINCT FROM p_case THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  SELECT * INTO qv FROM public.quote_versions WHERE id = ord.quote_version_id;

  IF p_operation = 'start_checkout' THEN
    elig := admin_private.evaluate_commercial_eligibility_v1(ord.business_id, ord.service_code, ord.tax_behaviour, ord.currency, ord.amount_minor, ord.location_id, false);
    IF coalesce(elig->>'ok', 'false') IS DISTINCT FROM 'true' THEN
      RETURN jsonb_build_object('status', 'eligibility_blocked', 'reason', coalesce(elig->>'reason', 'pending_review'), 'message', admin_private.commercial_eligibility_message_v1());
    END IF;
  END IF;
  cached := admin_private.customer_action_receipt_v1(p_actor, p_request, fp);
  IF cached IS NOT NULL THEN
    RETURN admin_private.customer_payment_cached_current_v1(
      cached, p_actor, coalesce(p_customer, a.customer_id), NULL, NULL, p_operation, a.id, p_data, false
    );
  END IF;

  IF p_operation = 'confirm_consent' THEN
    IF a.kind <> 'MANAGED_PAYMENT_SETUP' THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    IF p_data->'accepted' IS DISTINCT FROM 'true'::jsonb THEN RETURN jsonb_build_object('status', 'invalid'); END IF;
    SELECT * INTO consent FROM public.payment_consents WHERE service_order_id = ord.id;
    IF consent.id IS NULL THEN
      INSERT INTO public.payment_consents(
        customer_id, service_order_id, quote_id, quote_version_id, case_id, amount_minor, currency, payment_model,
        success_definition, consent_text, consent_version, auth_user_id, expected_email_snapshot, customer_action_id
      ) VALUES (
        ord.customer_id, ord.id, ord.quote_id, ord.quote_version_id, ord.case_id, ord.amount_minor, ord.currency, 'SUCCESS_FEE',
        qv.success_definition, admin_private.success_fee_consent_text_v1(), 'SUCCESS_FEE_CONSENT_V1',
        p_actor, a.expected_email_snapshot, a.id
      ) RETURNING * INTO consent;
      PERFORM admin_private.write_payment_ledger_v1(ord.customer_id, ord.id, NULL, 'CONSENT_RECORDED', ord.amount_minor, ord.currency, NULL, 'CUSTOMER', p_actor, 'MANAGED_SETUP');
    END IF;
    result := jsonb_build_object('status','success','consentId', consent.id, 'consentVersion', consent.consent_version);
  ELSE
    IF a.kind = 'MANAGED_PAYMENT_SETUP' THEN
      SELECT * INTO consent FROM public.payment_consents
        WHERE service_order_id = ord.id AND customer_id = ord.customer_id
          AND quote_version_id = ord.quote_version_id AND amount_minor = ord.amount_minor
          AND success_definition = qv.success_definition;
      IF consent.id IS NULL THEN RETURN jsonb_build_object('status', 'denied'); END IF;
    ELSIF a.kind IN ('GUIDED_PAYMENT','PAYMENT_RECOVERY') THEN
      SELECT * INTO ob FROM public.payment_obligations WHERE id = a.payment_obligation_id FOR UPDATE;
      IF ob.id IS NULL OR ob.state IN ('PAID','VOID') THEN RETURN jsonb_build_object('status', 'denied'); END IF;
      IF admin_private.obligation_has_blocking_invoice_v1(ob.id) THEN
        RETURN jsonb_build_object('status', 'denied');
      END IF;
      PERFORM pg_advisory_xact_lock(hashtextextended(ob.id::text, 14));
      IF a.kind = 'PAYMENT_RECOVERY' THEN
        SELECT * INTO prior FROM public.payment_attempts
          WHERE obligation_id = ob.id AND status IN ('CREATED','SUBMITTED','REQUIRES_ACTION')
            AND purpose IN ('CHECKOUT','OFF_SESSION')
            AND stripe_payment_intent_id IS NOT NULL
          ORDER BY created_at ASC LIMIT 1;
        IF prior.id IS NOT NULL THEN
          SELECT * INTO op FROM public.provider_operations WHERE id = prior.provider_operation_id;
          IF op.status <> 'CANCELLED' THEN
            SELECT * INTO op FROM public.provider_operations
              WHERE obligation_id = ob.id AND kind = 'CANCEL_PAYMENT_INTENT' AND status IN ('PENDING','SUBMITTED')
              ORDER BY created_at ASC LIMIT 1;
            IF op.id IS NULL THEN
              INSERT INTO public.provider_operations(idempotency_key, kind, purpose, customer_id, service_order_id, obligation_id, status)
              VALUES (extensions.gen_random_uuid(), 'CANCEL_PAYMENT_INTENT', 'RECOVERY', ord.customer_id, ord.id, ob.id, 'PENDING')
              RETURNING * INTO op;
            END IF;
            result := jsonb_build_object(
              'status','needs_cancel','paymentIntentId', prior.stripe_payment_intent_id,
              'attemptId', prior.id, 'providerOperationId', op.id, 'idempotencyKey', op.idempotency_key,
              'serviceOrderId', ord.id, 'obligationId', ob.id, 'customerId', ord.customer_id
            );
            INSERT INTO admin_private.customer_action_command_receipts VALUES (p_request, p_actor, fp, result, now());
            RETURN result;
          END IF;
        END IF;
      END IF;
    ELSE
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF ob.id IS NOT NULL THEN
      SELECT * INTO att FROM public.payment_attempts
        WHERE obligation_id = ob.id AND status IN ('CREATED','SUBMITTED','REQUIRES_ACTION')
          AND purpose = CASE a.kind WHEN 'PAYMENT_RECOVERY' THEN 'RECOVERY' ELSE 'CHECKOUT' END
        ORDER BY created_at ASC LIMIT 1;
      IF att.id IS NOT NULL THEN
        SELECT * INTO op FROM public.provider_operations WHERE id = att.provider_operation_id;
        IF (a.kind = 'GUIDED_PAYMENT' AND op.kind IS DISTINCT FROM 'CREATE_CHECKOUT_SESSION')
          OR (a.kind = 'PAYMENT_RECOVERY' AND op.kind IS DISTINCT FROM 'CREATE_RECOVERY_SESSION')
          OR att.purpose IN ('INVOICE','OFF_SESSION')
        THEN
          RETURN jsonb_build_object('status', 'denied');
        END IF;
        result := jsonb_build_object(
          'status','success','providerOperationId', op.id, 'idempotencyKey', op.idempotency_key,
          'attemptId', att.id, 'amountMinor', coalesce(ob.amount_minor, 0), 'currency', ord.currency,
          'mode', CASE a.kind WHEN 'PAYMENT_RECOVERY' THEN 'payment' ELSE 'payment' END,
          'checkoutSessionId', att.stripe_checkout_session_id, 'reused', true,
          'offSession', false, 'serviceOrderId', ord.id, 'obligationId', ob.id,
          'customerId', ord.customer_id, 'orderRef', ord.public_ref
        );
        INSERT INTO admin_private.customer_action_command_receipts VALUES (p_request, p_actor, fp, result, now());
        RETURN result;
      END IF;
      IF EXISTS (
        SELECT 1 FROM public.payment_attempts
        WHERE obligation_id = ob.id AND status IN ('CREATED','SUBMITTED','REQUIRES_ACTION')
          AND purpose <> CASE a.kind WHEN 'PAYMENT_RECOVERY' THEN 'RECOVERY' ELSE 'CHECKOUT' END
      ) THEN
        RETURN jsonb_build_object('status', 'denied');
      END IF;
      IF admin_private.obligation_has_blocking_invoice_v1(ob.id) THEN
        RETURN jsonb_build_object('status', 'denied');
      END IF;
    ELSIF a.kind = 'MANAGED_PAYMENT_SETUP' THEN
      SELECT * INTO op FROM public.provider_operations
        WHERE service_order_id = ord.id AND kind = 'CREATE_SETUP_SESSION' AND status IN ('PENDING','SUBMITTED')
        ORDER BY created_at ASC LIMIT 1;
      IF op.id IS NOT NULL THEN
        result := jsonb_build_object(
          'status','success','providerOperationId', op.id, 'idempotencyKey', op.idempotency_key,
          'attemptId', NULL, 'amountMinor', 0, 'currency', ord.currency, 'mode', 'setup',
          'checkoutSessionId', op.provider_object_id, 'reused', true,
          'offSession', true, 'serviceOrderId', ord.id, 'obligationId', NULL,
          'customerId', ord.customer_id, 'orderRef', ord.public_ref
        );
        INSERT INTO admin_private.customer_action_command_receipts VALUES (p_request, p_actor, fp, result, now());
        RETURN result;
      END IF;
    END IF;
    INSERT INTO public.provider_operations(idempotency_key, kind, purpose, customer_id, service_order_id, obligation_id, status)
    VALUES (
      coalesce(NULLIF(p_data->>'idempotencyKey','')::uuid, extensions.gen_random_uuid()),
      CASE a.kind WHEN 'MANAGED_PAYMENT_SETUP' THEN 'CREATE_SETUP_SESSION' WHEN 'PAYMENT_RECOVERY' THEN 'CREATE_RECOVERY_SESSION' ELSE 'CREATE_CHECKOUT_SESSION' END,
      CASE a.kind WHEN 'MANAGED_PAYMENT_SETUP' THEN 'SETUP' WHEN 'PAYMENT_RECOVERY' THEN 'RECOVERY' ELSE 'UPFRONT' END,
      ord.customer_id, ord.id, ob.id, 'PENDING'
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
    SELECT * INTO op FROM public.provider_operations
      WHERE service_order_id = ord.id AND kind = CASE a.kind WHEN 'MANAGED_PAYMENT_SETUP' THEN 'CREATE_SETUP_SESSION' WHEN 'PAYMENT_RECOVERY' THEN 'CREATE_RECOVERY_SESSION' ELSE 'CREATE_CHECKOUT_SESSION' END
        AND status IN ('PENDING','SUBMITTED')
      ORDER BY created_at DESC LIMIT 1;
    IF ob.id IS NOT NULL THEN
      SELECT coalesce(max(attempt_number),0)+1 INTO n FROM public.payment_attempts WHERE obligation_id = ob.id;
      INSERT INTO public.payment_attempts(obligation_id, service_order_id, provider_operation_id, attempt_number, purpose, status, amount_minor, currency)
      VALUES (ob.id, ord.id, op.id, n, CASE a.kind WHEN 'PAYMENT_RECOVERY' THEN 'RECOVERY' ELSE 'CHECKOUT' END, 'CREATED', ob.amount_minor, ob.currency)
      ON CONFLICT (provider_operation_id) DO NOTHING;
      SELECT * INTO att FROM public.payment_attempts WHERE provider_operation_id = op.id;
    END IF;
    result := jsonb_build_object(
      'status','success','providerOperationId', op.id, 'idempotencyKey', op.idempotency_key,
      'attemptId', att.id, 'amountMinor', coalesce(ob.amount_minor, 0), 'currency', ord.currency,
      'mode', CASE a.kind WHEN 'MANAGED_PAYMENT_SETUP' THEN 'setup' ELSE 'payment' END,
      'offSession', a.kind = 'MANAGED_PAYMENT_SETUP', 'serviceOrderId', ord.id, 'obligationId', ob.id,
      'customerId', ord.customer_id, 'orderRef', ord.public_ref, 'checkoutSessionId', att.stripe_checkout_session_id
    );
  END IF;
  INSERT INTO admin_private.customer_action_command_receipts VALUES (p_request, p_actor, fp, result, now());
  RETURN result;
END;
$apply$;

COMMIT;
