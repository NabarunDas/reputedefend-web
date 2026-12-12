-- Connection preparation form.
-- Forward-only. Do not edit an applied migration.
-- This file is not applied on DEV. Do not apply it to DEV or Production.
-- It does not insert a release, does not write LIVE, does not mark forwarding
-- as verified, and does not send mail.
--
-- The preparation form stores the customer's telephone provider, a forwarding
-- step, and a restoration step separately. A draft can be incomplete. Neither
-- path releases the answering number. The stored instruction keeps the
-- operator's own words. This command does not add a restoration phrase, so a
-- short note is not treated as a completed revert plan. There is no
-- 8-character or 160-character minimum.

ALTER TABLE admin_private.commercial_forwarding_instructions
  DROP CONSTRAINT IF EXISTS commercial_forwarding_instructions_instruction_text_check;

ALTER TABLE admin_private.commercial_forwarding_instructions
  ADD CONSTRAINT commercial_forwarding_instructions_instruction_text_check
  CHECK (char_length(instruction_text) BETWEEN 1 AND 2000);

CREATE TABLE admin_private.commercial_connection_preparation_drafts (
  subscription_id uuid NOT NULL,
  location_id uuid NOT NULL,
  configuration_version integer NOT NULL CHECK (configuration_version >= 1),
  carrier_name text,
  business_e164 text,
  line_type text,
  activation_text text,
  restoration_text text,
  draft_version integer NOT NULL DEFAULT 1 CHECK (draft_version >= 1),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_by uuid NOT NULL,
  PRIMARY KEY (subscription_id, location_id, configuration_version),
  CONSTRAINT commercial_connection_preparation_drafts_carrier CHECK (
    carrier_name IS NULL
    OR (
      btrim(carrier_name) = carrier_name
      AND char_length(carrier_name) BETWEEN 2 AND 80
      AND lower(carrier_name) IS DISTINCT FROM 'twilio'
    )
  ),
  CONSTRAINT commercial_connection_preparation_drafts_telephone CHECK (
    business_e164 IS NULL OR business_e164 ~ '^\+[1-9][0-9]{7,14}$'
  ),
  CONSTRAINT commercial_connection_preparation_drafts_line CHECK (
    line_type IS NULL OR line_type IN ('landline', 'mobile', 'voip')
  ),
  CONSTRAINT commercial_connection_preparation_drafts_activation CHECK (
    activation_text IS NULL OR char_length(activation_text) BETWEEN 1 AND 1000
  ),
  CONSTRAINT commercial_connection_preparation_drafts_restoration CHECK (
    restoration_text IS NULL OR char_length(restoration_text) BETWEEN 1 AND 1000
  )
);

ALTER TABLE admin_private.commercial_connection_preparation_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_private.commercial_connection_preparation_drafts
  FROM PUBLIC, anon, authenticated, service_role;

