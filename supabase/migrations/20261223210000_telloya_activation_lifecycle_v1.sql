-- Telloya paid-entitlement lifecycle and activation confirmation v3 (DRAFT).
-- Source-only. appliedToDev stays false until a human applies this file.
-- Do not apply 20261223210000 to hosted DEV.
-- Do not apply 20261223210000 to Production.
-- Does not send mail, change provider routing, invent payment dates, or
-- mark forwarding as verified. Does not rewrite historical template versions.

BEGIN;

CREATE FUNCTION admin_private.telloya_paid_entitlement_request_v1(
  p_entitlement uuid,
  p_evidence uuid
) RETURNS uuid
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT (
    substr(digest, 1, 8) || '-' ||
    substr(digest, 9, 4) || '-' ||
    substr(digest, 13, 4) || '-' ||
    substr(digest, 17, 4) || '-' ||
    substr(digest, 21, 12)
  )::uuid
  FROM (
    SELECT md5('telloya-paid-entitlement:' || p_entitlement::text || ':' || p_evidence::text) AS digest
  ) hashed;
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_paid_entitlement_request_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.telloya_apply_paid_entitlement_v1(
  p_subscription uuid,
  p_location uuid,
  p_actor uuid
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  sub public.commercial_subscriptions;
  evidence public.commercial_payment_evidence;
  entitlement public.product_entitlements;
  applied integer := 0;
  event_request uuid;
  from_state text;
BEGIN
  IF p_subscription IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid', 'applied', 0);
  END IF;
  -- Settlement, begin-setup and authorised commands lock the subscription
  -- first, then entitlements by location_id.
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.id IS NULL
    OR sub.state NOT IN ('ACTIVE', 'CANCEL_AT_PERIOD_END')
    OR sub.grant_kind IS DISTINCT FROM 'BILLABLE'
    OR sub.current_period_start IS NULL
    OR sub.current_period_end IS NULL
    OR sub.current_period_end <= sub.current_period_start
    OR sub.current_period_end <= pg_catalog.now()
  THEN
    RETURN jsonb_build_object('status', 'ineligible', 'reason', 'subscription', 'applied', 0);
  END IF;
  SELECT * INTO evidence
  FROM public.commercial_payment_evidence recorded
  WHERE recorded.subscription_id = sub.id
    AND recorded.period_start IS NOT DISTINCT FROM sub.current_period_start
    AND recorded.period_end IS NOT DISTINCT FROM sub.current_period_end
  ORDER BY recorded.created_at DESC
  LIMIT 1;
  IF evidence.id IS NULL THEN
    RETURN jsonb_build_object('status', 'ineligible', 'reason', 'payment_evidence', 'applied', 0);
  END IF;

  FOR entitlement IN
    SELECT * FROM public.product_entitlements recorded
    WHERE recorded.commercial_subscription_id = sub.id
      AND recorded.business_id = sub.business_id
      AND recorded.component_code = 'TELLOYA'
      AND recorded.source_kind = 'COMMERCIAL_SUBSCRIPTION'
      AND (p_location IS NULL OR recorded.location_id = p_location)
      AND recorded.state IN ('PENDING', 'ELIGIBLE')
    ORDER BY recorded.location_id
    FOR UPDATE
  LOOP
    IF entitlement.state = 'ELIGIBLE'
      AND entitlement.eligible_from IS NOT DISTINCT FROM evidence.period_start
      AND entitlement.eligible_to IS NOT DISTINCT FROM evidence.period_end
    THEN
      CONTINUE;
    END IF;
    IF entitlement.state = 'ELIGIBLE'
      AND entitlement.eligible_to IS NOT NULL
      AND entitlement.eligible_to >= evidence.period_end
    THEN
      CONTINUE;
    END IF;
    from_state := entitlement.state;
    event_request := admin_private.telloya_paid_entitlement_request_v1(entitlement.id, evidence.id);
    UPDATE public.product_entitlements recorded
    SET state = 'ELIGIBLE',
        eligible_from = evidence.period_start,
        eligible_to = evidence.period_end,
        updated_at = pg_catalog.now(),
        record_version = recorded.record_version + 1
    WHERE recorded.id = entitlement.id
      AND recorded.state IN ('PENDING', 'ELIGIBLE')
      AND recorded.commercial_subscription_id = sub.id
      AND recorded.location_id = entitlement.location_id
      AND recorded.business_id = sub.business_id;
    IF NOT FOUND THEN
      CONTINUE;
    END IF;
    INSERT INTO public.entitlement_events(
      entitlement_id, actor_id, request_id, from_state, to_state, reason
    )
    SELECT entitlement.id, p_actor, event_request, from_state, 'ELIGIBLE',
      CASE WHEN from_state = 'PENDING' THEN 'verified_paid_period' ELSE 'verified_renewal_period' END
    WHERE NOT EXISTS (
      SELECT 1 FROM public.entitlement_events existing
      WHERE existing.entitlement_id = entitlement.id
        AND existing.request_id = event_request
    );
    applied := applied + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'status', CASE WHEN applied > 0 THEN 'applied' ELSE 'unchanged' END,
    'applied', applied
  );
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_apply_paid_entitlement_v1(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.telloya_apply_paid_entitlement_v1(uuid, uuid, uuid) IS
  'Applies the current verified payment period onto PENDING or ELIGIBLE TELLOYA entitlements. Eligibility is not service activation. Dates come only from matching commercial_payment_evidence. Does not invent periods, change provisions, or record forwarding.';

CREATE FUNCTION admin_private.telloya_apply_paid_entitlement_from_event_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  entitlement public.product_entitlements;
BEGIN
  SELECT * INTO entitlement FROM public.product_entitlements WHERE id = NEW.entitlement_id;
  IF entitlement.id IS NULL OR entitlement.component_code IS DISTINCT FROM 'TELLOYA' THEN
    RETURN NEW;
  END IF;
  PERFORM admin_private.telloya_apply_paid_entitlement_v1(
    entitlement.commercial_subscription_id,
    entitlement.location_id,
    NEW.actor_id
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_apply_paid_entitlement_from_event_v1()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER telloya_apply_paid_entitlement_after_pending
  AFTER INSERT ON public.entitlement_events
  FOR EACH ROW
  WHEN (NEW.to_state = 'PENDING')
  EXECUTE FUNCTION admin_private.telloya_apply_paid_entitlement_from_event_v1();

CREATE FUNCTION admin_private.telloya_apply_paid_entitlement_after_settlement_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Settlement inserts evidence first, then updates the current period.
  -- Apply only after that authoritative period is stored, in the same
  -- transaction. Do not apply from the evidence INSERT.
  PERFORM admin_private.telloya_apply_paid_entitlement_v1(NEW.id, NULL, NULL);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_apply_paid_entitlement_after_settlement_v1()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER telloya_apply_paid_entitlement_after_settlement
  AFTER UPDATE OF current_period_start, current_period_end, state
  ON public.commercial_subscriptions
  FOR EACH ROW
  WHEN (
    NEW.grant_kind = 'BILLABLE'
    AND NEW.state IN ('ACTIVE', 'CANCEL_AT_PERIOD_END')
    AND NEW.current_period_start IS NOT NULL
    AND NEW.current_period_end IS NOT NULL
    AND (
      OLD.current_period_start IS DISTINCT FROM NEW.current_period_start
      OR OLD.current_period_end IS DISTINCT FROM NEW.current_period_end
      OR OLD.state IS DISTINCT FROM NEW.state
    )
  )
  EXECUTE FUNCTION admin_private.telloya_apply_paid_entitlement_after_settlement_v1();

CREATE FUNCTION admin_private.telloya_prerequisite_requirement_v1(p_code text)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_code
    WHEN 'subscription' THEN jsonb_build_object(
      'id', 'subscription',
      'label', 'Paid subscription period',
      'status', 'outstanding',
      'explanation', 'The subscription is not an active billable term with a current verified period. Live answering stays off.'
    )
    WHEN 'entitlement' THEN jsonb_build_object(
      'id', 'entitlement',
      'label', 'Paid Telloya entitlement',
      'status', 'outstanding',
      'explanation', 'This location has no eligible Telloya entitlement for the current verified payment period. Eligibility is not service activation. Live answering stays off.'
    )
    WHEN 'configuration' THEN jsonb_build_object(
      'id', 'configuration',
      'label', 'Receptionist configuration',
      'status', 'outstanding',
      'explanation', 'A current receptionist configuration is missing for this location. Live answering stays off.'
    )
    WHEN 'internal_qa' THEN jsonb_build_object(
      'id', 'internal_qa',
      'label', 'Internal receptionist QA',
      'status', 'outstanding',
      'explanation', 'Internal receptionist QA has not passed for the current configuration. Live answering stays off.'
    )
    WHEN 'acceptance' THEN jsonb_build_object(
      'id', 'acceptance',
      'label', 'Customer acceptance',
      'status', 'outstanding',
      'explanation', 'The customer has not accepted the current receptionist configuration. Live answering stays off.'
    )
    WHEN 'allocation' THEN jsonb_build_object(
      'id', 'allocation',
      'label', 'Allocated number',
      'status', 'outstanding',
      'explanation', 'No allocated telephone number is recorded for this customer and location. Live answering stays off.'
    )
    WHEN 'provider_configuration' THEN jsonb_build_object(
      'id', 'provider_configuration',
      'label', 'Provider configuration',
      'status', 'outstanding',
      'explanation', 'No current DEV provider configuration matches the allocated number for this location. Live answering stays off.'
    )
    ELSE jsonb_build_object(
      'id', coalesce(p_code, 'unknown'),
      'label', 'Activation requirement',
      'status', 'outstanding',
      'explanation', 'A required activation check is outstanding. Live answering stays off.'
    )
  END;
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_prerequisite_requirement_v1(text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.telloya_merge_activation_requirements_v1(
  p_subscription uuid,
  p_location uuid,
  p_base jsonb
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  checks jsonb;
  unmet jsonb;
  base jsonb := coalesce(p_base, '[]'::jsonb);
  merged jsonb := '[]'::jsonb;
  item jsonb;
  code text;
  seen text[] := ARRAY[]::text[];
  grant_open boolean;
  grant_expired boolean;
  grant_revoked boolean;
BEGIN
  checks := admin_private.telloya_dev_direct_dial_prerequisites_v1(p_subscription, p_location);
  unmet := coalesce(checks -> 'unmet', '[]'::jsonb);
  FOR item IN SELECT jsonb_array_elements(base)
  LOOP
    IF item ->> 'id' IS NOT NULL AND unmet @> to_jsonb(item ->> 'id') THEN
      merged := merged || jsonb_build_array(admin_private.telloya_prerequisite_requirement_v1(item ->> 'id'));
    ELSE
      merged := merged || jsonb_build_array(item);
    END IF;
    IF item ->> 'id' IS NOT NULL THEN
      seen := array_append(seen, item ->> 'id');
    END IF;
  END LOOP;
  FOR code IN SELECT jsonb_array_elements_text(unmet)
  LOOP
    IF NOT (code = ANY (seen)) THEN
      merged := merged || jsonb_build_array(admin_private.telloya_prerequisite_requirement_v1(code));
      seen := array_append(seen, code);
    END IF;
  END LOOP;
  grant_open := admin_private.telloya_dev_direct_dial_grant_open_v1(p_subscription, p_location);
  grant_expired := EXISTS (
    SELECT 1 FROM admin_private.telloya_named_operational_grants recorded
    WHERE recorded.environment = 'dev'
      AND recorded.subscription_id = p_subscription
      AND recorded.location_id = p_location
      AND recorded.expires_at IS NOT NULL
      AND recorded.expires_at <= pg_catalog.now()
      AND recorded.revoked_at IS NULL
  );
  grant_revoked := EXISTS (
    SELECT 1 FROM admin_private.telloya_named_operational_grants recorded
    WHERE recorded.environment = 'dev'
      AND recorded.subscription_id = p_subscription
      AND recorded.location_id = p_location
      AND recorded.revoked_at IS NOT NULL
  ) AND NOT grant_open AND NOT grant_expired;
  merged := merged || jsonb_build_array(
    jsonb_build_object(
      'id', 'dev_grant',
      'label', 'DEV operational grant',
      'status', CASE WHEN grant_open THEN 'met' ELSE 'outstanding' END,
      'explanation', CASE
        WHEN grant_open THEN 'A current authorised DEV operational grant is open for this location.'
        WHEN grant_expired THEN 'The DEV operational grant has expired. New calls are not admitted. An admitted call can still finish.'
        WHEN grant_revoked THEN 'The DEV operational grant is revoked. New calls are not admitted. An admitted call can still finish.'
        ELSE 'No valid named DEV operational grant is open. Unsuccessful and expired grants cannot admit calls.'
      END
    )
  );
  RETURN merged;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_merge_activation_requirements_v1(uuid, uuid, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_telloya_activation_command_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_location uuid,
  p_version integer,
  p_environment text,
  p_operation text,
  p_payload jsonb DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  outcome jsonb;
  merged jsonb;
  outstanding jsonb;
BEGIN
  IF p_operation = 'release'
    AND p_environment IS DISTINCT FROM 'dev'
  THEN
    RETURN jsonb_build_object(
      'status', 'denied',
      'reason', 'wrong_environment',
      'live', false,
      'activationPermitted', false
    );
  END IF;
  IF p_operation = 'release'
    AND admin_private.telloya_managed_activation_blocked_v1(p_subscription)
  THEN
    RETURN jsonb_build_object(
      'status', 'denied',
      'reason', 'managed_connection_unverified',
      'live', false,
      'activationPermitted', false
    );
  END IF;
  outcome := admin_private.admin_telloya_activation_command_mvp_v1(
    p_token, p_request, p_subscription, p_location, p_version, p_environment, p_operation, p_payload
  );
  IF p_environment = 'dev'
    AND p_operation IN ('evaluate', 'release', 'welcome', 'recover')
    AND outcome ->> 'status' IS DISTINCT FROM 'unauthorized'
    AND outcome ->> 'status' IS DISTINCT FROM 'invalid'
    AND outcome ->> 'status' IS DISTINCT FROM 'conflict'
    AND outcome ->> 'status' IS DISTINCT FROM 'reauth_required'
  THEN
    merged := admin_private.telloya_merge_activation_requirements_v1(
      p_subscription, p_location, coalesce(outcome -> 'requirements', '[]'::jsonb)
    );
    SELECT item
      INTO outstanding
    FROM jsonb_array_elements(merged) item
    WHERE item ->> 'status' IS DISTINCT FROM 'met'
    LIMIT 1;
    outcome := outcome || jsonb_build_object(
      'requirements', merged,
      'grantOpen', admin_private.telloya_dev_direct_dial_grant_open_v1(p_subscription, p_location)
    );
    IF outstanding IS NOT NULL THEN
      outcome := outcome || jsonb_build_object(
        'nextAction', outstanding ->> 'explanation',
        'unmetRequirement', outstanding ->> 'id'
      );
    END IF;
  END IF;
  RETURN outcome;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_telloya_activation_command_v1(text, uuid, uuid, uuid, integer, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_telloya_activation_command_v1(text, uuid, uuid, uuid, integer, text, text, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.admin_telloya_activation_command_v1(text, uuid, uuid, uuid, integer, text, text, jsonb) IS
  'Auth, version, tenant and request receipts stay in the closed command. Paid entitlement is applied only after those checks. Unmet prerequisites are returned by name. Production remains closed because it has no grants. Eligibility is not LIVE.';

CREATE OR REPLACE FUNCTION public.admin_telloya_dev_operational_grant_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_location uuid,
  p_version integer,
  p_operation text,
  p_payload jsonb DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  s jsonb;
  actor uuid;
  fingerprint text;
  receipt admin_private.commercial_command_receipts;
  sub public.commercial_subscriptions;
  grant_row admin_private.telloya_named_operational_grants;
  owner admin_private.commercial_provider_number_owners%ROWTYPE;
  grant_note text;
  expires timestamptz;
  mode text;
  caller text;
  outcome jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_location IS NULL
    OR p_version IS NULL OR p_version < 1
    OR p_operation IS NULL OR p_operation NOT IN ('grant', 'revoke', 'expire', 'evaluate')
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  fingerprint := md5(jsonb_build_object(
    'operation', 'dev_operational_grant',
    'command', p_operation,
    'subscription', p_subscription,
    'location', p_location,
    'version', p_version,
    'payload', coalesce(p_payload, '{}'::jsonb)
  )::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN receipt.response;
  END IF;
  IF (s ->> 'createdAt')::timestamptz < pg_catalog.now() - interval '30 minutes' THEN
    outcome := jsonb_build_object('status', 'reauth_required', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF p_operation IN ('grant', 'revoke', 'expire')
    AND NOT admin_private.telloya_dev_database_identity_ok_v1()
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'wrong_environment', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('telloya-dev-grant:' || p_subscription::text || ':' || p_location::text, 0));
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.id IS NULL OR sub.business_id IS NULL THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'subscription', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF sub.record_version IS DISTINCT FROM p_version THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.locations loc
    WHERE loc.id = p_location AND loc.business_id = sub.business_id
  ) OR NOT EXISTS (
    SELECT 1 FROM public.product_entitlements entitlement
    WHERE entitlement.commercial_subscription_id = sub.id
      AND entitlement.location_id = p_location
      AND entitlement.business_id = sub.business_id
      AND entitlement.component_code = 'TELLOYA'
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'cross_tenant', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  PERFORM admin_private.telloya_dev_operational_grant_enforce_expiry_v1(p_subscription, p_location);
  IF p_operation = 'grant' THEN
    mode := coalesce(nullif(p_payload ->> 'admissionMode', ''), 'direct_dial');
    IF mode IS DISTINCT FROM 'direct_dial' THEN
      outcome := jsonb_build_object('status', 'invalid', 'reason', 'admission_mode', 'live', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    grant_note := nullif(btrim(p_payload ->> 'note'), '');
    IF grant_note IS NULL OR char_length(grant_note) > 240 THEN
      outcome := jsonb_build_object('status', 'invalid', 'reason', 'note', 'live', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    caller := nullif(p_payload ->> 'authorisedFromE164', '');
    IF caller IS NULL OR caller !~ '^\+[1-9][0-9]{7,14}$' THEN
      outcome := jsonb_build_object('status', 'invalid', 'reason', 'authorised_from_e164', 'live', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    BEGIN
      expires := (p_payload ->> 'expiresAt')::timestamptz;
    EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
      expires := NULL;
    END;
    IF expires IS NULL
      OR expires <= pg_catalog.now() + interval '15 minutes'
      OR expires > pg_catalog.now() + interval '72 hours'
    THEN
      outcome := jsonb_build_object('status', 'invalid', 'reason', 'expires_at', 'live', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
  END IF;
  PERFORM admin_private.telloya_apply_paid_entitlement_v1(p_subscription, p_location, actor);
  SELECT * INTO grant_row
  FROM admin_private.telloya_named_operational_grants existing
  WHERE existing.environment = 'dev'
    AND existing.subscription_id = p_subscription
    AND existing.location_id = p_location
    AND existing.revoked_at IS NULL
  FOR UPDATE;
  IF p_operation = 'evaluate' THEN
    outcome := jsonb_build_object(
      'status', 'success',
      'granted', grant_row.id IS NOT NULL,
      'admissionMode', grant_row.admission_mode,
      'expiresAt', grant_row.expires_at,
      'authorisedFromE164', grant_row.authorised_from_e164,
      'open', admin_private.telloya_dev_operational_grant_open_v1(p_subscription, p_location),
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF p_operation = 'grant' THEN
    SELECT * INTO owner
    FROM admin_private.commercial_provider_number_owners recorded
    WHERE recorded.provider = 'telloya_voice'
      AND recorded.environment = 'dev'
      AND recorded.subscription_id = p_subscription
      AND recorded.location_id = p_location
      AND recorded.business_id = sub.business_id
      AND recorded.customer_id = sub.customer_id;
    IF owner.e164 IS NULL THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'allocation', 'live', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF grant_row.id IS NOT NULL THEN
      UPDATE admin_private.telloya_named_operational_grants existing
      SET admission_mode = mode,
          expires_at = expires,
          note = grant_note,
          granted_by = actor,
          authorised_from_e164 = caller,
          authorised_agent_ref = owner.agent_ref,
          allocated_e164 = owner.e164
      WHERE existing.id = grant_row.id
      RETURNING * INTO grant_row;
    ELSE
      INSERT INTO admin_private.telloya_named_operational_grants (
        environment, subscription_id, location_id, business_id, note, admission_mode,
        expires_at, granted_by, authorised_from_e164, authorised_agent_ref, allocated_e164
      ) VALUES (
        'dev', p_subscription, p_location, sub.business_id, grant_note, mode,
        expires, actor, caller, owner.agent_ref, owner.e164
      )
      RETURNING * INTO grant_row;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM admin_private.telloya_location_operational_releases release
      WHERE release.environment = 'dev'
        AND release.subscription_id = p_subscription
        AND release.location_id = p_location
        AND release.revoked_at IS NULL
    ) THEN
      INSERT INTO admin_private.telloya_location_operational_releases (
        environment, subscription_id, location_id, business_id, note
      ) VALUES (
        'dev', p_subscription, p_location, sub.business_id,
        'DEV operational location release for the named grant. It does not admit another location.'
      );
    END IF;
    IF NOT admin_private.commercial_operational_release_open_v1('dev') THEN
      INSERT INTO admin_private.commercial_operational_releases (environment, purpose, note)
      VALUES ('dev', 'customer_phone', 'DEV operational environment release for named grants only.');
    END IF;
    INSERT INTO admin_private.telloya_named_operational_grant_events (grant_id, action, actor_id, note)
    VALUES (grant_row.id, 'grant', actor, grant_note);
    outcome := jsonb_build_object(
      'status', 'granted',
      'grantId', grant_row.id,
      'admissionMode', mode,
      'expiresAt', expires,
      'authorisedFromE164', caller,
      'live', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF grant_row.id IS NULL THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'grant_not_found', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF p_operation = 'revoke' THEN
    UPDATE public.service_provisions provision_row
    SET state = 'SUSPENDED',
        suspended_at = pg_catalog.now(),
        suspension_reason = 'DEV operational grant revoked. New calls are not admitted.',
        live_at = NULL
    FROM public.product_entitlements entitlement
    WHERE provision_row.entitlement_id = entitlement.id
      AND entitlement.commercial_subscription_id = p_subscription
      AND provision_row.location_id = p_location
      AND provision_row.business_id = sub.business_id
      AND provision_row.state = 'LIVE';
    UPDATE admin_private.telloya_location_operational_releases
    SET revoked_at = pg_catalog.now()
    WHERE environment = 'dev'
      AND subscription_id = p_subscription
      AND location_id = p_location
      AND revoked_at IS NULL;
    UPDATE admin_private.telloya_named_operational_grants existing
    SET revoked_at = pg_catalog.now()
    WHERE existing.id = grant_row.id AND existing.revoked_at IS NULL;
    INSERT INTO admin_private.telloya_named_operational_grant_events (grant_id, action, actor_id, note)
    VALUES (grant_row.id, 'revoke', actor, coalesce(nullif(btrim(p_payload ->> 'note'), ''), 'DEV operational grant revoked.'));
    outcome := jsonb_build_object('status', 'revoked', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF p_operation = 'expire' THEN
    PERFORM admin_private.telloya_dev_operational_grant_enforce_expiry_v1(p_subscription, p_location);
    UPDATE public.service_provisions provision_row
    SET state = 'SUSPENDED',
        suspended_at = pg_catalog.now(),
        suspension_reason = 'DEV operational grant expired. New calls are not admitted.',
        live_at = NULL
    FROM public.product_entitlements entitlement
    WHERE provision_row.entitlement_id = entitlement.id
      AND entitlement.commercial_subscription_id = p_subscription
      AND provision_row.location_id = p_location
      AND provision_row.business_id = sub.business_id
      AND provision_row.state = 'LIVE';
    UPDATE admin_private.telloya_location_operational_releases
    SET revoked_at = pg_catalog.now()
    WHERE environment = 'dev'
      AND subscription_id = p_subscription
      AND location_id = p_location
      AND revoked_at IS NULL;
    UPDATE admin_private.telloya_named_operational_grants existing
    SET expires_at = LEAST(existing.expires_at, pg_catalog.now()),
        revoked_at = coalesce(existing.revoked_at, pg_catalog.now())
    WHERE existing.id = grant_row.id;
    INSERT INTO admin_private.telloya_named_operational_grant_events (grant_id, action, actor_id, note)
    VALUES (grant_row.id, 'expire', actor, coalesce(nullif(btrim(p_payload ->> 'note'), ''), 'DEV operational grant expired.'));
    outcome := jsonb_build_object('status', 'expired', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  RETURN jsonb_build_object('status', 'invalid');
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_telloya_dev_operational_grant_v1(text, uuid, uuid, uuid, integer, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_telloya_dev_operational_grant_v1(text, uuid, uuid, uuid, integer, text, jsonb)
  TO service_role;


CREATE FUNCTION admin_private.telloya_activation_confirmation_state_v1(
  p_environment text,
  p_subscription uuid,
  p_location uuid
) RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_environment = 'production' THEN
    RETURN 'production';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.service_provisions provision
    JOIN public.product_entitlements entitlement ON entitlement.id = provision.entitlement_id
    WHERE entitlement.commercial_subscription_id = p_subscription
      AND provision.location_id = p_location
      AND provision.business_id = entitlement.business_id
      AND provision.state = 'LIVE'
      AND provision.live_at IS NOT NULL
      AND admin_private.telloya_dev_operational_grant_open_v1(p_subscription, p_location)
  ) THEN
    RETURN 'dev_testing';
  END IF;
  RETURN 'inactive';
END;
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_activation_confirmation_state_v1(text, uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.telloya_activation_confirmation_template_v1(
  p_environment text,
  p_subscription uuid,
  p_location uuid
) RETURNS TABLE(
  template_status text,
  template_version integer,
  subject text,
  body text,
  activation_state text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  wanted integer;
  selected_state text;
BEGIN
  selected_state := admin_private.telloya_activation_confirmation_state_v1(p_environment, p_subscription, p_location);
  wanted := CASE selected_state
    WHEN 'production' THEN 2
    WHEN 'dev_testing' THEN 3
    ELSE 1
  END;
  RETURN QUERY
  SELECT template.status, template.version, template.subject_template, template.body_text_template, selected_state
  FROM admin_private.communication_templates template
  WHERE template.template_key = 'TELLOYA_ACTIVATION_CONFIRMATION'
    AND template.version = wanted
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN QUERY
    SELECT template.status, template.version, template.subject_template, template.body_text_template, selected_state
    FROM admin_private.communication_templates template
    WHERE template.template_key = 'TELLOYA_ACTIVATION_CONFIRMATION'
    ORDER BY CASE template.version WHEN wanted THEN 0 ELSE 1 END, template.version DESC
    LIMIT 1;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_activation_confirmation_template_v1(text, uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.telloya_activation_confirmation_render_ok_v1(
  p_environment text,
  p_activation_state text,
  p_template_version integer,
  p_template_body text,
  p_rendered_text text,
  p_rendered_html text
) RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  live_sentence constant text := 'Your Telloya receptionist is now answering calls for this location.';
  closed_sentence constant text := 'Live answering stays off.';
  testing_sentence constant text := 'Authorised DEV operational testing is in place for this location. This is not a live business telephone service, and forwarding has not been verified.';
  state text := coalesce(p_activation_state, 'inactive');
BEGIN
  IF p_rendered_text IS NULL
    OR p_rendered_html IS NULL
    OR char_length(p_rendered_text) < 40
    OR char_length(p_rendered_text) > 8000
    OR char_length(p_rendered_html) < 400
    OR char_length(p_rendered_html) > 30000
    OR p_template_body IS NULL
    OR pg_catalog.strpos(p_rendered_text, p_template_body) = 0
    OR pg_catalog.strpos(p_rendered_html, 'TELLOYA_ACTIVATION_CONFIRMATION') = 0
    OR pg_catalog.strpos(lower(p_rendered_html), '<script') > 0
  THEN
    RETURN false;
  END IF;
  IF state = 'dev_testing' OR (p_environment = 'dev' AND p_template_version = 3) THEN
    RETURN pg_catalog.strpos(p_rendered_text, testing_sentence) > 0
      AND pg_catalog.strpos(p_rendered_text, live_sentence) = 0;
  END IF;
  IF state = 'production' OR (p_environment = 'production' AND p_template_version = 2) THEN
    RETURN pg_catalog.strpos(p_rendered_text, live_sentence) > 0
      AND pg_catalog.strpos(p_rendered_text, testing_sentence) = 0;
  END IF;
  RETURN pg_catalog.strpos(p_rendered_text, closed_sentence) > 0
    AND pg_catalog.strpos(p_rendered_text, live_sentence) = 0;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_activation_confirmation_render_ok_v1(text, text, integer, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION admin_private.admin_telloya_activation_command_closed_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_location uuid,
  p_version integer,
  p_environment text,
  p_operation text,
  p_payload jsonb DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  s jsonb;
  actor uuid;
  fingerprint text;
  receipt admin_private.commercial_command_receipts;
  sub public.commercial_subscriptions;
  loc_business uuid;
  outcome jsonb;
  stored text;
  readiness jsonb;
  requirements jsonb;
  provider_met boolean := false;
  location_release_open boolean := false;
  env_release_open boolean := false;
  constraint_present boolean := false;
  template_status text := 'absent';
  template_version integer;
  template_subject text;
  template_body text;
  recipient_ok boolean := false;
  customer_name text;
  customer_email text;
  business_name text;
  location_name text;
  rendered_text text;
  rendered_html text;
  queued public.communications;
  event_key text;
  bound_grant_id uuid;
  cycle_live_at timestamptz;
  activation_state text;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'unauthorized', 'live', false, 'activationPermitted', false);
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_operation IS NULL OR p_operation NOT IN ('evaluate', 'suspend', 'recover', 'release', 'welcome', 'welcome_queue')
    OR p_environment IS NULL OR p_environment NOT IN ('dev', 'production')
    OR p_request IS NULL OR p_subscription IS NULL OR p_location IS NULL
    OR p_version IS NULL OR p_version < 1
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid', 'live', false, 'activationPermitted', false);
  END IF;

  fingerprint := pg_catalog.md5(pg_catalog.jsonb_build_object(
    'operation', p_operation,
    'subscription', p_subscription,
    'location', p_location,
    'version', p_version,
    'environment', p_environment,
    'content', coalesce(p_payload ->> 'contentFingerprint', ''),
    'cycle', CASE
      WHEN p_operation IN ('welcome', 'welcome_queue') THEN coalesce((
        SELECT provision.live_at::text
        FROM public.service_provisions provision
        JOIN public.product_entitlements entitlement ON entitlement.id = provision.entitlement_id
        WHERE entitlement.commercial_subscription_id = p_subscription
          AND provision.location_id = p_location
          AND provision.state = 'LIVE'
        LIMIT 1
      ), '')
      ELSE ''
    END
  )::text);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN pg_catalog.jsonb_build_object('status', 'conflict', 'live', false, 'activationPermitted', false);
    END IF;
    RETURN receipt.response;
  END IF;
  IF (s ->> 'createdAt')::timestamptz < pg_catalog.now() - interval '30 minutes' THEN
    outcome := pg_catalog.jsonb_build_object('status', 'reauth_required', 'live', false, 'activationPermitted', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('telloya-activation:' || p_subscription::text || ':' || p_location::text, 0));
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.id IS NULL THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'subscription', 'live', false, 'activationPermitted', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF sub.record_version IS DISTINCT FROM p_version THEN
    outcome := pg_catalog.jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false, 'activationPermitted', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  SELECT location.business_id INTO loc_business
  FROM public.locations location
  WHERE location.id = p_location
    AND location.business_id = sub.business_id;
  IF loc_business IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.product_entitlements entitlement
    WHERE entitlement.commercial_subscription_id = sub.id
      AND entitlement.location_id = p_location
      AND entitlement.business_id = sub.business_id
      AND entitlement.component_code = 'TELLOYA'
  ) THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'cross_tenant', 'live', false, 'activationPermitted', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  PERFORM admin_private.telloya_dev_operational_grant_enforce_expiry_v1(sub.id, p_location);
  PERFORM admin_private.telloya_apply_paid_entitlement_v1(sub.id, p_location, actor);

  readiness := admin_private.commercial_activation_readiness_v1(sub.id);
  requirements := coalesce(readiness -> 'requirements', '[]'::jsonb);
  requirements := (
    SELECT coalesce(pg_catalog.jsonb_agg(
      CASE
        WHEN item ->> 'id' = 'payment' AND sub.state IS DISTINCT FROM 'ACTIVE' THEN
          item || pg_catalog.jsonb_build_object(
            'status', 'outstanding',
            'explanation', 'Paid eligibility is the current verified settlement on an active subscription. Past due is not admission eligibility.'
          )
        ELSE item
      END
    ), '[]'::jsonb)
    FROM pg_catalog.jsonb_array_elements(requirements) item
  );

  provider_met := p_environment = 'dev' AND EXISTS (
    SELECT 1
    FROM admin_private.commercial_provider_number_owners owner
    JOIN admin_private.commercial_telephone_provider_configurations config
      ON config.e164 = owner.e164
     AND config.environment = 'dev'
     AND config.status = 'current'
     AND config.revoked_at IS NULL
     AND config.agent_ref = owner.agent_ref
    WHERE owner.provider = 'telloya_voice'
      AND owner.environment = 'dev'
      AND owner.subscription_id = sub.id
      AND owner.location_id = p_location
      AND owner.business_id = sub.business_id
      AND owner.customer_id = sub.customer_id
  );
  location_release_open := EXISTS (
    SELECT 1
    FROM admin_private.telloya_location_operational_releases release
    WHERE release.environment = p_environment
      AND release.subscription_id = sub.id
      AND release.location_id = p_location
      AND release.business_id = sub.business_id
      AND release.revoked_at IS NULL
  );
  env_release_open := admin_private.commercial_operational_release_open_v1(p_environment);
  constraint_present := EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'service_provisions_live_closed'
  );
  requirements := requirements || pg_catalog.jsonb_build_array(
    pg_catalog.jsonb_build_object(
      'id', 'provider_configuration',
      'label', 'Provider configuration',
      'status', CASE WHEN p_environment = 'production' OR NOT provider_met THEN 'outstanding' ELSE 'met' END,
      'explanation', CASE
        WHEN p_environment = 'production' THEN 'Production provider configuration is unverified. The present table accepts only dev, and a dev row is not production evidence.'
        WHEN provider_met THEN 'A current dev configuration matches the number owner for this location.'
        ELSE 'No current dev provider configuration matches this location.'
      END
    ),
    pg_catalog.jsonb_build_object(
      'id', 'location_release',
      'label', 'Customer location release',
      'status', CASE WHEN location_release_open THEN 'met' ELSE 'outstanding' END,
      'explanation', CASE
        WHEN location_release_open THEN 'A release is recorded for this subscription, location, and environment. It does not remove the live-activation constraint.'
        ELSE 'No release is recorded for this subscription, location, and environment. An environment-wide release does not admit this customer.'
      END
    ),
    pg_catalog.jsonb_build_object(
      'id', 'environment_release',
      'label', 'Environment operational release',
      'status', CASE WHEN env_release_open THEN 'met' ELSE 'outstanding' END,
      'explanation', CASE
        WHEN env_release_open THEN 'An environment-wide release is open. It does not by itself admit this location.'
        ELSE 'The environment-wide operational release is closed.'
      END
    ),
    pg_catalog.jsonb_build_object(
      'id', 'forwarded_test_admission',
      'label', 'Forwarded test admission',
      'status', 'outstanding',
      'explanation', 'A forwarded connection test is not an operational admission and is not verified. A direct test stays on its own path.'
    )
  );

  IF p_operation = 'suspend' THEN
    INSERT INTO admin_private.telloya_activation_controls (
      environment, subscription_id, location_id, business_id, state, live
    ) VALUES (
      p_environment, sub.id, p_location, sub.business_id, 'suspended', false
    )
    ON CONFLICT (subscription_id, location_id) DO UPDATE
      SET state = 'suspended',
          environment = EXCLUDED.environment,
          updated_at = pg_catalog.now();
    IF p_environment = 'dev'
      AND admin_private.telloya_dev_direct_dial_grant_open_v1(sub.id, p_location)
    THEN
      UPDATE public.service_provisions provision_row
      SET state = 'SUSPENDED',
          suspended_at = pg_catalog.now(),
          suspension_reason = 'Operator suspended this location. New calls are not admitted.',
          live_at = NULL
      FROM public.product_entitlements entitlement
      WHERE provision_row.entitlement_id = entitlement.id
        AND entitlement.commercial_subscription_id = sub.id
        AND provision_row.location_id = p_location
        AND provision_row.business_id = sub.business_id
        AND provision_row.state = 'LIVE';
      UPDATE admin_private.telloya_location_operational_releases
      SET revoked_at = pg_catalog.now()
      WHERE environment = 'dev'
        AND subscription_id = sub.id
        AND location_id = p_location
        AND revoked_at IS NULL;
    END IF;
  ELSIF p_operation = 'recover' THEN
    UPDATE admin_private.telloya_activation_controls
    SET state = 'closed',
        environment = p_environment,
        updated_at = pg_catalog.now()
    WHERE subscription_id = sub.id
      AND location_id = p_location
      AND state = 'suspended';
    IF p_environment = 'dev'
      AND admin_private.telloya_dev_direct_dial_grant_open_v1(sub.id, p_location)
    THEN
      readiness := admin_private.telloya_dev_direct_dial_prerequisites_v1(sub.id, p_location);
      IF readiness ->> 'ok' IS DISTINCT FROM 'true' THEN
        outcome := pg_catalog.jsonb_build_object(
          'status', 'denied',
          'reason', 'prerequisites_outstanding',
          'live', false,
          'activationPermitted', false,
          'queued', false,
          'delivered', false,
          'unmet', readiness -> 'unmet'
        );
        INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
        VALUES (p_request, actor, fingerprint, outcome);
        RETURN outcome;
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM admin_private.telloya_location_operational_releases release
        WHERE release.environment = 'dev'
          AND release.subscription_id = sub.id
          AND release.location_id = p_location
          AND release.revoked_at IS NULL
      ) THEN
        INSERT INTO admin_private.telloya_location_operational_releases (
          environment, subscription_id, location_id, business_id, note
        ) VALUES (
          'dev', sub.id, p_location, sub.business_id,
          'DEV operational location release restored after recovery. It does not admit another location.'
        );
      END IF;
      UPDATE public.service_provisions provision_row
      SET state = 'LIVE', live_at = pg_catalog.now(), suspended_at = NULL, suspension_reason = NULL
      FROM public.product_entitlements entitlement
      WHERE provision_row.entitlement_id = entitlement.id
        AND entitlement.commercial_subscription_id = sub.id
        AND provision_row.location_id = p_location
        AND provision_row.business_id = sub.business_id
        AND provision_row.state = 'SUSPENDED';
      IF EXISTS (
        SELECT 1 FROM public.service_provisions provision_row
        JOIN public.product_entitlements entitlement ON entitlement.id = provision_row.entitlement_id
        WHERE entitlement.commercial_subscription_id = sub.id
          AND provision_row.location_id = p_location
          AND provision_row.state = 'LIVE'
      ) THEN
        outcome := pg_catalog.jsonb_build_object(
          'status', 'live', 'live', true, 'activationPermitted', true,
          'queued', false, 'delivered', false, 'admissionMode', 'direct_dial', 'recovered', true
        );
        INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
        VALUES (p_request, actor, fingerprint, outcome);
        RETURN outcome;
      END IF;
    ELSE
      UPDATE admin_private.telloya_location_operational_releases
      SET revoked_at = pg_catalog.now()
      WHERE subscription_id = sub.id
        AND location_id = p_location
        AND revoked_at IS NULL;
    END IF;
  ELSIF p_operation = 'release' THEN
    IF p_environment = 'dev'
      AND admin_private.telloya_dev_direct_dial_grant_open_v1(sub.id, p_location)
    THEN
      outcome := admin_private.telloya_dev_operational_release_v1(sub.id, p_location);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    outcome := pg_catalog.jsonb_build_object(
      'status', 'denied',
      'reason', CASE WHEN constraint_present THEN 'live_constraint_present' ELSE 'prerequisites_outstanding' END,
      'live', false,
      'activationPermitted', false,
      'queued', false,
      'delivered', false,
      'requirements', requirements
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  ELSIF p_operation IN ('welcome', 'welcome_queue') THEN
    SELECT selected.template_status, selected.template_version, selected.subject, selected.body, selected.activation_state
      INTO template_status, template_version, template_subject, template_body, activation_state
    FROM admin_private.telloya_activation_confirmation_template_v1(p_environment, sub.id, p_location) selected;
    template_status := coalesce(template_status, 'absent');
    activation_state := coalesce(activation_state, 'inactive');
    SELECT customer.full_name, admin_private.normalize_email_v1(customer.email),
           business.display_name, location.location_name
      INTO customer_name, customer_email, business_name, location_name
    FROM public.customers customer
    JOIN public.businesses business ON business.id = sub.business_id
    JOIN public.locations location ON location.id = p_location AND location.business_id = sub.business_id
    WHERE customer.id = sub.customer_id;
    recipient_ok := customer_email IS NOT NULL AND EXISTS (
      SELECT 1
      FROM public.customer_contact_verifications verification
      WHERE verification.customer_id = sub.customer_id
        AND verification.channel = 'email'
        AND admin_private.normalize_email_v1(verification.verified_value) = customer_email
    );
    IF p_operation = 'welcome_queue' THEN
      IF NOT EXISTS (
        SELECT 1
        FROM public.service_provisions provision
        JOIN public.product_entitlements entitlement ON entitlement.id = provision.entitlement_id
        WHERE entitlement.commercial_subscription_id = sub.id
          AND provision.location_id = p_location
          AND provision.business_id = sub.business_id
          AND provision.state = 'LIVE'
          AND provision.live_at IS NOT NULL
          AND admin_private.telloya_dev_operational_grant_open_v1(sub.id, p_location)
      ) THEN
        outcome := pg_catalog.jsonb_build_object(
          'status', 'denied',
          'reason', 'service_inactive',
          'live', false,
          'activationPermitted', false,
          'queued', false,
          'delivered', false
        );
      ELSIF template_status IS DISTINCT FROM 'APPROVED' THEN
        outcome := pg_catalog.jsonb_build_object(
          'status', 'skipped_draft_template',
          'live', false,
          'activationPermitted', false,
          'queued', false,
          'delivered', false,
          'templateKey', 'TELLOYA_ACTIVATION_CONFIRMATION',
          'activationState', activation_state,
          'templateStatus', template_status,
          'templateVersion', template_version
        );
      ELSIF NOT recipient_ok THEN
        outcome := pg_catalog.jsonb_build_object(
          'status', 'denied',
          'reason', 'recipient_unverified',
          'live', false,
          'activationPermitted', false,
          'queued', false,
          'delivered', false
        );
      ELSE
        rendered_text := p_payload ->> 'renderedText';
        rendered_html := p_payload ->> 'renderedHtml';
        IF NOT admin_private.telloya_activation_confirmation_render_ok_v1(
          p_environment, activation_state, template_version, template_body, rendered_text, rendered_html
        ) THEN
          outcome := pg_catalog.jsonb_build_object(
            'status', 'denied',
            'reason', 'render_rejected',
            'live', false,
            'activationPermitted', false,
            'queued', false,
            'delivered', false
          );
        ELSE
          SELECT provision.live_at, grant_row.id
            INTO cycle_live_at, bound_grant_id
          FROM public.service_provisions provision
          JOIN public.product_entitlements entitlement
            ON entitlement.id = provision.entitlement_id
           AND entitlement.commercial_subscription_id = sub.id
          JOIN admin_private.telloya_named_operational_grants grant_row
            ON grant_row.subscription_id = sub.id
           AND grant_row.location_id = p_location
           AND grant_row.environment = 'dev'
           AND grant_row.revoked_at IS NULL
           AND grant_row.expires_at > pg_catalog.now()
          WHERE provision.location_id = p_location
            AND provision.business_id = sub.business_id
            AND provision.state = 'LIVE'
            AND provision.live_at IS NOT NULL
          LIMIT 1;
          IF cycle_live_at IS NULL OR bound_grant_id IS NULL THEN
            outcome := pg_catalog.jsonb_build_object(
              'status', 'denied',
              'reason', 'service_inactive',
              'live', false,
              'activationPermitted', false,
              'queued', false,
              'delivered', false
            );
          ELSE
          SELECT communication.* INTO queued
          FROM admin_private.telloya_activation_communications bind
          JOIN public.communications communication ON communication.id = bind.communication_id
          WHERE bind.subscription_id = sub.id
            AND bind.location_id = p_location
            AND bind.grant_id = bound_grant_id
            AND bind.live_at IS NOT DISTINCT FROM cycle_live_at
            AND communication.lifecycle = 'QUEUED'
          ORDER BY communication.queued_at DESC
          LIMIT 1;
          IF queued.id IS NOT NULL THEN
            outcome := pg_catalog.jsonb_build_object(
              'status', 'replay',
              'communicationId', queued.id,
              'deliveryStatus', queued.delivery_status,
              'live', true,
              'activationPermitted', true,
              'queued', true,
              'delivered', queued.delivery_status = 'DELIVERED',
              'templateKey', 'TELLOYA_ACTIVATION_CONFIRMATION',
          'activationState', activation_state,
              'templateStatus', template_status,
              'templateVersion', template_version,
              'admissionMode', 'direct_dial'
            );
          ELSE
          INSERT INTO public.communications(
            case_id, customer_id, business_id, commercial_subscription_id,
            channel, communication_type, direction, recipient, subject, body_text, body_html,
            status, lifecycle, delivery_status, template_key, template_version,
            author_id, queued_at, sender_address, reply_to_address,
            content_version, record_version, content_locked, link_key_version
          ) VALUES (
            NULL, sub.customer_id, sub.business_id, sub.id,
            'EMAIL', 'TELLOYA_ACTIVATION_CONFIRMATION', 'OUTBOUND', customer_email,
            template_subject, rendered_text, rendered_html,
            'PENDING', 'QUEUED', 'NONE', 'TELLOYA_ACTIVATION_CONFIRMATION', template_version,
            NULL, pg_catalog.now(), 'support@profilerelaunch.com', 'support@profilerelaunch.com',
            1, 1, true, 1
          ) RETURNING * INTO queued;
          INSERT INTO admin_private.telloya_activation_communications (
            communication_id, subscription_id, location_id, grant_id, live_at
          ) VALUES (
            queued.id, sub.id, p_location, bound_grant_id, cycle_live_at
          );
          event_key := 'send-email:' || queued.id::text || ':v' || queued.content_version::text;
          PERFORM admin_private.enqueue_outbox_v1(
            event_key, 'SEND_EMAIL', 'communication', queued.id,
            pg_catalog.jsonb_build_object('communicationId', queued.id, 'contentVersion', queued.content_version)
          );
          PERFORM admin_private.append_delivery_event_v1(
            queued.id, 'QUEUED', 'Activation confirmation queued from an approved template. Queued is not delivered, and this command does not call a mail provider.'
          );
          outcome := pg_catalog.jsonb_build_object(
            'status', 'queued',
            'communicationId', queued.id,
            'deliveryStatus', 'NONE',
            'live', true,
            'activationPermitted', true,
            'queued', true,
            'delivered', false,
            'templateKey', 'TELLOYA_ACTIVATION_CONFIRMATION',
          'activationState', activation_state,
            'templateStatus', template_status,
            'templateVersion', template_version,
            'admissionMode', 'direct_dial'
          );
          END IF;
          END IF;
        END IF;
      END IF;
    ELSIF NOT recipient_ok THEN
      outcome := pg_catalog.jsonb_build_object(
        'status', 'denied',
        'reason', 'recipient_unverified',
        'live', false,
        'activationPermitted', false,
        'queued', false,
        'delivered', false,
        'recipientVerified', false,
        'templateKey', 'TELLOYA_ACTIVATION_CONFIRMATION',
          'activationState', activation_state,
        'templateStatus', template_status,
        'templateVersion', template_version,
        'templateSubject', template_subject,
        'templateBody', template_body,
        'customerName', customer_name,
        'businessName', business_name,
        'locationName', location_name,
        'requirements', requirements
      );
    ELSE
      outcome := pg_catalog.jsonb_build_object(
        'status', 'draft',
        'live', EXISTS (
          SELECT 1
          FROM public.service_provisions provision
          JOIN public.product_entitlements entitlement ON entitlement.id = provision.entitlement_id
          WHERE entitlement.commercial_subscription_id = sub.id
            AND provision.location_id = p_location
            AND provision.state = 'LIVE'
            AND admin_private.telloya_dev_operational_grant_open_v1(sub.id, p_location)
        ),
        'activationPermitted', admin_private.telloya_dev_direct_dial_grant_open_v1(sub.id, p_location),
        'queued', false,
        'delivered', false,
        'recipientVerified', true,
        'recipient', customer_email,
        'templateKey', 'TELLOYA_ACTIVATION_CONFIRMATION',
          'activationState', activation_state,
        'templateStatus', template_status,
        'templateVersion', template_version,
        'templateSubject', template_subject,
        'templateBody', template_body,
        'customerName', customer_name,
        'businessName', business_name,
        'locationName', location_name,
        'admissionMode', CASE
          WHEN admin_private.telloya_dev_direct_dial_grant_open_v1(sub.id, p_location) THEN 'direct_dial'
          ELSE NULL
        END,
        'requirements', requirements
      );
    END IF;
    INSERT INTO admin_private.telloya_activation_welcome_previews (
      request_id, subscription_id, location_id, template_key, template_status,
      recipient_verified, queued, delivered
    ) VALUES (
      p_request, sub.id, p_location, 'TELLOYA_ACTIVATION_CONFIRMATION', template_status,
      recipient_ok, false, false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;

  SELECT control.state INTO stored
  FROM admin_private.telloya_activation_controls control
  WHERE control.subscription_id = sub.id
    AND control.location_id = p_location;
  outcome := pg_catalog.jsonb_build_object(
    'status', coalesce(stored, 'closed'),
    'live', false,
    'activationPermitted', false,
    'queued', false,
    'delivered', false,
    'requirements', requirements
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.admin_telloya_activation_command_closed_v1(text, uuid, uuid, uuid, integer, text, text, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.admin_telloya_activation_command_closed_v1(text, uuid, uuid, uuid, integer, text, text, jsonb) IS
  'Closed activation command. Paid entitlement is applied only after session, request, version and location checks. welcome_queue accepts inactive v1, DEV testing v3, or production v2 copy. v3 does not require the closed live-answering sentence. This replace does not send mail.';

INSERT INTO admin_private.communication_templates (
  template_key, version, name, subject_template, body_text_template, status, reason
) VALUES (
  'TELLOYA_ACTIVATION_CONFIRMATION', 3, 'Activation confirmation',
  'Your Telloya DEV operational testing note',
  E'Authorised DEV operational testing is in place for this location. This is not a live business telephone service, and forwarding has not been verified.',
  'DRAFT',
  'Source-only draft for DEV operational-testing wording. Versions 1 and 2 stay immutable. This migration does not approve the template or send mail.'
)
ON CONFLICT (template_key, version) DO NOTHING;

COMMIT;
