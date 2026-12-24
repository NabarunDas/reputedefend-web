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
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription;
  IF sub.id IS NULL
    OR sub.state IS DISTINCT FROM 'ACTIVE'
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
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('status', 'unchanged', 'applied', 0);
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

CREATE FUNCTION admin_private.telloya_apply_paid_entitlement_from_evidence_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM admin_private.telloya_apply_paid_entitlement_v1(NEW.subscription_id, NULL, NULL);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.telloya_apply_paid_entitlement_from_evidence_v1()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER telloya_apply_paid_entitlement_after_evidence
  AFTER INSERT ON public.commercial_payment_evidence
  FOR EACH ROW
  EXECUTE FUNCTION admin_private.telloya_apply_paid_entitlement_from_evidence_v1();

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
  IF p_operation IN ('evaluate', 'release', 'suspend', 'recover', 'welcome', 'welcome_queue') THEN
    PERFORM admin_private.telloya_dev_operational_grant_enforce_expiry_v1(p_subscription, p_location);
    PERFORM admin_private.telloya_apply_paid_entitlement_v1(p_subscription, p_location, NULL);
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
  'Applies verified paid-period entitlement before activation commands. Unmet prerequisites are returned by name. Production remains closed because it has no grants. Eligibility is not LIVE.';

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
  PERFORM admin_private.telloya_dev_operational_grant_enforce_expiry_v1(p_subscription, p_location);
  PERFORM admin_private.telloya_apply_paid_entitlement_v1(p_subscription, p_location, actor);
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
    EXCEPTION WHEN OTHERS THEN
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