-- VOLATILE because the read refreshes the staff session through admin_session_v1.
CREATE FUNCTION public.admin_commercial_read_connection_preparation_draft_v1(
  p_token text,
  p_subscription uuid,
  p_location uuid,
  p_configuration integer
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  s jsonb;
  draft admin_private.commercial_connection_preparation_drafts;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized', 'live', false, 'forwardingVerified', false);
  END IF;
  IF p_subscription IS NULL OR p_location IS NULL OR p_configuration IS NULL OR p_configuration < 1 THEN
    RETURN jsonb_build_object('status', 'invalid', 'live', false, 'forwardingVerified', false);
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.commercial_subscriptions sub
    JOIN public.product_entitlements entitlement
      ON entitlement.commercial_subscription_id = sub.id
     AND entitlement.business_id = sub.business_id
     AND entitlement.component_code = 'TELLOYA'
    JOIN public.locations location
      ON location.id = entitlement.location_id
     AND location.business_id = sub.business_id
    WHERE sub.id = p_subscription
      AND location.id = p_location
  ) THEN
    RETURN jsonb_build_object('status', 'denied', 'live', false, 'forwardingVerified', false);
  END IF;
  SELECT * INTO draft
  FROM admin_private.commercial_connection_preparation_drafts saved
  WHERE saved.subscription_id = p_subscription
    AND saved.location_id = p_location
    AND saved.configuration_version = p_configuration;
  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'status', 'ok',
      'found', false,
      'draftVersion', NULL,
      'live', false,
      'forwardingVerified', false,
      'draft', NULL
    );
  END IF;
  RETURN jsonb_build_object(
    'status', 'ok',
    'found', true,
    'draftVersion', draft.draft_version,
    'live', false,
    'forwardingVerified', false,
    'draft', jsonb_build_object(
      'carrierName', draft.carrier_name,
      'businessNumber', draft.business_e164,
      'lineType', draft.line_type,
      'activationText', draft.activation_text,
      'restorationText', draft.restoration_text
    )
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_commercial_read_connection_preparation_draft_v1(text, uuid, uuid, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_read_connection_preparation_draft_v1(text, uuid, uuid, integer)
  TO service_role;

CREATE FUNCTION public.admin_commercial_save_connection_preparation_v1(
  p_token text,
  p_request uuid,
  p_subscription uuid,
  p_version integer,
  p_payload jsonb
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
  chosen_location uuid;
  current_version integer;
  instruction admin_private.commercial_forwarding_instructions;
  allocation admin_private.commercial_location_allocations;
  provision public.service_provisions;
  next_version integer;
  mode text;
  location_text text;
  config_text text;
  expected_version integer;
  stored_version integer;
  carrier text;
  telephone text;
  line_type text;
  activation_text text;
  restoration_text text;
  instruction_text text;
  attestation text;
  outcome jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized', 'live', false, 'forwardingVerified', false);
  END IF;
  actor := (s ->> 'userId')::uuid;
  mode := CASE WHEN jsonb_typeof(p_payload -> 'mode') = 'string' THEN p_payload ->> 'mode' ELSE NULL END;
  location_text := CASE WHEN jsonb_typeof(p_payload -> 'locationId') = 'string' THEN p_payload ->> 'locationId' ELSE NULL END;
  config_text := CASE
    WHEN jsonb_typeof(p_payload -> 'configurationVersion') IN ('number', 'string') THEN p_payload ->> 'configurationVersion'
    ELSE NULL
  END;
  IF mode = 'draft' AND (
    p_payload -> 'draftVersion' IS NULL
    OR jsonb_typeof(p_payload -> 'draftVersion') = 'null'
  ) THEN
    expected_version := NULL;
  ELSIF mode = 'draft' AND jsonb_typeof(p_payload -> 'draftVersion') = 'number'
    AND (p_payload ->> 'draftVersion') ~ '^[1-9][0-9]{0,8}$'
    AND (p_payload ->> 'draftVersion')::numeric <= 2147483647
  THEN
    expected_version := (p_payload ->> 'draftVersion')::integer;
  ELSE
    expected_version := NULL;
  END IF;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 8000
    OR mode IS DISTINCT FROM 'draft' AND mode IS DISTINCT FROM 'record'
    OR location_text IS NULL
    OR location_text !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR config_text IS NULL
    OR config_text !~ '^[1-9][0-9]{0,8}$'
    OR (
      mode = 'draft'
      AND p_payload -> 'draftVersion' IS NOT NULL
      AND jsonb_typeof(p_payload -> 'draftVersion') IS DISTINCT FROM 'null'
      AND expected_version IS NULL
    )
  THEN
    RETURN jsonb_build_object('status', 'invalid', 'live', false, 'forwardingVerified', false);
  END IF;
  IF config_text::numeric > 2147483647 THEN
    RETURN jsonb_build_object('status', 'invalid', 'live', false, 'forwardingVerified', false);
  END IF;
  chosen_location := location_text::uuid;
  carrier := nullif(pg_catalog.btrim(p_payload ->> 'carrierName'), '');
  telephone := nullif(pg_catalog.btrim(p_payload ->> 'customerTelephone'), '');
  line_type := nullif(pg_catalog.btrim(p_payload ->> 'lineType'), '');
  activation_text := nullif(pg_catalog.btrim(p_payload ->> 'activationText'), '');
  restoration_text := nullif(pg_catalog.btrim(p_payload ->> 'restorationText'), '');
  IF carrier IS NOT NULL AND (
    char_length(carrier) < 2
    OR char_length(carrier) > 80
    OR lower(carrier) = 'twilio'
  ) THEN
    RETURN jsonb_build_object('status', 'invalid', 'field', 'carrierName', 'live', false, 'forwardingVerified', false);
  END IF;
  IF telephone IS NOT NULL AND telephone !~ '^\+[1-9][0-9]{7,14}$' THEN
    RETURN jsonb_build_object('status', 'invalid', 'field', 'customerTelephone', 'live', false, 'forwardingVerified', false);
  END IF;
  IF line_type IS NOT NULL AND line_type NOT IN ('landline', 'mobile', 'voip') THEN
    RETURN jsonb_build_object('status', 'invalid', 'field', 'lineType', 'live', false, 'forwardingVerified', false);
  END IF;
  IF activation_text IS NOT NULL AND char_length(activation_text) > 1000 THEN
    RETURN jsonb_build_object('status', 'invalid', 'field', 'activationText', 'live', false, 'forwardingVerified', false);
  END IF;
  IF restoration_text IS NOT NULL AND char_length(restoration_text) > 1000 THEN
    RETURN jsonb_build_object('status', 'invalid', 'field', 'restorationText', 'live', false, 'forwardingVerified', false);
  END IF;
  IF mode = 'record' AND (
    carrier IS NULL
    OR telephone IS NULL
    OR line_type IS NULL
    OR activation_text IS NULL
    OR restoration_text IS NULL
    OR activation_text ~* 'do not enable'
    OR restoration_text ~* 'do not enable'
    OR p_payload ->> 'provider' IS DISTINCT FROM 'twilio'
    OR p_payload ->> 'planStanding' IS DISTINCT FROM 'confirmed'
    OR jsonb_typeof(p_payload -> 'providerConfirmed') IS DISTINCT FROM 'boolean'
    OR p_payload -> 'providerConfirmed' IS DISTINCT FROM 'true'::jsonb
    OR jsonb_typeof(p_payload -> 'restorationConfirmed') IS DISTINCT FROM 'boolean'
    OR p_payload -> 'restorationConfirmed' IS DISTINCT FROM 'true'::jsonb
    OR jsonb_typeof(p_payload -> 'revertRecorded') IS DISTINCT FROM 'boolean'
    OR p_payload -> 'revertRecorded' IS DISTINCT FROM 'true'::jsonb
  ) THEN
    RETURN jsonb_build_object('status', 'invalid', 'live', false, 'forwardingVerified', false);
  END IF;
  fingerprint := pg_catalog.md5(jsonb_build_object(
    'operation', 'save_connection_preparation',
    'mode', mode,
    'subscription', p_subscription,
    'version', p_version,
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer,
    'carrier', carrier,
    'telephone', telephone,
    'lineType', line_type,
    'activation', activation_text,
    'restoration', restoration_text,
    'draftVersion', expected_version,
    'providerConfirmed', CASE WHEN mode = 'record' THEN p_payload -> 'providerConfirmed' ELSE NULL END,
    'restorationConfirmed', CASE WHEN mode = 'record' THEN p_payload -> 'restorationConfirmed' ELSE NULL END,
    'planStanding', CASE WHEN mode = 'record' THEN p_payload ->> 'planStanding' ELSE NULL END
  )::text);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict', 'live', false, 'forwardingVerified', false);
    END IF;
    RETURN receipt.response;
  END IF;
  IF (s ->> 'createdAt')::timestamptz < pg_catalog.now() - interval '30 minutes' THEN
    outcome := jsonb_build_object('status', 'reauth_required', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.id IS NULL OR sub.record_version IS DISTINCT FROM p_version THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.product_entitlements entitlement
    JOIN public.locations location
      ON location.id = entitlement.location_id
     AND location.business_id = sub.business_id
    WHERE entitlement.commercial_subscription_id = sub.id
      AND entitlement.business_id = sub.business_id
      AND entitlement.component_code = 'TELLOYA'
      AND location.id = chosen_location
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT config.version INTO current_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id AND config.location_id = chosen_location
  ORDER BY config.version DESC LIMIT 1;
  IF current_version IS NULL OR current_version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO allocation
  FROM admin_private.commercial_location_allocations alloc_row
  WHERE alloc_row.subscription_id = sub.id
    AND alloc_row.location_id = chosen_location
    AND alloc_row.configuration_version = current_version
  ORDER BY alloc_row.version DESC LIMIT 1;
  IF telephone IS NOT NULL AND allocation.id IS NOT NULL AND telephone IS NOT DISTINCT FROM allocation.e164 THEN
    outcome := jsonb_build_object('status', 'invalid', 'field', 'customerTelephone', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF mode = 'draft' THEN
    SELECT saved.draft_version INTO stored_version
    FROM admin_private.commercial_connection_preparation_drafts saved
    WHERE saved.subscription_id = sub.id
      AND saved.location_id = chosen_location
      AND saved.configuration_version = current_version
    FOR UPDATE;
    IF stored_version IS DISTINCT FROM expected_version THEN
      outcome := jsonb_build_object('status', 'conflict', 'reason', 'draft', 'live', false, 'forwardingVerified', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    INSERT INTO admin_private.commercial_connection_preparation_drafts(
      subscription_id, location_id, configuration_version, carrier_name, business_e164,
      line_type, activation_text, restoration_text, draft_version, updated_by
    ) VALUES (
      sub.id, chosen_location, current_version, carrier, telephone, line_type, activation_text, restoration_text,
      coalesce(stored_version, 0) + 1, actor
    )
    ON CONFLICT (subscription_id, location_id, configuration_version) DO UPDATE SET
      carrier_name = EXCLUDED.carrier_name,
      business_e164 = EXCLUDED.business_e164,
      line_type = EXCLUDED.line_type,
      activation_text = EXCLUDED.activation_text,
      restoration_text = EXCLUDED.restoration_text,
      draft_version = EXCLUDED.draft_version,
      updated_at = pg_catalog.now(),
      updated_by = EXCLUDED.updated_by;
    outcome := jsonb_build_object(
      'status', 'ok',
      'mode', 'draft',
      'found', true,
      'draftVersion', coalesce(stored_version, 0) + 1,
      'live', false,
      'forwardingVerified', false,
      'draft', jsonb_build_object(
        'carrierName', carrier,
        'businessNumber', telephone,
        'lineType', line_type,
        'activationText', activation_text,
        'restorationText', restoration_text
      )
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO provision
  FROM public.service_provisions provision_row
  WHERE provision_row.location_id = chosen_location AND provision_row.business_id = sub.business_id
  FOR UPDATE;
  SELECT * INTO instruction
  FROM admin_private.commercial_forwarding_instructions instr_row
  WHERE instr_row.subscription_id = sub.id
    AND instr_row.location_id = chosen_location
    AND instr_row.status = 'SHARED'
    AND instr_row.configuration_version = current_version
    AND instr_row.allocation_id = allocation.id
    AND instr_row.allocation_version = allocation.version
    AND instr_row.entitlement_id = allocation.entitlement_id
  ORDER BY instr_row.version DESC LIMIT 1;
  IF provision.entitlement_id IS NULL
    OR provision.state IS DISTINCT FROM 'READY_FOR_PROVIDER_VERIFICATION'
    OR provision.live_at IS NOT NULL
    OR allocation.id IS NULL
    OR instruction.id IS NULL
    OR instruction.configuration_version IS DISTINCT FROM current_version
    OR instruction.allocation_id IS DISTINCT FROM allocation.id
    OR instruction.allocation_version IS DISTINCT FROM allocation.version
    OR allocation.e164 IS DISTINCT FROM instruction.e164
    OR NOT EXISTS (
      SELECT 1
      FROM public.product_entitlements entitlement
      WHERE entitlement.id = allocation.entitlement_id
        AND entitlement.commercial_subscription_id = sub.id
        AND entitlement.business_id = sub.business_id
        AND entitlement.location_id = chosen_location
        AND entitlement.component_code = 'TELLOYA'
        AND entitlement.state IN ('PENDING', 'ELIGIBLE')
    )
    OR NOT EXISTS (
      SELECT 1
      FROM admin_private.commercial_receptionist_acceptances decision
      WHERE decision.subscription_id = sub.id
        AND decision.location_id = chosen_location
        AND decision.configuration_version = current_version
        AND decision.decision = 'accepted'
    )
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  instruction_text := activation_text || E'\n\n' || restoration_text
    || E'\n\nForward unanswered calls to ' || allocation.e164 || '.';
  IF char_length(instruction_text) > 2000
  THEN
    outcome := jsonb_build_object(
      'status', CASE WHEN char_length(instruction_text) > 2000 THEN 'invalid' ELSE 'denied' END,
      'reason', CASE WHEN char_length(instruction_text) > 2000 THEN 'length' ELSE 'setup' END,
      'field', CASE WHEN char_length(instruction_text) > 2000 THEN 'activationText' ELSE NULL END,
      'live', false,
      'forwardingVerified', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  attestation := 'The operator confirmed ' || carrier
    || ' for this account and attested that the restoration returns the previous setting. This does not verify forwarding or release the number.';
  IF char_length(attestation) > 500 THEN
    outcome := jsonb_build_object('status', 'invalid', 'field', 'carrierName', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT coalesce(max(instr_row.version), 0) + 1 INTO next_version
  FROM admin_private.commercial_forwarding_instructions instr_row
  WHERE instr_row.subscription_id = sub.id AND instr_row.location_id = chosen_location;
  INSERT INTO admin_private.commercial_forwarding_instructions(
    subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
    allocation_id, allocation_version, configuration_version, preference_version, version,
    e164, forwarding_mode, carrier_known, carrier_name, customer_telephone,
    instruction_text, instruction_revision, status, shared_at,
    verification_basis, attestation, recorded_by, request_id
  ) VALUES (
    instruction.subscription_id, instruction.customer_id, instruction.business_id, instruction.onboarding_request_id,
    instruction.location_id, allocation.entitlement_id, allocation.id, allocation.version,
    current_version, allocation.preference_version, next_version,
    allocation.e164, instruction.forwarding_mode, true, carrier, telephone,
    instruction_text, instruction.instruction_revision, 'SHARED', pg_catalog.now(),
    'OPERATOR_ATTESTED', attestation, actor, p_request
  );
  INSERT INTO admin_private.commercial_connection_preparations(
    subscription_id, location_id, instruction_version, provider, line_type, business_e164, revert_recorded
  ) VALUES (
    sub.id, chosen_location, next_version, 'twilio', line_type, telephone, true
  );
  DELETE FROM admin_private.commercial_connection_preparation_drafts
  WHERE subscription_id = sub.id
    AND location_id = chosen_location
    AND configuration_version = current_version;
  outcome := jsonb_build_object(
    'status', 'ok',
    'mode', 'record',
    'instructionVersion', next_version,
    'live', false,
    'forwardingVerified', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_commercial_save_connection_preparation_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_save_connection_preparation_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.admin_commercial_save_connection_preparation_v1(text, uuid, uuid, integer, jsonb) IS
  'Saves a connection-preparation draft or records separate forwarding and restoration steps. A draft does not change the shared instruction. A record writes the corrected telephone provider and does not release the number, mark forwarding verified, or turn answering on.';
