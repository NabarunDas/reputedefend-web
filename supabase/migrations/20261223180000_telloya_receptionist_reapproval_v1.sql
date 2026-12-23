-- Telloya customer receptionist reapproval after a legitimate setup
-- invalidation. Source-only.
-- Do not apply 20261223180000 to hosted DEV.
-- Do not apply 20261223180000 to Production.
-- appliedToDev stays false until a human applies this file.
--
-- Historical receptionist acceptances stay append-only. A later test-number
-- release or a newly published snapshot starts a new approval cycle for the
-- same configuration version. Customer confirmation and
-- READY_FOR_PROVIDER_VERIFICATION require an explicit current snapshot
-- attestation and approval-cycle identifier, plus the latest applicable QA
-- evidence for that configuration. Omitted, stale, or mismatched identifiers
-- are rejected. Historical decisions cannot satisfy current gates. This file
-- does not delete historical acceptances, increment configuration versions,
-- send mail, call a provider, mark forwarding verified, or turn answering on.

BEGIN;

ALTER TABLE admin_private.commercial_receptionist_acceptances
  DROP CONSTRAINT commercial_receptionist_acceptances_version_key;

ALTER TABLE admin_private.commercial_receptionist_acceptances
  ADD COLUMN snapshot_attestation_id uuid
    REFERENCES admin_private.commercial_receptionist_snapshot_attestations (id);

ALTER TABLE admin_private.commercial_receptionist_snapshot_attestations
  DROP CONSTRAINT commercial_receptionist_snapshot_attestations_version_key;

-- One shared cycle clock. PGlite rehearsals run inside one transaction, so
-- now() is the same on every insert. Cycle numbers keep release, snapshot,
-- acceptance, and confirmation order without deleting historical rows.
CREATE SEQUENCE admin_private.commercial_approval_cycle_seq;
REVOKE ALL ON SEQUENCE admin_private.commercial_approval_cycle_seq
  FROM PUBLIC, anon, authenticated, service_role;

ALTER TABLE admin_private.commercial_receptionist_acceptances
  ADD COLUMN cycle_seq bigint;
ALTER TABLE admin_private.commercial_receptionist_snapshot_attestations
  ADD COLUMN cycle_seq bigint;
ALTER TABLE admin_private.commercial_test_number_releases
  ADD COLUMN cycle_seq bigint;
ALTER TABLE admin_private.commercial_connection_verifications
  ADD COLUMN cycle_seq bigint;

ALTER TABLE admin_private.commercial_receptionist_acceptances
  DISABLE TRIGGER commercial_receptionist_acceptances_append_only;
ALTER TABLE admin_private.commercial_receptionist_snapshot_attestations
  DISABLE TRIGGER commercial_receptionist_snapshot_attestations_protect;
ALTER TABLE admin_private.commercial_test_number_releases
  DISABLE TRIGGER commercial_test_number_releases_append_only;

DO $cycle$
DECLARE
  rec record;
  next_cycle bigint;
BEGIN
  FOR rec IN
    SELECT kind, id
    FROM (
      SELECT 'acceptance'::text AS kind, id, decided_at AS ts
      FROM admin_private.commercial_receptionist_acceptances
      UNION ALL
      SELECT 'snapshot', id, created_at
      FROM admin_private.commercial_receptionist_snapshot_attestations
      UNION ALL
      SELECT 'release', id, created_at
      FROM admin_private.commercial_test_number_releases
      UNION ALL
      SELECT 'verification', id, coalesce(updated_at, created_at)
      FROM admin_private.commercial_connection_verifications
    ) timeline
    ORDER BY ts, kind, id
  LOOP
    next_cycle := nextval('admin_private.commercial_approval_cycle_seq');
    IF rec.kind = 'acceptance' THEN
      UPDATE admin_private.commercial_receptionist_acceptances
      SET cycle_seq = next_cycle
      WHERE id = rec.id;
    ELSIF rec.kind = 'snapshot' THEN
      UPDATE admin_private.commercial_receptionist_snapshot_attestations
      SET cycle_seq = next_cycle
      WHERE id = rec.id;
    ELSIF rec.kind = 'release' THEN
      UPDATE admin_private.commercial_test_number_releases
      SET cycle_seq = next_cycle
      WHERE id = rec.id;
    ELSE
      UPDATE admin_private.commercial_connection_verifications
      SET cycle_seq = next_cycle
      WHERE id = rec.id;
    END IF;
  END LOOP;
END
$cycle$;

ALTER TABLE admin_private.commercial_receptionist_acceptances
  ENABLE TRIGGER commercial_receptionist_acceptances_append_only;
ALTER TABLE admin_private.commercial_receptionist_snapshot_attestations
  ENABLE TRIGGER commercial_receptionist_snapshot_attestations_protect;
ALTER TABLE admin_private.commercial_test_number_releases
  ENABLE TRIGGER commercial_test_number_releases_append_only;

ALTER TABLE admin_private.commercial_receptionist_acceptances
  ALTER COLUMN cycle_seq SET DEFAULT nextval('admin_private.commercial_approval_cycle_seq'),
  ALTER COLUMN cycle_seq SET NOT NULL;
ALTER TABLE admin_private.commercial_receptionist_snapshot_attestations
  ALTER COLUMN cycle_seq SET DEFAULT nextval('admin_private.commercial_approval_cycle_seq'),
  ALTER COLUMN cycle_seq SET NOT NULL;
ALTER TABLE admin_private.commercial_test_number_releases
  ALTER COLUMN cycle_seq SET DEFAULT nextval('admin_private.commercial_approval_cycle_seq'),
  ALTER COLUMN cycle_seq SET NOT NULL;
ALTER TABLE admin_private.commercial_connection_verifications
  ALTER COLUMN cycle_seq SET DEFAULT nextval('admin_private.commercial_approval_cycle_seq'),
  ALTER COLUMN cycle_seq SET NOT NULL;

CREATE INDEX commercial_receptionist_acceptances_cycle_idx
  ON admin_private.commercial_receptionist_acceptances
  (subscription_id, location_id, configuration_version, cycle_seq DESC);
CREATE INDEX commercial_receptionist_snapshot_attestations_cycle_idx
  ON admin_private.commercial_receptionist_snapshot_attestations
  (subscription_id, location_id, configuration_version, cycle_seq DESC);
CREATE INDEX commercial_test_number_releases_cycle_idx
  ON admin_private.commercial_test_number_releases
  (subscription_id, location_id, cycle_seq DESC);

CREATE FUNCTION admin_private.commercial_connection_verification_cycle_v1()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (
    NEW.status IS DISTINCT FROM OLD.status
    OR NEW.forwarding_confirmed_at IS DISTINCT FROM OLD.forwarding_confirmed_at
    OR NEW.record_version IS DISTINCT FROM OLD.record_version
  ) THEN
    NEW.cycle_seq := nextval('admin_private.commercial_approval_cycle_seq');
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_connection_verification_cycle_v1()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER commercial_connection_verifications_cycle
  BEFORE UPDATE ON admin_private.commercial_connection_verifications
  FOR EACH ROW EXECUTE FUNCTION admin_private.commercial_connection_verification_cycle_v1();

CREATE FUNCTION admin_private.current_receptionist_snapshot_attestation_id_v1(
  p_subscription uuid,
  p_location uuid,
  p_configuration_version integer
) RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT attested.id
  FROM admin_private.commercial_receptionist_snapshot_attestations attested
  WHERE attested.subscription_id = p_subscription
    AND attested.location_id = p_location
    AND attested.configuration_version = p_configuration_version
  ORDER BY attested.cycle_seq DESC
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION admin_private.current_receptionist_snapshot_attestation_id_v1(uuid, uuid, integer)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION admin_private.current_receptionist_acceptance_v1(
  p_subscription uuid,
  p_location uuid,
  p_configuration_version integer
) RETURNS SETOF admin_private.commercial_receptionist_acceptances
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT recorded.*
  FROM admin_private.commercial_receptionist_acceptances recorded
  WHERE recorded.subscription_id = p_subscription
    AND recorded.location_id = p_location
    AND recorded.configuration_version = p_configuration_version
    AND recorded.cycle_seq > coalesce(
      (
        SELECT max(release.cycle_seq)
        FROM admin_private.commercial_test_number_releases release
        WHERE release.subscription_id = p_subscription
          AND release.location_id = p_location
      ),
      0
    )
    AND (
      recorded.snapshot_attestation_id IS NOT DISTINCT FROM
        admin_private.current_receptionist_snapshot_attestation_id_v1(
          p_subscription, p_location, p_configuration_version
        )
      OR (
        recorded.snapshot_attestation_id IS NULL
        AND NOT EXISTS (
          SELECT 1
          FROM admin_private.commercial_receptionist_snapshot_attestations later
          WHERE later.subscription_id = p_subscription
            AND later.location_id = p_location
            AND later.configuration_version = p_configuration_version
            AND later.cycle_seq > recorded.cycle_seq
        )
      )
    )
  ORDER BY recorded.cycle_seq DESC
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION admin_private.current_receptionist_acceptance_v1(uuid, uuid, integer)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.current_receptionist_acceptance_v1(uuid, uuid, integer) IS
  'Current receptionist decision for one location and configuration version. Historical acceptances remain. A later test-number release or a later published snapshot starts a new cycle. This is not live activation.';


CREATE FUNCTION admin_private.current_receptionist_approval_cycle_seq_v1(
  p_subscription uuid,
  p_location uuid,
  p_configuration_version integer
) RETURNS bigint
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT GREATEST(
    coalesce((
      SELECT attested.cycle_seq
      FROM admin_private.commercial_receptionist_snapshot_attestations attested
      WHERE attested.subscription_id = p_subscription
        AND attested.location_id = p_location
        AND attested.configuration_version = p_configuration_version
      ORDER BY attested.cycle_seq DESC
      LIMIT 1
    ), 0),
    coalesce((
      SELECT max(release.cycle_seq)
      FROM admin_private.commercial_test_number_releases release
      WHERE release.subscription_id = p_subscription
        AND release.location_id = p_location
    ), 0)
  )
$$;

REVOKE ALL ON FUNCTION admin_private.current_receptionist_approval_cycle_seq_v1(uuid, uuid, integer)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.current_receptionist_approval_cycle_seq_v1(uuid, uuid, integer) IS
  'Current receptionist approval-cycle identifier for one location. A later test-number release or a later published snapshot raises this value. This is not live activation.';

CREATE FUNCTION admin_private.current_receptionist_qa_passed_v1(
  p_subscription uuid,
  p_location uuid,
  p_configuration_version integer
) RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce((
    SELECT recorded.outcome = 'VERIFIED_PASSED'
      AND recorded.configuration_version = p_configuration_version
    FROM admin_private.commercial_agent_test_evidence recorded
    WHERE recorded.subscription_id = p_subscription
      AND recorded.location_id = p_location
    ORDER BY recorded.version DESC
    LIMIT 1
  ), false)
$$;

REVOKE ALL ON FUNCTION admin_private.current_receptionist_qa_passed_v1(uuid, uuid, integer)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.current_receptionist_qa_passed_v1(uuid, uuid, integer) IS
  'True when the latest QA evidence for the location is a pass for the current configuration version. An earlier pass does not satisfy a later failed or superseded test. This is not live activation.';


CREATE OR REPLACE FUNCTION admin_private.commercial_receptionist_review_projection_v1(p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  result jsonb;
BEGIN
  WITH rows AS (
    SELECT
      location.id AS location_id,
      coalesce(nullif(pg_catalog.btrim(location.location_name), ''), 'Selected location') AS location_name,
      config.version AS configuration_version,
      config.agent_ref,
      nullif(pg_catalog.btrim(naming.answers #>> '{receptionist,receptionistName}'), '') AS receptionist_name,
      CASE
        WHEN admin_private.current_receptionist_qa_passed_v1(sub.id, location.id, config.version) THEN 'passed'
        ELSE 'needed'
      END AS internal_qa,
      coalesce(demo.status, 'not_arranged') AS demonstration_status,
      demo.arranged_for,
      demo.completed_at,
      demo.staff_note,
      coalesce(demo.record_version, 0) AS demonstration_version,
      CASE
        WHEN decision.decision = 'accepted' THEN 'accepted'
        WHEN decision.decision = 'changes_requested' THEN 'changes_requested'
        ELSE 'awaiting'
      END AS acceptance_status,
      decision.comment AS acceptance_comment,
      provision.record_version AS provision_version,
      provision.state AS provision_state,
      provision.customer_confirmed_at,
      published.snapshot AS snapshot,
      published.preference_personality,
      published.preference_faqs,
      published.notification_hint
    FROM public.commercial_subscriptions sub
    JOIN public.product_entitlements entitlement
      ON entitlement.commercial_subscription_id = sub.id
     AND entitlement.business_id = sub.business_id
     AND entitlement.component_code = 'TELLOYA'
     AND entitlement.state IN ('PENDING', 'ELIGIBLE')
    JOIN public.locations location
      ON location.id = entitlement.location_id
     AND location.business_id = sub.business_id
    JOIN public.service_provisions provision
      ON provision.entitlement_id = entitlement.id
     AND provision.location_id = location.id
     AND provision.business_id = sub.business_id
    LEFT JOIN LATERAL (
      SELECT recorded.version, recorded.agent_ref
      FROM admin_private.commercial_location_configurations recorded
      WHERE recorded.subscription_id = sub.id
        AND recorded.location_id = location.id
      ORDER BY recorded.version DESC
      LIMIT 1
    ) config ON true
    LEFT JOIN LATERAL (
      SELECT review.answers
      FROM admin_private.commercial_setup_preference_reviews review
      WHERE review.subscription_id = sub.id
        AND review.status = 'confirmed'
      ORDER BY review.review_version DESC
      LIMIT 1
    ) naming ON true
    LEFT JOIN admin_private.commercial_receptionist_demonstrations demo
      ON demo.subscription_id = sub.id
     AND demo.location_id = location.id
     AND demo.configuration_version = config.version
    LEFT JOIN LATERAL admin_private.current_receptionist_acceptance_v1(
      sub.id, location.id, config.version
    ) decision ON true
    LEFT JOIN LATERAL (
      SELECT CASE
        WHEN config.version IS NULL THEN NULL
        ELSE admin_private.customer_receptionist_snapshot_v1(sub.id, location.id, config.version, sub.customer_id)
      END AS snapshot,
      nullif(pg_catalog.btrim(naming.answers #>> '{receptionist,personality}'), '') AS preference_personality,
      CASE
        WHEN position('@' IN coalesce(naming.answers #>> '{notifications,primaryRecipientEmail}', '')) > 0
          AND split_part(naming.answers #>> '{notifications,primaryRecipientEmail}', '@', 2) !~ '[[:space:]@]'
          AND char_length(split_part(naming.answers #>> '{notifications,primaryRecipientEmail}', '@', 2)) BETWEEN 3 AND 80
        THEN 'Email ending ' || split_part(naming.answers #>> '{notifications,primaryRecipientEmail}', '@', 2)
        ELSE NULL
      END AS notification_hint,
      coalesce((
        SELECT jsonb_agg(jsonb_build_object('question', item ->> 'question', 'answer', item ->> 'answer'))
        FROM jsonb_array_elements(coalesce(naming.answers #> '{business,faqs}', '[]'::jsonb)) item
        WHERE jsonb_typeof(item) = 'object'
          AND char_length(coalesce(item ->> 'question', '')) BETWEEN 8 AND 200
          AND char_length(coalesce(item ->> 'answer', '')) BETWEEN 8 AND 400
      ), '[]'::jsonb) AS preference_faqs
    ) published ON true
    WHERE sub.id = p_subscription
  )
  SELECT jsonb_build_object(
    'acceptedCount', count(*) FILTER (WHERE acceptance_status = 'accepted' AND internal_qa = 'passed'),
    'changesCount', count(*) FILTER (WHERE acceptance_status = 'changes_requested'),
    'awaitingCount', count(*) FILTER (WHERE acceptance_status = 'awaiting' AND internal_qa = 'passed'),
    'locationCount', count(*),
    'readyForTelephoneVerification',
      count(*) > 0
      AND count(*) FILTER (
        WHERE acceptance_status = 'accepted'
          AND internal_qa = 'passed'
          AND customer_confirmed_at IS NOT NULL
          AND provision_state = 'READY_FOR_PROVIDER_VERIFICATION'
      ) = count(*),
    'locations', coalesce(jsonb_agg(jsonb_build_object(
      'locationId', location_id,
      'locationName', location_name,
      'configurationVersion', coalesce(configuration_version, 0),
      'agentRef', agent_ref,
      'receptionistName', receptionist_name,
      'internalQa', internal_qa,
      'demonstrationStatus', demonstration_status,
      'arrangedFor', arranged_for,
      'completedAt', completed_at,
      'staffNote', staff_note,
      'demonstrationVersion', demonstration_version,
      'acceptanceStatus', acceptance_status,
      'acceptanceComment', acceptance_comment,
      'provisionVersion', provision_version,
      'provisionState', provision_state,
      'publishedSnapshot', CASE WHEN snapshot IS NULL THEN NULL ELSE snapshot || jsonb_build_object(
        'preferencePersonality', CASE
          WHEN char_length(coalesce(preference_personality, '')) BETWEEN 2 AND 80 THEN preference_personality
          ELSE NULL
        END,
        'preferenceFaqs', preference_faqs,
        'notificationHint', notification_hint
      ) END
    ) ORDER BY location_name), '[]'::jsonb)
  )
  INTO result
  FROM rows;
  RETURN coalesce(result, jsonb_build_object(
    'acceptedCount', 0,
    'changesCount', 0,
    'awaitingCount', 0,
    'locationCount', 0,
    'readyForTelephoneVerification', false,
    'locations', '[]'::jsonb
  ));
END;
$$;

CREATE OR REPLACE FUNCTION admin_private.customer_receptionist_snapshot_v1(
  p_subscription uuid,
  p_location uuid,
  p_version integer,
  p_customer uuid
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  cfg admin_private.commercial_location_configurations;
  attested admin_private.commercial_receptionist_snapshot_attestations;
  hours text;
  voice text;
  recorded_voice text;
  caller jsonb := '[]'::jsonb;
  missing jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO cfg
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = p_subscription
    AND config.location_id = p_location
    AND config.version = p_version
    AND config.customer_id = p_customer;
  IF cfg.id IS NULL THEN
    RETURN jsonb_build_object('complete', false, 'missing', jsonb_build_array('configuration'));
  END IF;
  hours := admin_private.commercial_hours_summary_v1(cfg.opening_hours);
  voice := CASE cfg.voice_presentation
    WHEN 'female' THEN 'Female'
    WHEN 'male' THEN 'Male'
    ELSE 'No preference'
  END;
  recorded_voice := CASE
    WHEN cfg.chosen_voice ~ '^[[:alpha:]][[:alpha:] ]{0,40}$' THEN cfg.chosen_voice
    ELSE NULL
  END;
  IF jsonb_typeof(cfg.enquiry_details) = 'array' THEN
    SELECT coalesce(jsonb_agg(item), '[]'::jsonb) INTO caller
    FROM jsonb_array_elements_text(cfg.enquiry_details) AS element(item)
    WHERE btrim(item) <> '';
  END IF;
  SELECT * INTO attested
  FROM admin_private.commercial_receptionist_snapshot_attestations recorded
  WHERE recorded.subscription_id = p_subscription
    AND recorded.location_id = p_location
    AND recorded.configuration_version = p_version
    AND recorded.customer_id = p_customer
  ORDER BY recorded.cycle_seq DESC
  LIMIT 1;
  IF btrim(cfg.greeting) = '' THEN missing := missing || jsonb_build_array('greeting'); END IF;
  IF hours IS NULL OR btrim(hours) = '' THEN missing := missing || jsonb_build_array('hours'); END IF;
  IF caller = '[]'::jsonb THEN missing := missing || jsonb_build_array('callerFields'); END IF;
  IF btrim(cfg.direct_contact_rules) = '' THEN missing := missing || jsonb_build_array('handling'); END IF;
  IF btrim(cfg.callback_instructions) = '' THEN missing := missing || jsonb_build_array('messages'); END IF;
  IF btrim(cfg.urgent_rules) = '' THEN missing := missing || jsonb_build_array('urgent'); END IF;
  IF btrim(cfg.exceptional_hours) = '' THEN missing := missing || jsonb_build_array('hoursNote'); END IF;
  IF btrim(cfg.out_of_hours) = '' THEN missing := missing || jsonb_build_array('outOfHours'); END IF;
  IF attested.id IS NULL THEN
    missing := missing || jsonb_build_array('personality', 'services', 'faqs', 'notifications');
  END IF;
  RETURN jsonb_build_object(
    'greeting', cfg.greeting,
    'voice', voice,
    'recordedVoice', recorded_voice,
    'personality', attested.personality,
    'language', CASE cfg.spoken_language
      WHEN 'en' THEN 'English'
      WHEN 'en-GB' THEN 'English'
      WHEN 'en-US' THEN 'English'
      ELSE cfg.spoken_language
    END,
    'accent', cfg.accent,
    'hours', hours,
    'hoursNote', cfg.exceptional_hours,
    'outOfHours', cfg.out_of_hours,
    'callerFields', caller,
    'services', coalesce(attested.services, '[]'::jsonb),
    'faqs', coalesce(attested.faqs, '[]'::jsonb),
    'handling', cfg.direct_contact_rules,
    'callback', cfg.callback_instructions,
    'urgent', cfg.urgent_rules,
    'notifications', attested.notifications,
    'missing', missing,
    'complete', jsonb_array_length(missing) = 0
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_commercial_receptionist_snapshot_v1(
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
AS $$
DECLARE
  s jsonb;
  actor uuid;
  fingerprint text;
  receipt admin_private.commercial_command_receipts;
  sub public.commercial_subscriptions;
  chosen_location uuid;
  current_version integer;
  personality text;
  notifications text;
  services jsonb;
  faqs jsonb;
  item jsonb;
  question text;
  answer text;
  service_name text;
  seen text[] := ARRAY[]::text[];
  outcome jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 12000
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
    OR jsonb_typeof(p_payload -> 'services') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_payload -> 'faqs') IS DISTINCT FROM 'array'
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  personality := p_payload ->> 'personality';
  notifications := p_payload ->> 'notifications';
  services := p_payload -> 'services';
  faqs := p_payload -> 'faqs';
  IF personality IS NULL OR btrim(personality) IS DISTINCT FROM personality
    OR char_length(personality) NOT BETWEEN 2 AND 80
    OR notifications IS NULL OR btrim(notifications) IS DISTINCT FROM notifications
    OR position('@' IN notifications) > 0
    OR char_length(notifications) NOT BETWEEN 8 AND 200
    OR jsonb_array_length(services) > 12
    OR jsonb_array_length(faqs) > 12
    OR p_payload ->> 'attestation' IS NULL
    OR char_length(btrim(p_payload ->> 'attestation')) NOT BETWEEN 20 AND 500
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(services) AS element(value) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'string' THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    service_name := item #>> '{}';
    IF service_name IS NULL OR btrim(service_name) IS DISTINCT FROM service_name
      OR char_length(service_name) NOT BETWEEN 2 AND 80 OR service_name = ANY (seen)
    THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    seen := seen || service_name;
  END LOOP;
  seen := ARRAY[]::text[];
  FOR item IN SELECT value FROM jsonb_array_elements(faqs) AS element(value) LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object'
      OR item ->> 'question' IS NULL OR item ->> 'answer' IS NULL
    THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    question := item ->> 'question';
    answer := item ->> 'answer';
    IF btrim(question) IS DISTINCT FROM question OR btrim(answer) IS DISTINCT FROM answer
      OR char_length(question) NOT BETWEEN 8 AND 200
      OR char_length(answer) NOT BETWEEN 8 AND 400
      OR question = ANY (seen)
    THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    seen := seen || question;
  END LOOP;
  fingerprint := md5(jsonb_build_object(
    'operation', 'attest_snapshot',
    'subscription', p_subscription,
    'version', p_version,
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer,
    'personality', personality,
    'services', services,
    'faqs', faqs,
    'notifications', notifications
  )::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN receipt.response;
  END IF;
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.id IS NULL OR sub.record_version IS DISTINCT FROM p_version THEN
    outcome := jsonb_build_object('status', 'conflict', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT config.version INTO current_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id
    AND config.location_id = chosen_location
    AND config.business_id = sub.business_id
  ORDER BY config.version DESC
  LIMIT 1;
  IF current_version IS NULL OR current_version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'version', 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  INSERT INTO admin_private.commercial_receptionist_snapshot_attestations (
    subscription_id, customer_id, business_id, location_id, configuration_version,
    personality, services, faqs, notifications, recorded_by, attestation, request_id
  ) VALUES (
    sub.id, sub.customer_id, sub.business_id, chosen_location, current_version,
    personality, services, faqs, notifications, actor, btrim(p_payload ->> 'attestation'), p_request
  );
  UPDATE public.service_provisions provision_row
  SET customer_confirmed_at = NULL,
      state = CASE
        WHEN provision_row.state = 'READY_FOR_PROVIDER_VERIFICATION' THEN 'AWAITING_CONFIRMATION'
        ELSE provision_row.state
      END,
      record_version = provision_row.record_version + 1,
      updated_at = pg_catalog.now()
  WHERE provision_row.location_id = chosen_location
    AND provision_row.business_id = sub.business_id
    AND provision_row.live_at IS NULL
    AND provision_row.state IS DISTINCT FROM 'LIVE'
    AND (
      provision_row.customer_confirmed_at IS NOT NULL
      OR provision_row.state = 'READY_FOR_PROVIDER_VERIFICATION'
    );
  outcome := jsonb_build_object('status', 'ok', 'configurationVersion', current_version, 'live', false);
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
EXCEPTION
  WHEN unique_violation THEN
    outcome := jsonb_build_object('status', 'ok', 'alreadyRecorded', true, 'live', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
END;
$$;

COMMENT ON FUNCTION public.admin_commercial_receptionist_snapshot_v1(text, uuid, uuid, integer, jsonb) IS
  'Records operator-attested receptionist details for the current published configuration. A later attestation for the same version starts a new customer approval cycle. Historical attestations stay. It does not invent values, edit the provider, or activate the service.';

CREATE OR REPLACE FUNCTION public.customer_portal_receptionist_decision_v1(
  p_token_hash text,
  p_request uuid,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  fingerprint text;
  prior admin_private.customer_commercial_command_receipts;
  context jsonb;
  sub public.commercial_subscriptions;
  chosen_location uuid;
  current_version integer;
  decision text;
  comment text;
  demo admin_private.commercial_receptionist_demonstrations;
  existing admin_private.commercial_receptionist_acceptances;
  provision public.service_provisions;
  ready_count integer;
  location_count integer;
  outcome jsonb;
  current_attestation uuid;
  submitted_attestation uuid;
  current_cycle bigint;
  submitted_cycle bigint;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  IF p_request IS NULL OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 8000
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  decision := p_payload ->> 'decision';
  comment := nullif(pg_catalog.btrim(p_payload ->> 'comment'), '');
  IF decision NOT IN ('accepted', 'changes_requested')
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
    OR coalesce(pg_catalog.btrim(p_payload ->> 'snapshotAttestationId'), '') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR coalesce(pg_catalog.btrim(p_payload ->> 'approvalCycleSeq'), '') !~ '^[1-9][0-9]*$'
    OR (decision = 'changes_requested' AND (comment IS NULL OR char_length(comment) < 12 OR char_length(comment) > 2000))
    OR (decision = 'accepted' AND comment IS NOT NULL AND char_length(comment) > 2000)
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  submitted_attestation := (p_payload ->> 'snapshotAttestationId')::uuid;
  submitted_cycle := (p_payload ->> 'approvalCycleSeq')::bigint;
  fingerprint := md5(jsonb_build_object(
    'decision', decision,
    'reference', p_payload ->> 'reference',
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer,
    'snapshotAttestationId', submitted_attestation,
    'approvalCycleSeq', submitted_cycle,
    'comment', comment
  )::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text, 0));
  SELECT * INTO prior FROM admin_private.customer_commercial_command_receipts WHERE request_id = p_request;
  IF prior.request_id IS NOT NULL THEN
    IF prior.customer_id IS DISTINCT FROM customer OR prior.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN prior.response;
  END IF;
  context := admin_private.commercial_setup_questionnaire_context_v1(customer, p_payload ->> 'reference');
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    outcome := jsonb_build_object('status', coalesce(context ->> 'status', 'unavailable'));
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF (context ->> 'customerId')::uuid IS DISTINCT FROM customer THEN
    outcome := jsonb_build_object('status', 'forbidden');
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('receptionist-review:' || (context ->> 'subscriptionId'), 0));
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = (context ->> 'subscriptionId')::uuid FOR UPDATE;
  IF sub.state IS DISTINCT FROM 'ACTIVE'
    OR sub.current_period_end IS NULL
    OR sub.current_period_end <= pg_catalog.now()
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'payment');
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO provision
  FROM public.service_provisions provision_row
  WHERE provision_row.location_id = chosen_location
    AND provision_row.business_id = sub.business_id
  FOR UPDATE;
  SELECT config.version INTO current_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id
    AND config.location_id = chosen_location
    AND config.customer_id = customer
    AND config.business_id = sub.business_id
  ORDER BY config.version DESC
  LIMIT 1;
  current_attestation := admin_private.current_receptionist_snapshot_attestation_id_v1(
    sub.id, chosen_location, current_version
  );
  current_cycle := admin_private.current_receptionist_approval_cycle_seq_v1(
    sub.id, chosen_location, current_version
  );
  IF submitted_attestation IS DISTINCT FROM current_attestation
    OR submitted_cycle IS DISTINCT FROM current_cycle
  THEN
    outcome := jsonb_build_object(
      'status', 'denied',
      'reason', CASE
        WHEN submitted_attestation IS DISTINCT FROM current_attestation THEN 'snapshot'
        ELSE 'cycle'
      END,
      'live', false,
      'forwardingVerified', false
    );
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO existing
  FROM admin_private.current_receptionist_acceptance_v1(sub.id, chosen_location, current_version)
  LIMIT 1;
  IF existing.id IS NOT NULL THEN
    IF existing.decision IS DISTINCT FROM decision THEN
      outcome := jsonb_build_object('status', 'conflict', 'reason', 'version');
    ELSE
      outcome := jsonb_build_object('status', 'ok', 'decision', existing.decision, 'alreadyRecorded', true, 'live', false);
    END IF;
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF provision.entitlement_id IS NULL
    OR current_version IS NULL
    OR current_version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer
    OR provision.state IS DISTINCT FROM 'AWAITING_CONFIRMATION'
    OR NOT EXISTS (
      SELECT 1
      FROM public.product_entitlements entitlement
      WHERE entitlement.id = provision.entitlement_id
        AND entitlement.commercial_subscription_id = sub.id
        AND entitlement.state IN ('PENDING', 'ELIGIBLE')
        AND entitlement.component_code = 'TELLOYA'
    )
    OR admin_private.current_receptionist_qa_passed_v1(
      sub.id, chosen_location, current_version
    ) IS DISTINCT FROM true
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO demo
  FROM admin_private.commercial_receptionist_demonstrations recorded
  WHERE recorded.subscription_id = sub.id
    AND recorded.location_id = chosen_location
    AND recorded.configuration_version = current_version;
  IF demo.status IS DISTINCT FROM 'approval_requested' THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF decision = 'accepted'
    AND coalesce((admin_private.customer_receptionist_snapshot_v1(sub.id, chosen_location, current_version, customer) ->> 'complete')::boolean, false) IS DISTINCT FROM true
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'snapshot', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  INSERT INTO admin_private.commercial_receptionist_acceptances (
    subscription_id, customer_id, business_id, location_id, configuration_version,
    decision, comment, request_id, snapshot_attestation_id
  ) VALUES (
    sub.id, customer, sub.business_id, chosen_location, current_version,
    decision, comment, p_request, current_attestation
  );
  INSERT INTO admin_private.commercial_receptionist_review_events (
    subscription_id, location_id, customer_id, request_id, operation, configuration_version
  ) VALUES (
    sub.id, chosen_location, customer, p_request,
    CASE WHEN decision = 'accepted' THEN 'accept_receptionist' ELSE 'request_changes' END,
    current_version
  );
  IF decision = 'accepted' THEN
    UPDATE public.service_provisions provision_row
    SET customer_confirmed_at = pg_catalog.now()
    WHERE provision_row.entitlement_id = provision.entitlement_id
      AND provision_row.state = 'AWAITING_CONFIRMATION'
      AND provision_row.customer_confirmed_at IS NULL
      AND provision_row.live_at IS NULL;
    SELECT count(*)::integer,
           count(*) FILTER (
             WHERE acceptance.decision = 'accepted'
               AND evidence.passed
               AND provision_row.customer_confirmed_at IS NOT NULL
               AND provision_row.state IN ('AWAITING_CONFIRMATION', 'READY_FOR_PROVIDER_VERIFICATION')
               AND provision_row.live_at IS NULL
           )::integer
    INTO location_count, ready_count
    FROM public.product_entitlements entitlement
    JOIN public.service_provisions provision_row ON provision_row.entitlement_id = entitlement.id
    JOIN LATERAL (
      SELECT recorded.version
      FROM admin_private.commercial_location_configurations recorded
      WHERE recorded.subscription_id = sub.id
        AND recorded.location_id = entitlement.location_id
      ORDER BY recorded.version DESC
      LIMIT 1
    ) config ON true
    LEFT JOIN LATERAL admin_private.current_receptionist_acceptance_v1(
      sub.id, entitlement.location_id, config.version
    ) acceptance ON true
    LEFT JOIN LATERAL (
      SELECT admin_private.current_receptionist_qa_passed_v1(
        sub.id, entitlement.location_id, config.version
      ) AS passed
    ) evidence ON true
    WHERE entitlement.commercial_subscription_id = sub.id
      AND entitlement.business_id = sub.business_id
      AND entitlement.component_code = 'TELLOYA'
      AND entitlement.state IN ('PENDING', 'ELIGIBLE');
    IF location_count > 0 AND ready_count = location_count THEN
      UPDATE public.service_provisions provision_row
      SET state = 'READY_FOR_PROVIDER_VERIFICATION'
      WHERE provision_row.entitlement_id IN (
        SELECT entitlement.id
        FROM public.product_entitlements entitlement
        WHERE entitlement.commercial_subscription_id = sub.id
          AND entitlement.component_code = 'TELLOYA'
          AND entitlement.state IN ('PENDING', 'ELIGIBLE')
      )
        AND provision_row.state = 'AWAITING_CONFIRMATION'
        AND provision_row.customer_confirmed_at IS NOT NULL
        AND provision_row.live_at IS NULL;
    END IF;
  END IF;
  outcome := jsonb_build_object(
    'status', 'ok',
    'decision', decision,
    'configurationVersion', current_version,
    'live', false,
    'forwardingVerified', false
  );
  INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
  VALUES (p_request, customer, fingerprint, outcome);
  RETURN outcome;
END;
$$;

COMMENT ON FUNCTION public.customer_portal_receptionist_decision_v1(text, uuid, jsonb) IS
  'Records the authorised customer decision for one location against the current published snapshot, approval cycle, configuration and latest applicable QA evidence. The snapshot attestation and approval-cycle identifier are required. Historical acceptances stay. A later test-number release or a later published snapshot requires a new decision. Acceptance may move AWAITING_CONFIRMATION to READY_FOR_PROVIDER_VERIFICATION. It does not set LIVE, enable forwarding, or place a call.';

CREATE OR REPLACE FUNCTION public.customer_portal_receptionist_review_v1(
  p_token_hash text,
  p_selector text
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  context jsonb;
  projection jsonb;
  locations jsonb;
  customer_stage text;
  connection_method text;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  context := admin_private.commercial_setup_questionnaire_context_v1(customer, p_selector);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    RETURN jsonb_build_object('status', context ->> 'status');
  END IF;
  IF (context ->> 'customerId')::uuid IS DISTINCT FROM customer THEN
    RETURN jsonb_build_object('status', 'forbidden');
  END IF;
  projection := admin_private.commercial_receptionist_review_projection_v1((context ->> 'subscriptionId')::uuid);
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'locationId', location ->> 'locationId',
    'locationName', location ->> 'locationName',
    'configurationVersion', location -> 'configurationVersion',
    'receptionistName', location ->> 'receptionistName',
    'internalQa', location ->> 'internalQa',
    'demonstrationStatus', location ->> 'demonstrationStatus',
    'arrangedFor', location -> 'arrangedFor',
    'acceptanceStatus', location ->> 'acceptanceStatus',
    'acceptanceComment', location ->> 'acceptanceComment',
    'provisionState', location ->> 'provisionState',
    'snapshotAttestationId', admin_private.current_receptionist_snapshot_attestation_id_v1(
      (context ->> 'subscriptionId')::uuid,
      (location ->> 'locationId')::uuid,
      (location ->> 'configurationVersion')::integer
    ),
    'approvalCycleSeq', admin_private.current_receptionist_approval_cycle_seq_v1(
      (context ->> 'subscriptionId')::uuid,
      (location ->> 'locationId')::uuid,
      (location ->> 'configurationVersion')::integer
    ),
    'snapshot', admin_private.customer_receptionist_snapshot_v1(
      (context ->> 'subscriptionId')::uuid,
      (location ->> 'locationId')::uuid,
      (location ->> 'configurationVersion')::integer,
      customer
    )
  ) ORDER BY location ->> 'locationName'), '[]'::jsonb)
  INTO locations
  FROM jsonb_array_elements(coalesce(projection -> 'locations', '[]'::jsonb)) location;
  customer_stage := CASE
    WHEN coalesce((projection ->> 'changesCount')::integer, 0) > 0 THEN 'changes'
    WHEN EXISTS (
      SELECT 1 FROM jsonb_array_elements(coalesce(projection -> 'locations', '[]'::jsonb)) location
      WHERE location ->> 'internalQa' = 'passed'
        AND location ->> 'acceptanceStatus' = 'awaiting'
        AND location ->> 'demonstrationStatus' = 'approval_requested'
    ) THEN 'approval'
    WHEN coalesce((projection ->> 'readyForTelephoneVerification')::boolean, false) THEN 'connection'
    ELSE 'preparation'
  END;
  connection_method := CASE
    WHEN EXISTS (
      SELECT 1
      FROM admin_private.commercial_offer_managed_number offer
      WHERE offer.subscription_id = (context ->> 'subscriptionId')::uuid
        AND offer.connection_method = 'managed_business_number'
    ) THEN 'managed_business_number'
    WHEN EXISTS (
      SELECT 1
      FROM public.commercial_subscriptions subscription
      WHERE subscription.id = (context ->> 'subscriptionId')::uuid
        AND subscription.grant_kind = 'BILLABLE'
    ) THEN 'existing_forwarding'
    ELSE 'unknown'
  END;
  RETURN jsonb_build_object(
    'status', 'ready',
    'reference', context ->> 'reference',
    'businessName', context ->> 'businessName',
    'product', context ->> 'product',
    'locations', locations,
    'customerStage', customer_stage,
    'connectionMethod', connection_method,
    'live', false,
    'forwardingVerified', false
  );
END;
$$;

CREATE OR REPLACE FUNCTION admin_private.queue_receptionist_review_notice_v1(
  p_demonstration uuid,
  p_actor uuid
) RETURNS text
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $$
DECLARE
  demo admin_private.commercial_receptionist_demonstrations;
  template_version integer;
  template_subject text;
  template_body text;
  recipient text;
  queued public.communications;
  portal_path text;
  body_text text;
BEGIN
  SELECT * INTO demo
  FROM admin_private.commercial_receptionist_demonstrations
  WHERE id = p_demonstration;
  IF demo.id IS NULL THEN
    RETURN 'template_approval_required';
  END IF;
  PERFORM admin_private.suppress_obsolete_receptionist_review_notices_v1(demo.subscription_id, demo.id);
  SELECT * INTO demo
  FROM admin_private.commercial_receptionist_demonstrations
  WHERE id = p_demonstration;
  IF EXISTS (
    SELECT 1
    FROM admin_private.current_receptionist_acceptance_v1(
      demo.subscription_id, demo.location_id, demo.configuration_version
    ) decision
  ) THEN
    RETURN 'already_decided';
  END IF;
  IF demo.notification_communication_id IS NOT NULL THEN
    RETURN 'already_queued';
  END IF;
  SELECT version, subject_template, body_text_template
  INTO template_version, template_subject, template_body
  FROM admin_private.communication_templates
  WHERE template_key = 'SETUP_RECEPTIONIST_REVIEW'
    AND status = 'APPROVED'
  ORDER BY version DESC
  LIMIT 1;
  IF template_version IS NULL THEN
    RETURN 'template_approval_required';
  END IF;
  SELECT admin_private.normalize_email_v1(email) INTO recipient
  FROM public.customers
  WHERE id = demo.customer_id;
  IF recipient IS NULL
    OR admin_private.contact_verified_v1(demo.customer_id, 'email') IS DISTINCT FROM true
    OR admin_private.telloya_offer_mail_test_recipient_permitted_v1(demo.customer_id, recipient) IS DISTINCT FROM true
  THEN
    RETURN 'recipient_not_allowed';
  END IF;
  SELECT CASE
    WHEN subscription.public_ref ~ '^VC-[0-9]{2}-[A-Z0-9]{6}$'
      THEN E'\n\nReview your receptionist in Setup Centre: /portal/onboarding/setup/' || subscription.public_ref || '/receptionist'
    ELSE ''
  END
  INTO portal_path
  FROM public.commercial_subscriptions subscription
  WHERE subscription.id = demo.subscription_id;
  body_text := template_body || coalesce(portal_path, '');
  INSERT INTO public.communications(
    case_id, customer_id, business_id, commercial_subscription_id,
    channel, communication_type, direction, recipient, subject, body_text, body_html,
    status, lifecycle, delivery_status, template_key, template_version,
    author_id, reviewer_id, reviewed_at, queued_at, sender_address, reply_to_address,
    content_version, record_version, content_locked, link_key_version
  ) VALUES (
    NULL, demo.customer_id, demo.business_id, demo.subscription_id,
    'EMAIL', 'SETUP_RECEPTIONIST_REVIEW', 'OUTBOUND', recipient,
    template_subject, body_text, '<p>' || replace(body_text, E'\n', '<br>') || '</p>',
    'PENDING', 'QUEUED', 'NONE', 'SETUP_RECEPTIONIST_REVIEW', template_version,
    p_actor, p_actor, pg_catalog.now(), pg_catalog.now(), 'support@profilerelaunch.com', 'support@profilerelaunch.com',
    1, 1, false, 1
  ) RETURNING * INTO queued;
  PERFORM admin_private.enqueue_outbox_v1(
    'send-email:' || queued.id::text || ':v' || queued.content_version::text,
    'SEND_EMAIL', 'communication', queued.id,
    jsonb_build_object('communicationId', queued.id, 'contentVersion', queued.content_version)
  );
  PERFORM admin_private.append_delivery_event_v1(
    queued.id, 'QUEUED', 'Receptionist review notice queued for branded develop attach. Unlocked stubs are not claimed. Queued is not sent or delivered.'
  );
  UPDATE admin_private.commercial_receptionist_demonstrations recorded
  SET notification_communication_id = queued.id,
      updated_at = pg_catalog.now()
  WHERE recorded.id = demo.id;
  RETURN 'queued';
END;
$$;

CREATE OR REPLACE FUNCTION admin_private.telloya_receptionist_review_mail_ready_v1(p_communication uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  comm public.communications;
BEGIN
  SELECT * INTO comm FROM public.communications WHERE id = p_communication;
  IF comm.id IS NULL
    OR comm.template_key IS DISTINCT FROM 'SETUP_RECEPTIONIST_REVIEW'
    OR comm.case_id IS NOT NULL
    OR comm.commercial_subscription_id IS NULL
  THEN
    RETURN 'not_send_email';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.communication_templates template
    WHERE template.template_key = 'SETUP_RECEPTIONIST_REVIEW'
      AND template.version = comm.template_version
      AND template.status = 'APPROVED'
  ) THEN
    RETURN 'template_not_approved';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM admin_private.commercial_receptionist_demonstrations demo
    JOIN public.commercial_subscriptions sub ON sub.id = demo.subscription_id
    JOIN public.customers customer ON customer.id = demo.customer_id
    WHERE demo.notification_communication_id = comm.id
      AND demo.subscription_id = comm.commercial_subscription_id
      AND demo.customer_id = comm.customer_id
      AND demo.business_id = comm.business_id
      AND demo.status = 'approval_requested'
      AND sub.customer_id = comm.customer_id
      AND sub.business_id = comm.business_id
      AND admin_private.normalize_email_v1(comm.recipient) = admin_private.normalize_email_v1(customer.email)
      AND admin_private.contact_verified_v1(demo.customer_id, 'email') IS TRUE
      AND admin_private.telloya_offer_mail_test_recipient_permitted_v1(demo.customer_id, comm.recipient) IS TRUE
  ) THEN
    RETURN 'review_not_linked';
  END IF;
  -- Demonstration status stays approval_requested after the customer decides.
  -- Dispatch eligibility uses the acceptance row for this subscription, location
  -- and configuration version, not the demonstration status alone.
  IF EXISTS (
    SELECT 1
    FROM admin_private.commercial_receptionist_demonstrations demo
    JOIN LATERAL admin_private.current_receptionist_acceptance_v1(
      demo.subscription_id, demo.location_id, demo.configuration_version
    ) decision ON true
    WHERE demo.notification_communication_id = comm.id
      AND demo.subscription_id = comm.commercial_subscription_id
      AND demo.location_id = decision.location_id
      AND demo.configuration_version = decision.configuration_version
  ) THEN
    RETURN 'review_already_decided';
  END IF;
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_receptionist_review_mail_ready_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.telloya_receptionist_review_mail_ready_v1(uuid) IS
  'SETUP_RECEPTIONIST_REVIEW may be claimed only when the template is approved, the recipient is an enabled DEV test address, the communication is linked to the current approval request, and no current-cycle customer acceptance exists. Historical acceptances after a test-number release or a later published snapshot are not permission to send. This is not a general template bypass.';

CREATE OR REPLACE FUNCTION admin_private.commercial_connection_projection_v1(p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  result jsonb;
BEGIN
  WITH rows AS (
    SELECT
      location.id AS location_id,
      coalesce(nullif(pg_catalog.btrim(location.location_name), ''), 'Selected location') AS location_name,
      coalesce(config.version, 0) AS configuration_version,
      config.agent_ref,
      nullif(pg_catalog.btrim(naming.answers #>> '{receptionist,receptionistName}'), '') AS receptionist_name,
      instruction.customer_telephone,
      instruction.e164 AS allocated_number,
      instruction.forwarding_mode,
      instruction.instruction_text,
      CASE
        WHEN instruction.status = 'SHARED' THEN 'shared'
        WHEN instruction.status = 'DRAFT' THEN 'draft'
        ELSE 'not_recorded'
      END AS forwarding_status,
      provision.provider_binding_ref,
      CASE
        WHEN decision.decision = 'accepted' THEN 'accepted'
        WHEN decision.decision = 'changes_requested' THEN 'changes_requested'
        ELSE 'awaiting'
      END AS acceptance_status,
      CASE
        WHEN recorded.status = 'forwarding_confirmed'
          AND (
            EXISTS (
              SELECT 1
              FROM admin_private.commercial_test_number_releases release
              WHERE release.subscription_id = sub.id
                AND release.location_id = location.id
                AND release.cycle_seq > recorded.cycle_seq
            )
            OR (
              current_release.id IS NOT NULL
              AND NOT EXISTS (
                SELECT 1
                FROM admin_private.commercial_connection_events event
                WHERE event.subscription_id = sub.id
                  AND event.location_id = location.id
                  AND event.release_id = current_release.id
                  AND event.operation = 'confirm_forwarding'
              )
            )
          ) THEN 'pending'
        ELSE coalesce(recorded.status, 'pending')
      END AS verification_status,
      coalesce(recorded.record_version, 0) AS verification_version,
      recorded.failure_reason,
      admin_private.connection_call_evidence_v1(sub.id, location.id, NULL) AS evidence
      , sub.state AS subscription_state,
      sub.current_period_end,
      provision.state AS provision_state,
      provision.live_at,
      allocation.id AS allocation_id,
      shared_instruction.id AS shared_instruction_id,
      allocation.e164 AS allocation_e164,
      shared_instruction.e164 AS shared_e164,
      shared_instruction.customer_telephone AS shared_telephone,
      shared_instruction.instruction_text AS shared_text,
      shared_instruction.version AS shared_instruction_version,
      test_evidence.outcome AS test_outcome,
      test_evidence.configuration_version AS test_version,
      current_release.id AS release_id,
      coalesce(guide_ack.acknowledged, false) AS guide_acknowledged
    FROM public.commercial_subscriptions sub
    JOIN public.product_entitlements entitlement
      ON entitlement.commercial_subscription_id = sub.id
     AND entitlement.business_id = sub.business_id
     AND entitlement.component_code = 'TELLOYA'
     AND entitlement.state IN ('PENDING', 'ELIGIBLE')
    JOIN public.locations location
      ON location.id = entitlement.location_id
     AND location.business_id = sub.business_id
    JOIN public.service_provisions provision
      ON provision.entitlement_id = entitlement.id
     AND provision.location_id = location.id
     AND provision.business_id = sub.business_id
    LEFT JOIN LATERAL (
      SELECT recorded_config.version, recorded_config.agent_ref
      FROM admin_private.commercial_location_configurations recorded_config
      WHERE recorded_config.subscription_id = sub.id
        AND recorded_config.location_id = location.id
      ORDER BY recorded_config.version DESC
      LIMIT 1
    ) config ON true
    LEFT JOIN LATERAL (
      SELECT review.answers
      FROM admin_private.commercial_setup_preference_reviews review
      WHERE review.subscription_id = sub.id
        AND review.status = 'confirmed'
      ORDER BY review.review_version DESC
      LIMIT 1
    ) naming ON true
    LEFT JOIN LATERAL (
      SELECT recorded_instruction.customer_telephone, recorded_instruction.e164, recorded_instruction.forwarding_mode,
             recorded_instruction.instruction_text, recorded_instruction.status
      FROM admin_private.commercial_forwarding_instructions recorded_instruction
      WHERE recorded_instruction.subscription_id = sub.id
        AND recorded_instruction.location_id = location.id
      ORDER BY recorded_instruction.version DESC
      LIMIT 1
    ) instruction ON true
    LEFT JOIN LATERAL admin_private.current_receptionist_acceptance_v1(
      sub.id, location.id, config.version
    ) decision ON true
    LEFT JOIN admin_private.commercial_connection_verifications recorded
      ON recorded.subscription_id = sub.id
     AND recorded.location_id = location.id
     AND recorded.configuration_version = config.version
    LEFT JOIN LATERAL (
      SELECT alloc_row.id, alloc_row.version, alloc_row.e164
      FROM admin_private.commercial_location_allocations alloc_row
      WHERE alloc_row.subscription_id = sub.id
        AND alloc_row.location_id = location.id
        AND alloc_row.configuration_version = config.version
      ORDER BY alloc_row.version DESC
      LIMIT 1
    ) allocation ON true
    LEFT JOIN LATERAL (
      SELECT instr_row.id, instr_row.version, instr_row.e164,
             instr_row.customer_telephone, instr_row.instruction_text, instr_row.version AS instruction_version
      FROM admin_private.commercial_forwarding_instructions instr_row
      WHERE instr_row.subscription_id = sub.id
        AND instr_row.location_id = location.id
        AND instr_row.configuration_version = config.version
        AND instr_row.status = 'SHARED'
      ORDER BY instr_row.version DESC
      LIMIT 1
    ) shared_instruction ON true
    LEFT JOIN LATERAL (
      SELECT recorded.outcome, recorded.configuration_version
      FROM admin_private.commercial_agent_test_evidence recorded
      WHERE recorded.subscription_id = sub.id
        AND recorded.location_id = location.id
      ORDER BY recorded.version DESC
      LIMIT 1
    ) test_evidence ON true
    LEFT JOIN LATERAL (
      SELECT release.id
      FROM admin_private.commercial_connection_test_releases release
      WHERE release.subscription_id = sub.id
        AND release.location_id = location.id
        AND release.configuration_version = config.version
        AND allocation.id IS NOT NULL
        AND shared_instruction.id IS NOT NULL
        AND release.allocation_id = allocation.id
        AND release.allocation_version = allocation.version
        AND release.instruction_version = shared_instruction.version
        AND release.e164 = allocation.e164
        AND decision.decision = 'accepted'
        AND sub.state = 'ACTIVE'
        AND sub.current_period_end > pg_catalog.now()
        AND provision.live_at IS NULL
        AND provision.state IS DISTINCT FROM 'LIVE'
        AND EXISTS (
          SELECT 1
          FROM admin_private.commercial_connection_test_readiness ready
          WHERE ready.subscription_id = sub.id
            AND ready.location_id = location.id
            AND ready.configuration_version = config.version
            AND ready.allocation_id = allocation.id
            AND ready.allocation_version = allocation.version
            AND ready.instruction_version = shared_instruction.version
            AND ready.entitlement_id = entitlement.id
            AND ready.revoked_at IS NULL
        )
      LIMIT 1
    ) current_release ON true
    LEFT JOIN LATERAL (
      SELECT event.operation = 'acknowledge_guide' AS acknowledged
      FROM admin_private.commercial_connection_events event
      WHERE event.subscription_id = sub.id
        AND event.location_id = location.id
        AND event.release_id IS NULL
        AND event.instruction_version = shared_instruction.version
        AND event.operation IN ('acknowledge_guide', 'withdraw_guide')
      ORDER BY event.id DESC
      LIMIT 1
    ) guide_ack ON true
    WHERE sub.id = p_subscription
  )
  SELECT jsonb_build_object(
    'verifiedCount', 0,
    'locationCount', count(*),
    'forwardingEvidence', 'unavailable',
    'dependency', admin_private.connection_forwarding_dependency_v1(),
    'locations', coalesce(jsonb_agg(jsonb_build_object(
      'locationId', location_id,
      'locationName', location_name,
      'configurationVersion', configuration_version,
      'receptionistName', receptionist_name,
      'agentRef', agent_ref,
      'businessNumber', customer_telephone,
      'allocatedNumber', allocated_number,
      'providerBinding', provider_binding_ref,
      'acceptanceStatus', acceptance_status,
      'forwardingStatus', forwarding_status,
      'forwardingMode', forwarding_mode,
      'instructionText', instruction_text,
      'verificationStatus', verification_status,
      'guideAcknowledged', guide_acknowledged,
      'verificationVersion', verification_version,
      'failureReason', failure_reason,
      'routingVerified', coalesce((evidence ->> 'routingMatches')::boolean, false),
      'callProcessing', CASE
        WHEN coalesce((evidence ->> 'completed')::boolean, false) THEN 'completed'
        WHEN coalesce((evidence ->> 'routingMatches')::boolean, false) THEN 'recorded'
        ELSE 'not_recorded'
      END,
      'releaseId', release_id,
      'releaseReady', (
        subscription_state = 'ACTIVE'
        AND current_period_end > pg_catalog.now()
        AND provision_state = 'READY_FOR_PROVIDER_VERIFICATION'
        AND live_at IS NULL
        AND allocation_id IS NOT NULL
        AND shared_instruction_id IS NOT NULL
        AND allocation_e164 = shared_e164
        AND acceptance_status = 'accepted'
        AND test_outcome = 'VERIFIED_PASSED'
        AND test_version = configuration_version
        AND shared_telephone ~ '^\+[1-9][0-9]{7,14}$'
        AND admin_private.connection_preparation_contract_met_v1(
          p_subscription, location_id, shared_instruction_version, shared_text, shared_telephone
        )
        AND coalesce((admin_private.commercial_telephone_admission_status_v1(allocation_e164) ->> 'verified')::boolean, false)
        AND EXISTS (
          SELECT 1 FROM admin_private.commercial_connection_preparations preparation
          WHERE preparation.subscription_id = p_subscription
            AND preparation.location_id = location_id
            AND preparation.instruction_version = shared_instruction_version
            AND preparation.business_e164 = shared_telephone
            AND preparation.revert_recorded
        )
        AND EXISTS (
          SELECT 1 FROM admin_private.commercial_provider_number_owners owner_row
          WHERE owner_row.e164 = allocation_e164
            AND owner_row.subscription_id = p_subscription
            AND owner_row.location_id = location_id
        )
      ),
      'releaseBlockers', (
        SELECT coalesce(jsonb_agg(code), '[]'::jsonb)
        FROM (
          SELECT 'payment'::text AS code
          WHERE subscription_state IS DISTINCT FROM 'ACTIVE'
            OR current_period_end IS NULL
            OR current_period_end <= pg_catalog.now()
          UNION ALL
          SELECT 'provision'
          WHERE provision_state IS DISTINCT FROM 'READY_FOR_PROVIDER_VERIFICATION'
            OR live_at IS NOT NULL
          UNION ALL
          SELECT 'allocation'
          WHERE allocation_id IS NULL
          UNION ALL
          SELECT 'instruction'
          WHERE shared_instruction_id IS NULL
          UNION ALL
          SELECT 'mismatch'
          WHERE allocation_id IS NOT NULL
            AND shared_instruction_id IS NOT NULL
            AND allocation_e164 IS DISTINCT FROM shared_e164
          UNION ALL
          SELECT 'acceptance'
          WHERE acceptance_status IS DISTINCT FROM 'accepted'
          UNION ALL
          SELECT 'internal_test'
          WHERE test_outcome IS DISTINCT FROM 'VERIFIED_PASSED'
            OR test_version IS DISTINCT FROM configuration_version
          UNION ALL
          SELECT 'business_number'
          WHERE shared_instruction_id IS NOT NULL
            AND (shared_telephone IS NULL OR shared_telephone !~ '^\+[1-9][0-9]{7,14}$')
          UNION ALL
          SELECT 'unsafe_instruction'
          WHERE shared_instruction_id IS NOT NULL
            AND coalesce(shared_text, '') ~* 'do not enable'
          UNION ALL
          SELECT 'revert_plan'
          WHERE shared_instruction_id IS NOT NULL
            AND NOT admin_private.connection_preparation_contract_met_v1(
              p_subscription, location_id, shared_instruction_version, shared_text, shared_telephone
            )
          UNION ALL
          SELECT 'provider_line'
          WHERE shared_instruction_id IS NOT NULL
            AND NOT EXISTS (
              SELECT 1 FROM admin_private.commercial_connection_preparations preparation
              WHERE preparation.subscription_id = p_subscription
                AND preparation.location_id = location_id
                AND preparation.instruction_version = shared_instruction_version
                AND preparation.line_type IN ('landline', 'mobile', 'voip')
                AND preparation.revert_recorded
                AND preparation.business_e164 = shared_telephone
                AND (
                  preparation.provider = 'twilio'
                  OR (
                    preparation.provider IN ('custom', 'unconfirmed')
                    AND EXISTS (
                      SELECT 1
                      FROM admin_private.commercial_telephone_provider_configurations config
                      JOIN admin_private.commercial_forwarding_instructions linked
                        ON linked.subscription_id = preparation.subscription_id
                       AND linked.location_id = preparation.location_id
                       AND linked.version = preparation.instruction_version
                      WHERE config.e164 = linked.e164
                        AND config.environment = 'dev'
                        AND config.status = 'current'
                        AND config.revoked_at IS NULL
                        AND config.telephony = 'custom'
                    )
                  )
                )
            )
          UNION ALL
          SELECT 'owner_binding'
          WHERE allocation_id IS NOT NULL
            AND NOT EXISTS (
              SELECT 1 FROM admin_private.commercial_provider_number_owners owner_row
              WHERE owner_row.e164 = allocation_e164
                AND owner_row.subscription_id = p_subscription
                AND owner_row.location_id = location_id
            )
          UNION ALL
          SELECT 'provider_admission'
          WHERE coalesce((admin_private.commercial_telephone_admission_status_v1(allocation_e164) ->> 'verified')::boolean, false) IS DISTINCT FROM true
        ) blocker
      ),
      'telephoneTest', (
        SELECT jsonb_build_object(
          'id', session.id,
          'status', session.status,
          'expiresAt', session.expires_at,
          'outcome', session.recorded_outcome,
          'approvedCaller', session.approved_caller_e164
        )
        FROM admin_private.commercial_telephone_test_sessions session
        WHERE session.subscription_id = p_subscription
          AND session.location_id = location_id
          AND release_id IS NOT NULL
          AND session.release_id = release_id
          AND session.configuration_version = configuration_version
          AND session.instruction_version = shared_instruction_version
        ORDER BY session.created_at DESC
        LIMIT 1
      ),
      'testSummary', (
        SELECT jsonb_build_object(
          'summary', summary.summary,
          'label', summary.label,
          'customerRead', EXISTS (
            SELECT 1
            FROM admin_private.commercial_telephone_test_summary_reads summary_read
            WHERE summary_read.summary_id = summary.id
              AND summary_read.customer_id = summary.customer_id
          )
        )
        FROM admin_private.commercial_telephone_test_summaries summary
        JOIN admin_private.commercial_telephone_test_sessions session
          ON session.id = summary.session_id
        WHERE summary.location_id = rows.location_id
          AND summary.label = 'controlled_test'
          AND session.configuration_version = rows.configuration_version
          AND (
            (
              rows.release_id IS NOT NULL
              AND session.release_id = rows.release_id
              AND session.intent = 'FORWARDED_CONNECTION'
            )
            OR (
              session.intent = 'DIRECT_REACHABILITY'
              AND session.release_id IS NULL
              AND session.allocated_e164 = rows.allocation_e164
            )
          )
        ORDER BY summary.created_at DESC
        LIMIT 1
      ),
      'directTest', (
        SELECT jsonb_build_object(
          'id', session.id,
          'status', session.status,
          'expiresAt', session.expires_at,
          'approvedCaller', session.approved_caller_e164,
          'agentVersion', session.agent_version,
          'intent', session.intent
        )
        FROM admin_private.commercial_telephone_test_sessions session
        WHERE session.subscription_id = p_subscription
          AND session.location_id = rows.location_id
          AND session.intent = 'DIRECT_REACHABILITY'
          AND session.configuration_version = rows.configuration_version
        ORDER BY session.created_at DESC
        LIMIT 1
      )
    ) ORDER BY location_name), '[]'::jsonb)
  )
  INTO result
  FROM rows;
  RETURN coalesce(result, jsonb_build_object(
    'verifiedCount', 0,
    'locationCount', 0,
    'forwardingEvidence', 'unavailable',
    'dependency', admin_private.connection_forwarding_dependency_v1(),
    'locations', '[]'::jsonb
  ));
END;
$$;

CREATE OR REPLACE FUNCTION admin_private.customer_portal_connection_standard_v1(
  p_token_hash text,
  p_selector text
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  context jsonb;
  sub_id uuid;
  locations jsonb;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  context := admin_private.commercial_setup_questionnaire_context_v1(customer, p_selector);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    RETURN jsonb_build_object('status', context ->> 'status');
  END IF;
  IF (context ->> 'customerId')::uuid IS DISTINCT FROM customer THEN
    RETURN jsonb_build_object('status', 'forbidden');
  END IF;
  sub_id := (context ->> 'subscriptionId')::uuid;
  SELECT coalesce(jsonb_agg(place.item ORDER BY place.location_name), '[]'::jsonb)
  INTO locations
  FROM (
    SELECT
      entitlement.location_id,
      config.location_name AS location_name,
      jsonb_build_object(
        'locationId', entitlement.location_id,
        'locationName', config.location_name,
        'configurationVersion', config.version,
        'releaseId', release.id,
        'allocationVersion', CASE WHEN release.id IS NULL THEN NULL ELSE allocation.version END,
        'instructionVersion', CASE WHEN release.id IS NULL THEN NULL ELSE instruction.version END,
        'guideShared', release.id IS NULL AND guide.evidence_basis IN ('guide', 'catalogue'),
        'guideAcknowledged', false,
        'stage', CASE
          WHEN acceptance.decision IS DISTINCT FROM 'accepted' THEN 'before_acceptance'
          WHEN release.id IS NULL AND guide.evidence_basis IN ('guide', 'catalogue') THEN 'ready'
          WHEN release.id IS NULL THEN 'waiting_for_telloya'
          WHEN verification.status = 'failed' THEN 'failed'
          WHEN verification.status = 'forwarding_confirmed' AND coalesce(customer_event.confirmed, false) THEN 'confirmed'
          ELSE 'ready'
        END,
        'e164', CASE WHEN release.id IS NULL THEN NULL ELSE release.e164 END,
        'forwardingLabel', CASE
          WHEN release.id IS NULL THEN NULL
          WHEN instruction.forwarding_mode = 'UNANSWERED' THEN 'Unanswered calls'
          WHEN instruction.forwarding_mode = 'BUSY' THEN 'Busy calls'
          WHEN instruction.forwarding_mode = 'UNREACHABLE' THEN 'Unreachable calls'
          WHEN instruction.forwarding_mode = 'UNANSWERED_BUSY_UNREACHABLE' THEN 'Unanswered, busy, or unreachable calls'
          ELSE NULL
        END,
        'carrierName', CASE
          WHEN instruction.carrier_known AND guide.evidence_basis IN ('guide', 'catalogue') THEN instruction.carrier_name
          WHEN release.id IS NOT NULL AND instruction.carrier_known THEN instruction.carrier_name
          ELSE NULL
        END,
        'serviceName', CASE WHEN guide.evidence_basis IN ('guide', 'catalogue') THEN guide.service_name ELSE NULL END,
        'checkStatus', coalesce((
          SELECT CASE
            WHEN session.recorded_outcome = 'passed' AND session.intent = 'FORWARDED_CONNECTION' THEN 'verified'
            WHEN session.recorded_outcome = 'failed' THEN 'failed'
            WHEN session.status = 'open' AND session.expires_at > pg_catalog.now() THEN 'pending'
            WHEN coalesce(customer_event.confirmed, false) THEN 'pending'
            ELSE 'not_started'
          END
          FROM admin_private.commercial_telephone_test_sessions session
          WHERE session.subscription_id = sub_id
            AND session.location_id = entitlement.location_id
            AND session.configuration_version = config.version
            AND session.instruction_version = instruction.version
            AND session.business_e164 = instruction.customer_telephone
            AND session.allocated_e164 = allocation.e164
            AND session.release_id = release.id
            AND EXISTS (
              SELECT 1
              FROM admin_private.commercial_connection_test_readiness ready
              WHERE ready.subscription_id = sub_id
                AND ready.location_id = entitlement.location_id
                AND ready.configuration_version = config.version
                AND ready.instruction_version = instruction.version
                AND ready.allocation_id = allocation.id
                AND ready.revoked_at IS NULL
                AND ready.expires_at > pg_catalog.now()
            )
          ORDER BY session.created_at DESC
          LIMIT 1
        ), CASE WHEN coalesce(customer_event.confirmed, false) THEN 'pending' ELSE 'not_started' END),
        'existingNumberMasked', CASE
          WHEN release.id IS NOT NULL AND instruction.customer_telephone IS NOT NULL
            THEN 'ending ' || right(instruction.customer_telephone, 4)
          ELSE NULL
        END,
        'instructionsAvailable', false,
        'customerConfirmed', release.id IS NOT NULL AND coalesce(customer_event.confirmed, false),
        'withdrawn', coalesce(verification.status = 'withdrawn', false),
        'verified', false,
        'live', false
      ) AS item
    FROM public.product_entitlements entitlement
    JOIN public.service_provisions provision_row ON provision_row.entitlement_id = entitlement.id
    JOIN public.commercial_subscriptions subscription ON subscription.id = sub_id
    JOIN LATERAL (
      SELECT cfg_row.version, cfg_row.location_name
      FROM admin_private.commercial_location_configurations cfg_row
      WHERE cfg_row.subscription_id = sub_id
        AND cfg_row.location_id = entitlement.location_id
        AND cfg_row.customer_id = customer
      ORDER BY cfg_row.version DESC
      LIMIT 1
    ) config ON true
    LEFT JOIN LATERAL admin_private.current_receptionist_acceptance_v1(
      sub_id, entitlement.location_id, config.version
    ) acceptance ON acceptance.decision = 'accepted'
    LEFT JOIN LATERAL (
      SELECT alloc_row.id, alloc_row.version, alloc_row.e164, alloc_row.entitlement_id
      FROM admin_private.commercial_location_allocations alloc_row
      WHERE alloc_row.subscription_id = sub_id
        AND alloc_row.location_id = entitlement.location_id
        AND alloc_row.configuration_version = config.version
      ORDER BY alloc_row.version DESC
      LIMIT 1
    ) allocation ON true
    LEFT JOIN LATERAL (
      SELECT instr_row.id, instr_row.version, instr_row.e164, instr_row.forwarding_mode,
             instr_row.carrier_known, instr_row.carrier_name, instr_row.customer_telephone,
             instr_row.instruction_text
      FROM admin_private.commercial_forwarding_instructions instr_row
      WHERE instr_row.subscription_id = sub_id
        AND instr_row.location_id = entitlement.location_id
        AND instr_row.configuration_version = config.version
        AND instr_row.status = 'SHARED'
      ORDER BY instr_row.version DESC
      LIMIT 1
    ) instruction ON true
    LEFT JOIN LATERAL (
      SELECT release_row.id, release_row.e164
      FROM admin_private.commercial_connection_test_releases release_row
      WHERE release_row.subscription_id = sub_id
        AND release_row.location_id = entitlement.location_id
        AND release_row.configuration_version = config.version
        AND release_row.allocation_id = allocation.id
        AND release_row.allocation_version = allocation.version
        AND release_row.instruction_version = instruction.version
        AND release_row.e164 = allocation.e164
        AND release_row.e164 = instruction.e164
        AND allocation.entitlement_id = entitlement.id
        AND acceptance.decision = 'accepted'
        AND subscription.state = 'ACTIVE'
        AND subscription.current_period_end > pg_catalog.now()
        AND provision_row.live_at IS NULL
        AND provision_row.state IS DISTINCT FROM 'LIVE'
        AND EXISTS (
          SELECT 1
          FROM admin_private.commercial_connection_test_readiness ready
          WHERE ready.subscription_id = sub_id
            AND ready.location_id = entitlement.location_id
            AND ready.configuration_version = config.version
            AND ready.allocation_id = allocation.id
            AND ready.allocation_version = allocation.version
            AND ready.instruction_version = instruction.version
            AND ready.entitlement_id = entitlement.id
            AND ready.revoked_at IS NULL
            AND ready.expires_at > pg_catalog.now()
            AND EXISTS (
              SELECT 1
              FROM admin_private.commercial_telephone_provider_configurations config_row
              WHERE config_row.e164 = allocation.e164
                AND config_row.status = 'current'
                AND config_row.revoked_at IS NULL
                AND config_row.unexpected_calls_isolated
            )
            AND EXISTS (
              SELECT 1
              FROM admin_private.telloya_controlled_test_lines line
              WHERE line.subscription_id = sub_id
                AND line.location_id = entitlement.location_id
                AND line.e164 = instruction.customer_telephone
                AND line.e164 IS DISTINCT FROM allocation.e164
                AND line.revoked_at IS NULL
            )
        )
        AND admin_private.current_receptionist_qa_passed_v1(
          sub_id, entitlement.location_id, config.version
        )
      ORDER BY release_row.created_at DESC
      LIMIT 1
    ) release ON true
    LEFT JOIN admin_private.commercial_connection_verifications verification
      ON verification.subscription_id = sub_id
     AND verification.location_id = entitlement.location_id
     AND verification.configuration_version = config.version
    LEFT JOIN LATERAL (
      SELECT preparation.evidence_basis, preparation.service_name
      FROM admin_private.commercial_connection_preparations preparation
      WHERE preparation.subscription_id = sub_id
        AND preparation.location_id = entitlement.location_id
        AND preparation.instruction_version = instruction.version
      LIMIT 1
    ) guide ON true
    LEFT JOIN LATERAL (
      SELECT event.operation = 'acknowledge_guide' AS acknowledged
      FROM admin_private.commercial_connection_events event
      WHERE event.subscription_id = sub_id
        AND event.location_id = entitlement.location_id
        AND event.actor_id = customer
        AND event.release_id IS NULL
        AND event.instruction_version = instruction.version
        AND event.operation IN ('acknowledge_guide', 'withdraw_guide')
      ORDER BY event.id DESC
      LIMIT 1
    ) guide_event ON true
    LEFT JOIN LATERAL (
      SELECT event.operation = 'confirm_forwarding' AS confirmed
      FROM admin_private.commercial_connection_events event
      WHERE event.subscription_id = sub_id
        AND event.location_id = entitlement.location_id
        AND event.actor_id = customer
        AND event.release_id = release.id
        AND event.operation IN ('confirm_forwarding', 'withdraw_forwarding')
      ORDER BY event.id DESC
      LIMIT 1
    ) customer_event ON true
    WHERE entitlement.commercial_subscription_id = sub_id
      AND entitlement.component_code = 'TELLOYA'
      AND entitlement.state IN ('PENDING', 'ELIGIBLE')
      AND provision_row.live_at IS NULL
      AND provision_row.state IS DISTINCT FROM 'LIVE'
  ) place;
  RETURN jsonb_build_object(
    'status', 'ready',
    'reference', context ->> 'reference',
    'businessName', context ->> 'businessName',
    'locations', locations,
    'live', false,
    'forwardingVerified', false,
    'activationPermitted', false
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_commercial_release_connection_test_v1(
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
AS $$
DECLARE
  s jsonb;
  actor uuid;
  fingerprint text;
  receipt admin_private.commercial_command_receipts;
  sub public.commercial_subscriptions;
  chosen_location uuid;
  current_version integer;
  allocation admin_private.commercial_location_allocations;
  instruction admin_private.commercial_forwarding_instructions;
  existing admin_private.commercial_connection_test_releases;
  provision public.service_provisions;
  outcome jsonb;
  admission_reason text;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 2000
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  fingerprint := md5(jsonb_build_object(
    'operation', 'release_connection_test',
    'subscription', p_subscription,
    'version', p_version,
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer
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
  IF sub.state IS DISTINCT FROM 'ACTIVE' OR sub.current_period_end IS NULL OR sub.current_period_end <= pg_catalog.now() THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'payment', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT config.version INTO current_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id
    AND config.location_id = chosen_location
    AND config.business_id = sub.business_id
  ORDER BY config.version DESC
  LIMIT 1;
  SELECT * INTO provision
  FROM public.service_provisions provision_row
  WHERE provision_row.location_id = chosen_location
    AND provision_row.business_id = sub.business_id
  FOR UPDATE;
  SELECT * INTO allocation
  FROM admin_private.commercial_location_allocations alloc_row
  WHERE alloc_row.subscription_id = sub.id
    AND alloc_row.location_id = chosen_location
    AND alloc_row.configuration_version = current_version
  ORDER BY alloc_row.version DESC
  LIMIT 1;
  SELECT * INTO instruction
  FROM admin_private.commercial_forwarding_instructions instr_row
  WHERE instr_row.subscription_id = sub.id
    AND instr_row.location_id = chosen_location
    AND instr_row.configuration_version = current_version
    AND instr_row.status = 'SHARED'
  ORDER BY instr_row.version DESC
  LIMIT 1;
  IF current_version IS NULL
    OR current_version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer
    OR provision.entitlement_id IS NULL
    OR provision.live_at IS NOT NULL
    OR provision.state IS DISTINCT FROM 'READY_FOR_PROVIDER_VERIFICATION'
    OR allocation.id IS NULL
    OR instruction.id IS NULL
    OR allocation.e164 IS DISTINCT FROM instruction.e164
    OR instruction.customer_telephone IS NULL
    OR instruction.customer_telephone !~ '^\+[1-9][0-9]{7,14}$'
    OR NOT admin_private.connection_preparation_contract_met_v1(
      sub.id, chosen_location, instruction.version, instruction.instruction_text, instruction.customer_telephone
    )
    OR NOT EXISTS (
      SELECT 1 FROM public.product_entitlements entitlement
      WHERE entitlement.id = provision.entitlement_id
        AND entitlement.commercial_subscription_id = sub.id
        AND entitlement.state IN ('PENDING', 'ELIGIBLE')
        AND entitlement.component_code = 'TELLOYA'
    )
    OR NOT EXISTS (
      SELECT 1 FROM admin_private.current_receptionist_acceptance_v1(
        sub.id, chosen_location, current_version
      ) decision
      WHERE decision.decision = 'accepted'
    )
    OR admin_private.current_receptionist_qa_passed_v1(
      sub.id, chosen_location, current_version
    ) IS DISTINCT FROM true
    OR NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_connection_preparations preparation
      WHERE preparation.subscription_id = sub.id
        AND preparation.location_id = chosen_location
        AND preparation.instruction_version = instruction.version
        AND preparation.business_e164 = instruction.customer_telephone
        AND preparation.provider = 'twilio'
        AND preparation.line_type IN ('landline', 'mobile', 'voip')
        AND preparation.revert_recorded
    )
    OR NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_provider_number_owners owner_row
      WHERE owner_row.environment = allocation.environment
        AND owner_row.e164 = allocation.e164
        AND owner_row.agent_ref = allocation.agent_ref
        AND owner_row.subscription_id = sub.id
        AND owner_row.location_id = chosen_location
        AND owner_row.business_id = sub.business_id
    )
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'not_ready', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF coalesce((admin_private.commercial_telephone_admission_status_v1(allocation.e164) ->> 'verified')::boolean, false) IS DISTINCT FROM true THEN
    outcome := jsonb_build_object(
      'status', 'denied',
      'reason', 'provider_admission_unverified',
      'dependency', admin_private.commercial_telephone_admission_status_v1(allocation.e164) ->> 'dependency',
      'live', false,
      'forwardingVerified', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  admission_reason := admin_private.commercial_connection_sync_readiness_v1(sub.id, chosen_location, actor);
  IF NOT EXISTS (
    SELECT 1
    FROM admin_private.commercial_connection_test_readiness ready
    WHERE ready.subscription_id = sub.id
      AND ready.location_id = chosen_location
      AND ready.configuration_version = current_version
      AND ready.allocation_id = allocation.id
      AND ready.allocation_version = allocation.version
      AND ready.instruction_version = instruction.version
      AND ready.entitlement_id = allocation.entitlement_id
      AND ready.revoked_at IS NULL
      AND (ready.expires_at IS NULL OR ready.expires_at > pg_catalog.now())
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', coalesce(admission_reason, 'test_admission'), 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO existing
  FROM admin_private.commercial_connection_test_releases release
  WHERE release.subscription_id = sub.id
    AND release.location_id = chosen_location
    AND release.configuration_version = current_version
    AND release.allocation_version = allocation.version
    AND release.instruction_version = instruction.version;
  IF existing.id IS NOT NULL THEN
    outcome := jsonb_build_object(
      'status', 'ok', 'alreadyRecorded', true, 'releaseId', existing.id,
      'live', false, 'forwardingVerified', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  INSERT INTO admin_private.commercial_connection_test_releases (
    subscription_id, customer_id, business_id, location_id, configuration_version,
    allocation_id, allocation_version, instruction_id, instruction_version, e164, released_by, request_id
  ) VALUES (
    sub.id, sub.customer_id, sub.business_id, chosen_location, current_version,
    allocation.id, allocation.version, instruction.id, instruction.version, allocation.e164, actor, p_request
  ) RETURNING * INTO existing;
  outcome := jsonb_build_object(
    'status', 'ok', 'alreadyRecorded', false, 'releaseId', existing.id,
    'allocationVersion', allocation.version, 'instructionVersion', instruction.version,
    'live', false, 'forwardingVerified', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$$;

CREATE OR REPLACE FUNCTION admin_private.customer_portal_save_connection_standard_v1(
  p_token_hash text,
  p_request uuid,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  sess jsonb;
  customer uuid;
  context jsonb;
  sub public.commercial_subscriptions;
  chosen_location uuid;
  current_version integer;
  allocation admin_private.commercial_location_allocations;
  instruction admin_private.commercial_forwarding_instructions;
  provision public.service_provisions;
  prior admin_private.customer_commercial_command_receipts;
  fingerprint text;
  telephone text;
  chosen_slug text;
  chosen_service text;
  carrier text;
  line_type text;
  activation_text text;
  restoration_text text;
  instruction_text text;
  evidence_basis text;
  next_version integer;
  admission_reason text;
  existing admin_private.commercial_connection_test_releases;
  outcome jsonb;
  released boolean := false;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  IF p_request IS NULL OR p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 2000
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
    OR coalesce(p_payload ->> 'reference', '') !~ '^VC-[0-9]{2}-[A-Z0-9]{6}$'
  THEN
    RETURN pg_catalog.jsonb_build_object('status', 'invalid', 'live', false, 'forwardingVerified', false, 'released', false);
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  context := admin_private.commercial_setup_questionnaire_context_v1(customer, p_payload ->> 'reference');
  IF context ->> 'status' IS DISTINCT FROM 'ready' OR (context ->> 'customerId')::uuid IS DISTINCT FROM customer THEN
    RETURN pg_catalog.jsonb_build_object('status', 'forbidden', 'live', false, 'forwardingVerified', false, 'released', false);
  END IF;
  fingerprint := md5(pg_catalog.jsonb_build_object(
    'operation', 'save_connection',
    'customer', customer,
    'reference', p_payload ->> 'reference',
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer,
    'telephone', p_payload ->> 'businessTelephone',
    'slug', p_payload ->> 'catalogueSlug',
    'service', p_payload ->> 'serviceName',
    'carrier', p_payload ->> 'carrierName'
  )::text);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text, 0));
  SELECT * INTO prior FROM admin_private.customer_commercial_command_receipts WHERE request_id = p_request;
  IF prior.request_id IS NOT NULL THEN
    IF prior.customer_id IS DISTINCT FROM customer OR prior.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN pg_catalog.jsonb_build_object('status', 'conflict', 'live', false, 'forwardingVerified', false, 'released', false);
    END IF;
    RETURN prior.response;
  END IF;
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = (context ->> 'subscriptionId')::uuid FOR UPDATE;
  IF sub.id IS NULL OR sub.customer_id IS DISTINCT FROM customer THEN
    outcome := pg_catalog.jsonb_build_object('status', 'forbidden', 'live', false, 'forwardingVerified', false, 'released', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  telephone := nullif(pg_catalog.btrim(p_payload ->> 'businessTelephone'), '');
  IF telephone IS NULL OR telephone !~ '^\+[1-9][0-9]{7,14}$' THEN
    outcome := pg_catalog.jsonb_build_object('status', 'invalid', 'field', 'businessTelephone', 'live', false, 'forwardingVerified', false, 'released', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT config.version INTO current_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id
    AND config.location_id = chosen_location
    AND config.business_id = sub.business_id
    AND config.customer_id = customer
  ORDER BY config.version DESC
  LIMIT 1;
  IF current_version IS NULL OR current_version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer THEN
    outcome := pg_catalog.jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false, 'forwardingVerified', false, 'released', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO provision
  FROM public.service_provisions provision_row
  WHERE provision_row.location_id = chosen_location AND provision_row.business_id = sub.business_id
  FOR UPDATE;
  SELECT * INTO allocation
  FROM admin_private.commercial_location_allocations alloc_row
  WHERE alloc_row.subscription_id = sub.id
    AND alloc_row.location_id = chosen_location
    AND alloc_row.configuration_version = current_version
  ORDER BY alloc_row.version DESC
  LIMIT 1;
  SELECT * INTO instruction
  FROM admin_private.commercial_forwarding_instructions instr_row
  WHERE instr_row.subscription_id = sub.id
    AND instr_row.location_id = chosen_location
    AND instr_row.configuration_version = current_version
  ORDER BY instr_row.version DESC
  LIMIT 1;
  IF provision.live_at IS NOT NULL OR provision.state = 'LIVE' OR allocation.id IS NULL
    OR telephone IS NOT DISTINCT FROM allocation.e164
    OR NOT EXISTS (
      SELECT 1 FROM public.product_entitlements entitlement
      WHERE entitlement.id = allocation.entitlement_id
        AND entitlement.commercial_subscription_id = sub.id
        AND entitlement.location_id = chosen_location
        AND entitlement.component_code = 'TELLOYA'
        AND entitlement.state IN ('PENDING', 'ELIGIBLE')
    )
    OR NOT EXISTS (
      SELECT 1 FROM admin_private.current_receptionist_acceptance_v1(
        sub.id, chosen_location, current_version
      ) decision
      WHERE decision.decision = 'accepted'
    )
  THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'setup', 'live', false, 'forwardingVerified', false, 'released', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  chosen_slug := nullif(pg_catalog.btrim(p_payload ->> 'catalogueSlug'), '');
  chosen_service := nullif(pg_catalog.btrim(p_payload ->> 'serviceName'), '');
  IF chosen_slug IS NOT NULL THEN
    SELECT evidence.line_type, evidence.carrier_name, evidence.service_name,
           replace(evidence.activation_template, '{number}', allocation.e164), evidence.restoration_text
      INTO line_type, carrier, chosen_service, activation_text, restoration_text
    FROM admin_private.connection_service_evidence_v1() evidence
    WHERE evidence.catalogue_slug = chosen_slug
      AND evidence.service_name = chosen_service;
    IF activation_text IS NULL THEN
      outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'assistance', 'live', false, 'forwardingVerified', false, 'released', false);
      INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
      VALUES (p_request, customer, fingerprint, outcome);
      RETURN outcome;
    END IF;
    evidence_basis := 'catalogue';
    instruction_text := activation_text || E'\n\n' || restoration_text
      || E'\n\nForward unanswered calls to ' || allocation.e164 || '.';
  ELSE
    carrier := nullif(pg_catalog.btrim(p_payload ->> 'carrierName'), '');
    IF carrier IS NULL OR char_length(carrier) > 80 OR lower(carrier) = 'other' THEN
      outcome := pg_catalog.jsonb_build_object('status', 'invalid', 'field', 'carrierName', 'live', false, 'forwardingVerified', false, 'released', false);
      INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
      VALUES (p_request, customer, fingerprint, outcome);
      RETURN outcome;
    END IF;
    line_type := 'voip';
    evidence_basis := 'guide';
    chosen_slug := NULL;
    chosen_service := NULL;
    restoration_text := 'Keep the original settings and restore them with your provider. This page does not include dial codes.';
    instruction_text := 'Follow the published ' || carrier
      || ' guide. Keep the original settings and restore them yourself. The answering number is not included until a safe connection test is available.';
  END IF;
  IF pg_catalog.strpos(CASE WHEN evidence_basis = 'guide' THEN instruction_text ELSE '' END, allocation.e164) > 0 THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'setup', 'live', false, 'forwardingVerified', false, 'released', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF char_length(instruction_text) < 160 THEN
    instruction_text := instruction_text || ' Keep the original settings and restore them before you rely on this connection. This record does not prove that forwarding is working.';
  END IF;
  IF allocation.onboarding_request_id IS NULL AND instruction.onboarding_request_id IS NULL THEN
    outcome := pg_catalog.jsonb_build_object('status', 'denied', 'reason', 'setup', 'live', false, 'forwardingVerified', false, 'released', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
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
    sub.id, sub.customer_id, sub.business_id, coalesce(instruction.onboarding_request_id, allocation.onboarding_request_id),
    chosen_location, allocation.entitlement_id, allocation.id, allocation.version,
    current_version, allocation.preference_version, next_version,
    allocation.e164, coalesce(instruction.forwarding_mode, 'UNANSWERED'), true, carrier, telephone,
    instruction_text, coalesce(instruction.instruction_revision, 'customer-connection'), 'SHARED', pg_catalog.now(),
    'OPERATOR_ATTESTED',
    'The customer recorded the business number and provider. This does not verify forwarding or by itself release the answering number.',
    customer, p_request
  );
  INSERT INTO admin_private.commercial_connection_preparations(
    subscription_id, location_id, instruction_version, provider, line_type, business_e164, revert_recorded,
    evidence_basis, catalogue_slug, service_name, restoration_text
  ) VALUES (
    sub.id, chosen_location, next_version,
    coalesce((
      SELECT CASE WHEN config.telephony = 'custom' THEN 'custom' ELSE 'unconfirmed' END
      FROM admin_private.commercial_telephone_provider_configurations config
      WHERE config.e164 = allocation.e164
        AND config.environment = 'dev'
        AND config.status = 'current'
        AND config.revoked_at IS NULL
      ORDER BY config.approved_at DESC
      LIMIT 1
    ), 'unconfirmed'),
    line_type, telephone, true,
    evidence_basis, chosen_slug, chosen_service, restoration_text
  );
  admission_reason := admin_private.commercial_connection_sync_readiness_v1(sub.id, chosen_location, customer);
  IF admission_reason IS NULL THEN
    SELECT * INTO existing
    FROM admin_private.commercial_connection_test_releases release
    WHERE release.subscription_id = sub.id
      AND release.location_id = chosen_location
      AND release.configuration_version = current_version
      AND release.allocation_version = allocation.version
      AND release.instruction_version = next_version;
    IF existing.id IS NULL THEN
      INSERT INTO admin_private.commercial_connection_test_releases (
        subscription_id, customer_id, business_id, location_id, configuration_version,
        allocation_id, allocation_version, instruction_id, instruction_version, e164, released_by, request_id
      )
      SELECT sub.id, sub.customer_id, sub.business_id, chosen_location, current_version,
        allocation.id, allocation.version, instr_row.id, instr_row.version, allocation.e164, customer, p_request
      FROM admin_private.commercial_forwarding_instructions instr_row
      WHERE instr_row.subscription_id = sub.id
        AND instr_row.location_id = chosen_location
        AND instr_row.version = next_version;
    END IF;
    released := true;
    admission_reason := NULL;
  END IF;
  outcome := pg_catalog.jsonb_build_object(
    'status', 'ok',
    'released', released,
    'dependency', admission_reason,
    'instructionVersion', next_version,
    'live', false,
    'forwardingVerified', false
  );
  INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
  VALUES (p_request, customer, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.admin_commercial_save_connection_preparation_v1(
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
  evidence_basis text;
  chosen_slug text;
  chosen_service text;
  declared_line text;
  evidence_carrier text;
  released jsonb;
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
  IF p_payload -> 'draftVersion' IS NULL OR jsonb_typeof(p_payload -> 'draftVersion') = 'null' THEN
    expected_version := NULL;
  ELSIF jsonb_typeof(p_payload -> 'draftVersion') = 'number'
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
    OR (
      mode IS DISTINCT FROM 'draft'
      AND mode IS DISTINCT FROM 'record'
      AND mode IS DISTINCT FROM 'share'
    )
    OR location_text IS NULL
    OR location_text !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR config_text IS NULL
    OR config_text !~ '^[1-9][0-9]{0,8}$'
    OR (
      mode IN ('draft', 'record', 'share')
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
  IF mode = 'share' AND (
    carrier IS NULL
    OR telephone IS NULL
    OR line_type IS NULL
    OR line_type NOT IN ('landline', 'mobile', 'voip')
    OR coalesce(activation_text, '') ~* 'do not enable'
    OR coalesce(restoration_text, '') ~* 'do not enable'
  ) THEN
    RETURN jsonb_build_object('status', 'invalid', 'live', false, 'forwardingVerified', false);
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
    'planStanding', CASE WHEN mode = 'record' THEN p_payload ->> 'planStanding' ELSE NULL END,
    'evidenceBasis', CASE WHEN mode = 'record' THEN p_payload ->> 'evidenceBasis' ELSE NULL END,
    'catalogueSlug', CASE WHEN mode = 'record' THEN p_payload ->> 'catalogueSlug' ELSE NULL END,
    'serviceName', CASE WHEN mode = 'record' THEN p_payload ->> 'serviceName' ELSE NULL END,
    'send', CASE WHEN p_payload ->> 'send' = 'true' THEN true ELSE false END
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
  IF p_payload ->> 'send' = 'true' THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'operation', 'live', false, 'forwardingVerified', false);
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
      FROM admin_private.current_receptionist_acceptance_v1(
        sub.id, chosen_location, current_version
      ) decision
      WHERE decision.decision = 'accepted'
    )
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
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
  IF mode = 'share' THEN
    chosen_service := nullif(pg_catalog.btrim(p_payload ->> 'serviceName'), '');
    chosen_slug := nullif(pg_catalog.btrim(p_payload ->> 'catalogueSlug'), '');
    IF chosen_slug IS NOT NULL AND chosen_slug !~ '^[a-z0-9-]{1,40}$' THEN
      chosen_slug := NULL;
    END IF;
    IF chosen_service IS NOT NULL AND char_length(chosen_service) > 80 THEN
      outcome := jsonb_build_object('status', 'invalid', 'field', 'serviceName', 'live', false, 'forwardingVerified', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    instruction_text := 'Follow the published ' || carrier
      || CASE WHEN chosen_service IS NULL THEN '' ELSE ' ' || chosen_service END
      || ' guide. Keep the original settings and restore them yourself. Do not change call forwarding until Telloya confirms the connection is ready.';
    restoration_text := 'Keep the original settings and restore them yourself.';
    IF pg_catalog.strpos(instruction_text, allocation.e164) > 0
      OR instruction_text ~* 'forward unanswered calls'
      OR instruction_text ~* 'do not enable'
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup', 'live', false, 'forwardingVerified', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    attestation := 'The connection guide was shared in the customer portal. The answering number was not included. This does not verify forwarding or release the number.';
    evidence_basis := 'guide';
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
      subscription_id, location_id, instruction_version, provider, line_type, business_e164, revert_recorded,
      evidence_basis, catalogue_slug, service_name, restoration_text
    ) VALUES (
      sub.id, chosen_location, next_version, 'twilio', line_type, telephone, true,
      'guide', chosen_slug, chosen_service, restoration_text
    );
    DELETE FROM admin_private.commercial_connection_preparation_drafts
    WHERE subscription_id = sub.id
      AND location_id = chosen_location
      AND configuration_version = current_version;
    outcome := jsonb_build_object(
      'status', 'ok', 'mode', 'share', 'instructionVersion', next_version,
      'released', false, 'live', false, 'forwardingVerified', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF mode = 'record' AND p_payload ->> 'evidenceBasis' = 'catalogue' THEN
    IF p_payload -> 'accountAttested' IS DISTINCT FROM 'true'::jsonb THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'attestation', 'live', false, 'forwardingVerified', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    evidence_basis := 'catalogue';
    chosen_slug := nullif(pg_catalog.btrim(p_payload ->> 'catalogueSlug'), '');
    chosen_service := nullif(pg_catalog.btrim(p_payload ->> 'serviceName'), '');
    declared_line := line_type;
    SELECT evidence.line_type, replace(evidence.activation_template, '{number}', allocation.e164), evidence.restoration_text, evidence.carrier_name
      INTO line_type, activation_text, restoration_text, evidence_carrier
    FROM admin_private.connection_service_evidence_v1() evidence
    WHERE evidence.catalogue_slug = chosen_slug
      AND evidence.service_name = chosen_service;
    IF allocation.id IS NULL OR activation_text IS NULL OR restoration_text IS NULL OR line_type IS NULL THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'assistance', 'live', false, 'forwardingVerified', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF declared_line IS DISTINCT FROM line_type THEN
      outcome := jsonb_build_object('status', 'invalid', 'field', 'lineType', 'reason', 'mismatch', 'live', false, 'forwardingVerified', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF carrier IS DISTINCT FROM evidence_carrier THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'carrier', 'live', false, 'forwardingVerified', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    attestation := 'The operator attested the current ' || carrier || ' ' || chosen_service
      || ' service. This does not verify forwarding or release the number.';
  ELSIF mode = 'record' AND coalesce(p_payload ->> 'evidenceBasis', 'assisted') = 'assisted' THEN
    evidence_basis := 'assisted';
    chosen_slug := NULL;
    chosen_service := NULL;
    attestation := 'The operator recorded assisted connection notes for ' || carrier
      || '. This does not verify forwarding or release the number.';
  ELSE
    outcome := jsonb_build_object('status', 'denied', 'reason', 'operation', 'live', false, 'forwardingVerified', false);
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
    subscription_id, location_id, instruction_version, provider, line_type, business_e164, revert_recorded,
    evidence_basis, catalogue_slug, service_name, restoration_text
  ) VALUES (
    sub.id, chosen_location, next_version, 'twilio', line_type, telephone, true,
    evidence_basis, chosen_slug, chosen_service, restoration_text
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

CREATE OR REPLACE FUNCTION admin_private.customer_portal_forwarding_confirmation_standard_v1(
  p_token_hash text,
  p_request uuid,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  fingerprint text;
  prior admin_private.customer_commercial_command_receipts;
  context jsonb;
  sub public.commercial_subscriptions;
  chosen_location uuid;
  current_version integer;
  provision public.service_provisions;
  allocation admin_private.commercial_location_allocations;
  instruction admin_private.commercial_forwarding_instructions;
  release admin_private.commercial_connection_test_releases;
  verification_row admin_private.commercial_connection_verifications;
  operation text;
  latest text;
  outcome jsonb;
BEGIN
  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN NULL;
  END IF;
  customer := (sess ->> 'customerId')::uuid;
  operation := p_payload ->> 'operation';
  IF p_request IS NULL OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 4000
    OR operation NOT IN ('confirm', 'withdraw')
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
    OR (
      (p_payload -> 'guideConfirmation') IS DISTINCT FROM 'true'::jsonb
      AND (p_payload ->> 'releaseId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    )
    OR (
      (p_payload -> 'guideConfirmation') = 'true'::jsonb
      AND p_payload ? 'releaseId'
      AND jsonb_typeof(p_payload -> 'releaseId') IS DISTINCT FROM 'null'
    )
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  fingerprint := md5(jsonb_build_object(
    'operation', operation,
    'reference', p_payload ->> 'reference',
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer,
    'releaseId', CASE WHEN p_payload -> 'guideConfirmation' = 'true'::jsonb THEN NULL ELSE p_payload ->> 'releaseId' END,
    'guideConfirmation', p_payload -> 'guideConfirmation' = 'true'::jsonb
  )::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request::text, 0));
  SELECT * INTO prior FROM admin_private.customer_commercial_command_receipts WHERE request_id = p_request;
  IF prior.request_id IS NOT NULL THEN
    IF prior.customer_id IS DISTINCT FROM customer OR prior.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
    END IF;
    RETURN prior.response;
  END IF;
  context := admin_private.commercial_setup_questionnaire_context_v1(customer, p_payload ->> 'reference');
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    outcome := jsonb_build_object('status', coalesce(context ->> 'status', 'unavailable'), 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF (context ->> 'customerId')::uuid IS DISTINCT FROM customer THEN
    outcome := jsonb_build_object('status', 'forbidden', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('connection:' || (context ->> 'subscriptionId'), 0));
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = (context ->> 'subscriptionId')::uuid FOR UPDATE;
  IF sub.state IS DISTINCT FROM 'ACTIVE'
    OR sub.current_period_end IS NULL
    OR sub.current_period_end <= pg_catalog.now()
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'payment', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT cfg_row.version INTO current_version
  FROM admin_private.commercial_location_configurations cfg_row
  WHERE cfg_row.subscription_id = sub.id
    AND cfg_row.location_id = chosen_location
    AND cfg_row.customer_id = customer
    AND cfg_row.business_id = sub.business_id
  ORDER BY cfg_row.version DESC
  LIMIT 1;
  IF current_version IS NULL OR current_version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO provision
  FROM public.service_provisions provision_row
  WHERE provision_row.location_id = chosen_location
    AND provision_row.business_id = sub.business_id
  FOR UPDATE;
  SELECT * INTO allocation
  FROM admin_private.commercial_location_allocations alloc_row
  WHERE alloc_row.subscription_id = sub.id
    AND alloc_row.location_id = chosen_location
    AND alloc_row.configuration_version = current_version
  ORDER BY alloc_row.version DESC
  LIMIT 1;
  SELECT * INTO instruction
  FROM admin_private.commercial_forwarding_instructions instr_row
  WHERE instr_row.subscription_id = sub.id
    AND instr_row.location_id = chosen_location
    AND instr_row.configuration_version = current_version
    AND instr_row.status = 'SHARED'
  ORDER BY instr_row.version DESC
  LIMIT 1;
  IF p_payload -> 'guideConfirmation' = 'true'::jsonb THEN
    IF EXISTS (
      SELECT 1
      FROM admin_private.commercial_connection_verifications verification
      WHERE verification.subscription_id = sub.id
        AND verification.location_id = chosen_location
        AND verification.configuration_version = current_version
        AND verification.status = 'forwarding_confirmed'
    ) THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'forwarding_recorded', 'live', false, 'forwardingVerified', false);
      INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
      VALUES (p_request, customer, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF provision.live_at IS NOT NULL
      OR provision.state = 'LIVE'
      OR instruction.id IS NULL
      OR allocation.id IS NULL
      OR pg_catalog.strpos(instruction.instruction_text, allocation.e164) > 0
      OR NOT EXISTS (
        SELECT 1
        FROM admin_private.commercial_connection_preparations preparation
        WHERE preparation.subscription_id = sub.id
          AND preparation.location_id = chosen_location
          AND preparation.instruction_version = instruction.version
          AND preparation.evidence_basis = 'guide'
          AND preparation.business_e164 = instruction.customer_telephone
      )
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'not_released', 'live', false, 'forwardingVerified', false);
      INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
      VALUES (p_request, customer, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF operation = 'confirm' AND (
      jsonb_typeof(p_payload -> 'originalSettingsKept') IS DISTINCT FROM 'boolean'
      OR p_payload -> 'originalSettingsKept' IS DISTINCT FROM 'true'::jsonb
      OR jsonb_typeof(p_payload -> 'restorationKnown') IS DISTINCT FROM 'boolean'
      OR p_payload -> 'restorationKnown' IS DISTINCT FROM 'true'::jsonb
    ) THEN
      outcome := jsonb_build_object('status', 'invalid', 'reason', 'confirmation', 'live', false, 'forwardingVerified', false);
      INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
      VALUES (p_request, customer, fingerprint, outcome);
      RETURN outcome;
    END IF;
    SELECT event.operation INTO latest
    FROM admin_private.commercial_connection_events event
    WHERE event.subscription_id = sub.id
      AND event.location_id = chosen_location
      AND event.release_id IS NULL
      AND event.instruction_version = instruction.version
      AND event.operation IN ('acknowledge_guide', 'withdraw_guide')
    ORDER BY event.id DESC
    LIMIT 1;
    IF operation = 'confirm' AND latest = 'acknowledge_guide' THEN
      outcome := jsonb_build_object('status', 'ok', 'alreadyRecorded', true, 'verificationStatus', 'guide_acknowledged', 'forwardingVerified', false, 'live', false);
      INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
      VALUES (p_request, customer, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF operation = 'withdraw' AND latest IS DISTINCT FROM 'acknowledge_guide' THEN
      outcome := jsonb_build_object('status', 'ok', 'alreadyRecorded', true, 'verificationStatus', 'guide_withdrawn', 'forwardingVerified', false, 'live', false);
      INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
      VALUES (p_request, customer, fingerprint, outcome);
      RETURN outcome;
    END IF;
    INSERT INTO admin_private.commercial_connection_events (
      subscription_id, location_id, actor_id, request_id, operation, configuration_version,
      instruction_version, allocation_version, release_id
    ) VALUES (
      sub.id, chosen_location, customer, p_request,
      CASE WHEN operation = 'confirm' THEN 'acknowledge_guide' ELSE 'withdraw_guide' END,
      current_version, instruction.version, allocation.version, NULL
    );
    outcome := jsonb_build_object(
      'status', 'ok',
      'alreadyRecorded', false,
      'verificationStatus', CASE WHEN operation = 'confirm' THEN 'guide_acknowledged' ELSE 'guide_withdrawn' END,
      'forwardingVerified', false,
      'live', false
    );
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO release
  FROM admin_private.commercial_connection_test_releases release_row
  WHERE release_row.id = (p_payload ->> 'releaseId')::uuid
    AND release_row.subscription_id = sub.id
    AND release_row.location_id = chosen_location
    AND release_row.configuration_version = current_version
    AND release_row.allocation_id = allocation.id
    AND release_row.allocation_version = allocation.version
    AND release_row.instruction_id = instruction.id
    AND release_row.instruction_version = instruction.version
    AND release_row.e164 = allocation.e164
    AND release_row.e164 = instruction.e164;
  IF provision.entitlement_id IS NULL
    OR provision.live_at IS NOT NULL
    OR provision.state = 'LIVE'
    OR provision.state IS DISTINCT FROM 'READY_FOR_PROVIDER_VERIFICATION'
    OR allocation.id IS NULL
    OR instruction.id IS NULL
    OR release.id IS NULL
    OR NOT EXISTS (
      SELECT 1 FROM public.product_entitlements entitlement
      WHERE entitlement.id = provision.entitlement_id
        AND entitlement.commercial_subscription_id = sub.id
        AND entitlement.state IN ('PENDING', 'ELIGIBLE')
        AND entitlement.component_code = 'TELLOYA'
    )
    OR NOT EXISTS (
      SELECT 1 FROM admin_private.current_receptionist_acceptance_v1(
        sub.id, chosen_location, current_version
      ) decision
      WHERE decision.decision = 'accepted'
    )
    OR admin_private.current_receptionist_qa_passed_v1(
      sub.id, chosen_location, current_version
    ) IS DISTINCT FROM true
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'not_released', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF operation = 'confirm' AND (
    jsonb_typeof(p_payload -> 'originalSettingsKept') IS DISTINCT FROM 'boolean'
    OR p_payload -> 'originalSettingsKept' IS DISTINCT FROM 'true'::jsonb
    OR jsonb_typeof(p_payload -> 'restorationKnown') IS DISTINCT FROM 'boolean'
    OR p_payload -> 'restorationKnown' IS DISTINCT FROM 'true'::jsonb
  ) THEN
    outcome := jsonb_build_object('status', 'invalid', 'reason', 'confirmation', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT event.operation INTO latest
  FROM admin_private.commercial_connection_events event
  WHERE event.subscription_id = sub.id
    AND event.location_id = chosen_location
    AND event.release_id = release.id
    AND event.operation IN ('confirm_forwarding', 'withdraw_forwarding')
  ORDER BY event.id DESC
  LIMIT 1;
  SELECT * INTO verification_row
  FROM admin_private.commercial_connection_verifications verification
  WHERE verification.subscription_id = sub.id
    AND verification.location_id = chosen_location
    AND verification.configuration_version = current_version
  FOR UPDATE;
  IF operation = 'confirm' AND latest = 'confirm_forwarding' AND verification_row.status = 'forwarding_confirmed' THEN
    outcome := jsonb_build_object('status', 'ok', 'alreadyRecorded', true, 'verificationStatus', 'forwarding_confirmed', 'forwardingVerified', false, 'live', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF operation = 'withdraw' AND (latest IS DISTINCT FROM 'confirm_forwarding' OR verification_row.status IS DISTINCT FROM 'forwarding_confirmed') THEN
    outcome := jsonb_build_object('status', 'ok', 'alreadyRecorded', true, 'verificationStatus', coalesce(verification_row.status, 'pending'), 'forwardingVerified', false, 'live', false);
    INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
    VALUES (p_request, customer, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF verification_row.id IS NULL THEN
    INSERT INTO admin_private.commercial_connection_verifications (
      subscription_id, customer_id, business_id, location_id, configuration_version, status, forwarding_confirmed_at
    ) VALUES (
      sub.id, customer, sub.business_id, chosen_location, current_version,
      CASE WHEN operation = 'confirm' THEN 'forwarding_confirmed' ELSE 'withdrawn' END,
      pg_catalog.now()
    ) RETURNING * INTO verification_row;
  ELSE
    UPDATE admin_private.commercial_connection_verifications verification
    SET status = CASE WHEN operation = 'confirm' THEN 'forwarding_confirmed' ELSE 'withdrawn' END,
        forwarding_confirmed_at = CASE
          WHEN operation = 'confirm' THEN pg_catalog.now()
          ELSE verification.forwarding_confirmed_at
        END,
        failure_reason = NULL,
        provider_call_ref = NULL,
        record_version = verification.record_version + 1,
        updated_at = pg_catalog.now()
    WHERE verification.id = verification_row.id
    RETURNING * INTO verification_row;
  END IF;
  INSERT INTO admin_private.commercial_connection_events (
    subscription_id, location_id, actor_id, request_id, operation, configuration_version,
    instruction_version, allocation_version, release_id
  ) VALUES (
    sub.id, chosen_location, customer, p_request,
    CASE WHEN operation = 'confirm' THEN 'confirm_forwarding' ELSE 'withdraw_forwarding' END,
    current_version, instruction.version, allocation.version, release.id
  );
  outcome := jsonb_build_object(
    'status', 'ok',
    'alreadyRecorded', false,
    'verificationStatus', verification_row.status,
    'forwardingVerified', false,
    'live', false
  );
  INSERT INTO admin_private.customer_commercial_command_receipts(request_id, customer_id, fingerprint, response)
  VALUES (p_request, customer, fingerprint, outcome);
  RETURN outcome;
END;
$$;

CREATE OR REPLACE FUNCTION admin_private.commercial_forwarding_projection_standard_v1(p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  result jsonb;
  notice text := 'Do not enable call forwarding yet. Your receptionist is still being prepared and tested. We will tell you when it is ready for the final connection.';
BEGIN
  WITH rows AS (
    SELECT location.id AS location_id,
           coalesce(nullif(btrim(location.location_name), ''), 'Selected location') AS location_name,
           alloc.id AS allocation_id,
           alloc.version AS allocation_version,
           alloc.e164 AS allocation_e164,
           config.version AS configuration_version,
           config.agent_ref,
           pref.version AS preference_version,
           provision.record_version AS provision_version,
           provision.provider_binding_ref,
           provision.state AS provision_state,
           provision.forwarding_instructed_at,
           instruction.id AS instruction_id,
           instruction.version AS instruction_version,
           instruction.allocation_id AS instruction_allocation_id,
           instruction.e164 AS instruction_e164,
           instruction.forwarding_mode,
           instruction.carrier_known,
           instruction.carrier_name,
           instruction.customer_telephone,
           instruction.instruction_text,
           instruction.instruction_revision,
           instruction.status AS instruction_status,
           instruction.shared_at,
           instruction.attestation,
           (
             instruction.instruction_text ~ '^Follow the published [[:alnum:]][[:alnum:] ]{0,120}guide\. Keep the original settings and restore them yourself\. '
             AND instruction.instruction_text !~ '[+][1-9][0-9]{7,14}'
           ) AS guide_text,
           (
             coalesce(instruction.instruction_text, '') ~ '[+][1-9][0-9]{7,14}'
             AND replace(coalesce(instruction.instruction_text, ''), instruction.e164, '') ~ '[+][1-9][0-9]{7,14}'
           ) AS hidden_number,
           (current_release.release_id IS NOT NULL) AS number_released,
           coalesce(confirmation.confirmed, false) AS forwarding_confirmed,
           CASE
             WHEN instruction.id IS NULL THEN 'needed'
             WHEN alloc.id IS NULL
               OR instruction.allocation_id IS DISTINCT FROM alloc.id
               OR provision.provider_binding_ref IS DISTINCT FROM ('alloc:' || alloc.id::text)
               OR pref.id IS NULL
               OR config.id IS NULL
               OR instruction.preference_version IS DISTINCT FROM pref.version
               OR instruction.configuration_version IS DISTINCT FROM config.version
               OR (
                 instruction.status = 'SHARED'
                 AND (
                   provision.forwarding_instructed_at IS NULL
                   OR provision.state NOT IN (
                     'TEST_REQUIRED',
                     'AWAITING_CONFIRMATION',
                     'READY_FOR_PROVIDER_VERIFICATION',
                     'LIVE',
                     'SUSPENDED',
                     'ENDED'
                   )
                 )
               )
               OR (
                 instruction.status = 'DRAFT'
                 AND (
                   provision.forwarding_instructed_at IS NOT NULL
                   OR provision.state IS DISTINCT FROM 'FORWARDING_REQUIRED'
                 )
               )
               THEN 'review'
             WHEN instruction.status = 'SHARED' THEN 'shared'
             ELSE 'draft'
           END AS status
    FROM public.commercial_subscriptions sub
    JOIN public.onboarding_requests request
      ON request.commercial_subscription_id = sub.id
     AND request.customer_id = sub.customer_id
     AND request.business_id = sub.business_id
    JOIN admin_private.onboarding_request_locations selected
      ON selected.onboarding_request_id = request.id
    JOIN public.locations location
      ON location.id = selected.location_id
     AND location.business_id = sub.business_id
    LEFT JOIN public.product_entitlements entitlement
      ON entitlement.location_id = location.id
     AND entitlement.business_id = sub.business_id
     AND entitlement.commercial_subscription_id = sub.id
     AND entitlement.component_code = 'TELLOYA'
     AND entitlement.state IN ('PENDING', 'ELIGIBLE')
    LEFT JOIN public.service_provisions provision
      ON provision.entitlement_id = entitlement.id
     AND provision.location_id = location.id
     AND provision.business_id = sub.business_id
    LEFT JOIN admin_private.commercial_location_preferences pref
      ON pref.subscription_id = sub.id
     AND pref.location_id = location.id
     AND pref.customer_id = sub.customer_id
     AND pref.business_id = sub.business_id
     AND pref.status = 'CONFIRMED'
     AND pref.version = (
       SELECT max(latest.version)
       FROM admin_private.commercial_location_preferences latest
       WHERE latest.subscription_id = pref.subscription_id
         AND latest.location_id = pref.location_id
     )
    LEFT JOIN admin_private.commercial_location_configurations config
      ON config.subscription_id = sub.id
     AND config.location_id = location.id
     AND config.customer_id = sub.customer_id
     AND config.business_id = sub.business_id
     AND config.version = (
       SELECT max(latest.version)
       FROM admin_private.commercial_location_configurations latest
       WHERE latest.subscription_id = config.subscription_id
         AND latest.location_id = config.location_id
     )
    LEFT JOIN admin_private.commercial_location_allocations alloc
      ON alloc.subscription_id = sub.id
     AND alloc.location_id = location.id
     AND alloc.customer_id = sub.customer_id
     AND alloc.business_id = sub.business_id
     AND alloc.version = (
       SELECT max(latest.version)
       FROM admin_private.commercial_location_allocations latest
       WHERE latest.subscription_id = alloc.subscription_id
         AND latest.location_id = alloc.location_id
     )
    LEFT JOIN admin_private.commercial_forwarding_instructions instruction
      ON instruction.subscription_id = sub.id
     AND instruction.location_id = location.id
     AND instruction.customer_id = sub.customer_id
     AND instruction.business_id = sub.business_id
     AND instruction.version = (
       SELECT max(latest.version)
       FROM admin_private.commercial_forwarding_instructions latest
       WHERE latest.subscription_id = instruction.subscription_id
         AND latest.location_id = instruction.location_id
     )
    LEFT JOIN LATERAL (
      SELECT release_row.id AS release_id
      FROM admin_private.commercial_connection_test_releases release_row
      WHERE release_row.subscription_id = sub.id
        AND release_row.location_id = location.id
        AND release_row.configuration_version = config.version
        AND release_row.allocation_id = alloc.id
        AND release_row.allocation_version = alloc.version
        AND release_row.instruction_id = instruction.id
        AND release_row.instruction_version = instruction.version
        AND release_row.e164 = alloc.e164
        AND release_row.e164 = instruction.e164
        AND alloc.entitlement_id = entitlement.id
        AND sub.state = 'ACTIVE'
        AND sub.current_period_end > pg_catalog.now()
        AND provision.live_at IS NULL
        AND provision.state IS DISTINCT FROM 'LIVE'
        AND EXISTS (
          SELECT 1
          FROM admin_private.current_receptionist_acceptance_v1(
            sub.id, location.id, config.version
          ) acceptance
          WHERE acceptance.decision = 'accepted'
        )
        AND EXISTS (
          SELECT 1
          FROM admin_private.commercial_connection_test_readiness ready
          WHERE ready.subscription_id = sub.id
            AND ready.location_id = location.id
            AND ready.configuration_version = config.version
            AND ready.allocation_id = alloc.id
            AND ready.allocation_version = alloc.version
            AND ready.instruction_version = instruction.version
            AND ready.entitlement_id = entitlement.id
            AND ready.revoked_at IS NULL
            AND ready.expires_at > pg_catalog.now()
            AND EXISTS (
              SELECT 1
              FROM admin_private.commercial_telephone_provider_configurations config_row
              WHERE config_row.e164 = alloc.e164
                AND config_row.status = 'current'
                AND config_row.revoked_at IS NULL
                AND config_row.unexpected_calls_isolated
            )
            AND EXISTS (
              SELECT 1
              FROM admin_private.telloya_controlled_test_lines line
              WHERE line.subscription_id = sub.id
                AND line.location_id = location.id
                AND line.e164 = instruction.customer_telephone
                AND line.e164 IS DISTINCT FROM alloc.e164
                AND line.revoked_at IS NULL
            )
        )
        AND admin_private.current_receptionist_qa_passed_v1(
          sub.id, location.id, config.version
        )
      ORDER BY release_row.created_at DESC
      LIMIT 1
    ) current_release ON true
    LEFT JOIN LATERAL (
      SELECT event.operation = 'confirm_forwarding' AS confirmed
      FROM admin_private.commercial_connection_events event
      WHERE current_release.release_id IS NOT NULL
        AND event.subscription_id = sub.id
        AND event.location_id = location.id
        AND event.release_id = current_release.release_id
        AND event.configuration_version = config.version
        AND event.instruction_version = instruction.version
        AND event.allocation_version = alloc.version
        AND event.operation IN ('confirm_forwarding', 'withdraw_forwarding')
      ORDER BY event.id DESC
      LIMIT 1
    ) confirmation ON true
    WHERE sub.id = p_subscription
  )
  SELECT jsonb_build_object(
    'sharedCount', count(*) FILTER (WHERE status = 'shared'),
    'reviewCount', count(*) FILTER (WHERE status = 'review'),
    'draftCount', count(*) FILTER (WHERE status = 'draft'),
    'locationCount', count(*),
    'complete', count(*) > 0 AND count(*) FILTER (WHERE status = 'shared') = count(*),
    'admin', jsonb_build_object(
      'sharedCount', count(*) FILTER (WHERE status = 'shared'),
      'reviewCount', count(*) FILTER (WHERE status = 'review'),
      'draftCount', count(*) FILTER (WHERE status = 'draft'),
      'locationCount', count(*),
      'locations', coalesce(jsonb_agg(jsonb_build_object(
        'locationId', location_id,
        'locationName', location_name,
        'status', status,
        'instructionVersion', coalesce(instruction_version, 0),
        'allocationId', allocation_id,
        'allocationVersion', coalesce(allocation_version, 0),
        'configurationVersion', coalesce(configuration_version, 0),
        'preferenceVersion', coalesce(preference_version, 0),
        'provisionVersion', coalesce(provision_version, 0),
        'agentRef', agent_ref,
        'e164', CASE WHEN allocation_id IS NULL THEN NULL ELSE allocation_e164 END,
        'forwardingMode', forwarding_mode,
        'carrierKnown', carrier_known,
        'carrierName', carrier_name,
        'customerTelephone', customer_telephone,
        'instructionText', instruction_text,
        'instructionRevision', instruction_revision,
        'attestation', attestation,
        'sharedAt', shared_at
      ) ORDER BY location_name, location_id), '[]'::jsonb)
    ),
    'customer', jsonb_build_object(
      'state', CASE
        WHEN count(*) > 0 AND count(*) FILTER (WHERE status = 'shared') = count(*) THEN 'shared'
        WHEN count(*) FILTER (WHERE status = 'review') > 0 THEN 'review'
        WHEN count(*) FILTER (WHERE status = 'shared') > 0 THEN 'partial'
        ELSE 'needed'
      END,
      'sharedCount', count(*) FILTER (WHERE status = 'shared'),
      'locationCount', count(*),
      'locations', coalesce(jsonb_agg(jsonb_build_object(
        'locationId', location_id,
        'locationName', location_name,
        'status', status,
        'e164', CASE WHEN status = 'shared' AND number_released THEN instruction_e164 ELSE NULL END,
        'forwardingMode', CASE WHEN status = 'shared' THEN forwarding_mode ELSE NULL END,
        'forwardingLabel', CASE
          WHEN status IS DISTINCT FROM 'shared' THEN NULL
          WHEN forwarding_mode = 'UNANSWERED' THEN 'Unanswered calls'
          WHEN forwarding_mode = 'BUSY' THEN 'Busy calls'
          WHEN forwarding_mode = 'UNREACHABLE' THEN 'Unreachable calls'
          WHEN forwarding_mode = 'UNANSWERED_BUSY_UNREACHABLE' THEN 'Unanswered, busy, and unreachable calls'
          ELSE NULL
        END,
        'carrierKnown', CASE WHEN status = 'shared' THEN carrier_known ELSE NULL END,
        'carrierName', CASE WHEN status = 'shared' AND carrier_known THEN carrier_name ELSE NULL END,
        'instruction', CASE
          WHEN status IS DISTINCT FROM 'shared' THEN NULL
          WHEN number_released AND NOT hidden_number THEN instruction_text
          WHEN guide_text THEN instruction_text
          ELSE NULL
        END,
        'instructionVersion', CASE WHEN status = 'shared' THEN instruction_version ELSE NULL END,
        'notice', CASE
          WHEN status = 'shared' THEN notice
          WHEN status = 'review' THEN 'Forwarding instructions for this location need to be checked again. Do not enable call forwarding.'
          ELSE 'Forwarding instructions are not available for this location yet. Do not enable call forwarding.'
        END,
        'connectionEvidence', CASE
          WHEN status IN ('review', 'draft') THEN 'waiting'
          WHEN status IS DISTINCT FROM 'shared' THEN 'none'
          WHEN number_released AND forwarding_confirmed THEN 'confirmed'
          WHEN number_released THEN 'released'
          WHEN guide_text THEN 'guide'
          ELSE 'waiting'
        END
      ) ORDER BY location_name, location_id), '[]'::jsonb)
    )
  )
  INTO result
  FROM rows;
  RETURN coalesce(result, jsonb_build_object(
    'sharedCount', 0, 'reviewCount', 0, 'draftCount', 0, 'locationCount', 0, 'complete', false,
    'admin', jsonb_build_object('sharedCount', 0, 'reviewCount', 0, 'draftCount', 0, 'locationCount', 0, 'locations', '[]'::jsonb),
    'customer', jsonb_build_object('state', 'needed', 'sharedCount', 0, 'locationCount', 0, 'locations', '[]'::jsonb)
  ));
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_commercial_receptionist_demonstration_v1(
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
AS $$
DECLARE
  s jsonb;
  actor uuid;
  fingerprint text;
  receipt admin_private.commercial_command_receipts;
  context jsonb;
  sub public.commercial_subscriptions;
  chosen_location uuid;
  current_version integer;
  expected_demo integer;
  operation text;
  v_arranged_for timestamptz;
  note_text text;
  demo admin_private.commercial_receptionist_demonstrations;
  provision public.service_provisions;
  passed boolean;
  outcome jsonb;
  changed boolean := false;
  notice text := 'none';
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 4000
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  operation := p_payload ->> 'operation';
  IF operation NOT IN ('arrange', 'complete', 'request_approval')
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
    OR (p_payload ->> 'demonstrationVersion') !~ '^[0-9]+$'
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  expected_demo := (p_payload ->> 'demonstrationVersion')::integer;
  IF p_payload ? 'staffNote' AND jsonb_typeof(p_payload -> 'staffNote') IS DISTINCT FROM 'string' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  note_text := nullif(pg_catalog.btrim(p_payload ->> 'staffNote'), '');
  IF note_text IS NOT NULL AND char_length(note_text) > 500 THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF operation = 'arrange' AND p_payload ? 'arrangedFor' AND p_payload ->> 'arrangedFor' IS NOT NULL THEN
    IF (p_payload ->> 'arrangedFor') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})?$' THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    v_arranged_for := (p_payload ->> 'arrangedFor')::timestamptz;
  END IF;
  fingerprint := md5(jsonb_build_object(
    'operation', operation,
    'subscription', p_subscription,
    'version', p_version,
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer,
    'demonstrationVersion', expected_demo,
    'arrangedFor', p_payload ->> 'arrangedFor',
    'staffNote', note_text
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
    outcome := jsonb_build_object('status', 'reauth_required');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('receptionist-review:' || p_subscription::text, 0));
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.record_version IS DISTINCT FROM p_version THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  context := admin_private.commercial_setup_admin_context_v1(p_subscription);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, context);
    RETURN context;
  END IF;
  SELECT * INTO provision
  FROM public.service_provisions provision_row
  WHERE provision_row.location_id = chosen_location
    AND provision_row.business_id = sub.business_id
  FOR UPDATE;
  SELECT config.version INTO current_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id
    AND config.location_id = chosen_location
    AND config.customer_id = sub.customer_id
    AND config.business_id = sub.business_id
  ORDER BY config.version DESC
  LIMIT 1;
  SELECT admin_private.current_receptionist_qa_passed_v1(
    sub.id, chosen_location, current_version
  ) INTO passed;
  IF provision.entitlement_id IS NULL
    OR current_version IS NULL
    OR current_version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer
    OR (
      provision.state IS DISTINCT FROM 'AWAITING_CONFIRMATION'
      AND NOT (
        operation = 'request_approval'
        AND provision.state = 'READY_FOR_PROVIDER_VERIFICATION'
        AND provision.live_at IS NULL
      )
    )
    OR passed IS DISTINCT FROM true
    OR NOT EXISTS (
      SELECT 1
      FROM public.product_entitlements entitlement
      WHERE entitlement.id = provision.entitlement_id
        AND entitlement.commercial_subscription_id = sub.id
        AND entitlement.business_id = sub.business_id
        AND entitlement.location_id = chosen_location
        AND entitlement.component_code = 'TELLOYA'
        AND entitlement.state IN ('PENDING', 'ELIGIBLE')
    )
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO demo
  FROM admin_private.commercial_receptionist_demonstrations recorded
  WHERE recorded.subscription_id = sub.id
    AND recorded.location_id = chosen_location
    AND recorded.configuration_version = current_version
  FOR UPDATE;
  IF coalesce(demo.record_version, 0) IS DISTINCT FROM expected_demo THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version', 'demonstrationVersion', coalesce(demo.record_version, 0));
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF operation = 'arrange' THEN
    IF demo.id IS NULL THEN
      INSERT INTO admin_private.commercial_receptionist_demonstrations (
        subscription_id, customer_id, business_id, location_id, configuration_version,
        status, arranged_for, staff_note
      ) VALUES (
        sub.id, sub.customer_id, sub.business_id, chosen_location, current_version,
        'arranged', v_arranged_for, note_text
      ) RETURNING * INTO demo;
      changed := true;
    ELSIF demo.status = 'arranged'
      AND (
        (p_payload ? 'arrangedFor' AND demo.arranged_for IS DISTINCT FROM v_arranged_for)
        OR (p_payload ? 'staffNote' AND demo.staff_note IS DISTINCT FROM note_text)
      )
    THEN
      UPDATE admin_private.commercial_receptionist_demonstrations recorded
      SET arranged_for = CASE WHEN p_payload ? 'arrangedFor' THEN v_arranged_for ELSE recorded.arranged_for END,
          staff_note = CASE WHEN p_payload ? 'staffNote' THEN note_text ELSE recorded.staff_note END,
          record_version = recorded.record_version + 1,
          updated_at = pg_catalog.now()
      WHERE recorded.id = demo.id
      RETURNING * INTO demo;
      changed := true;
    ELSIF demo.status NOT IN ('arranged', 'completed', 'approval_requested') THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
  ELSIF operation = 'complete' THEN
    IF demo.id IS NULL OR demo.status NOT IN ('arranged', 'completed', 'approval_requested') THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF demo.status = 'arranged' THEN
      UPDATE admin_private.commercial_receptionist_demonstrations recorded
      SET status = 'completed',
          completed_at = pg_catalog.now(),
          staff_note = CASE WHEN p_payload ? 'staffNote' AND note_text IS NOT NULL THEN note_text ELSE recorded.staff_note END,
          record_version = recorded.record_version + 1,
          updated_at = pg_catalog.now()
      WHERE recorded.id = demo.id
      RETURNING * INTO demo;
      changed := true;
    END IF;
  ELSE
    IF demo.id IS NULL OR demo.status NOT IN ('completed', 'approval_requested') THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    IF demo.status = 'completed' THEN
      IF provision.state IS DISTINCT FROM 'AWAITING_CONFIRMATION' THEN
        outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
        INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
        VALUES (p_request, actor, fingerprint, outcome);
        RETURN outcome;
      END IF;
      UPDATE admin_private.commercial_receptionist_demonstrations recorded
      SET status = 'approval_requested',
          record_version = recorded.record_version + 1,
          updated_at = pg_catalog.now()
      WHERE recorded.id = demo.id
      RETURNING * INTO demo;
      changed := true;
    END IF;
    notice := admin_private.queue_receptionist_review_notice_v1(demo.id, actor);
  END IF;
  IF changed THEN
    INSERT INTO admin_private.commercial_receptionist_review_events (
      subscription_id, location_id, actor_id, customer_id, request_id, operation, configuration_version
    ) VALUES (
      sub.id, chosen_location, actor, sub.customer_id, p_request,
      CASE operation
        WHEN 'arrange' THEN 'arrange_demonstration'
        WHEN 'complete' THEN 'complete_demonstration'
        ELSE 'request_approval'
      END,
      current_version
    );
  ELSIF notice = 'queued' THEN
    INSERT INTO admin_private.commercial_receptionist_review_events (
      subscription_id, location_id, actor_id, customer_id, request_id, operation, configuration_version
    ) VALUES (
      sub.id, chosen_location, actor, sub.customer_id, p_request,
      'queue_review_notice', current_version
    );
  END IF;
  outcome := jsonb_build_object(
    'status', 'ok',
    'operation', operation,
    'demonstrationStatus', demo.status,
    'demonstrationVersion', demo.record_version,
    'configurationVersion', current_version,
    'arrangedFor', demo.arranged_for,
    'completedAt', demo.completed_at,
    'notification', CASE
      WHEN operation IS DISTINCT FROM 'request_approval' THEN 'none'
      WHEN notice IN ('queued', 'already_queued') THEN 'queued'
      ELSE notice
    END,
    'testPassed', true,
    'customerAccepted', false,
    'forwardingVerified', false,
    'live', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$$;

COMMENT ON FUNCTION public.admin_commercial_receptionist_demonstration_v1(text, uuid, uuid, integer, jsonb) IS
  'Records an offline customer demonstration and asks the authorised customer to approve the current configuration in Setup Centre. Retrying request_approval after a current-cycle acceptance stays approval_requested and does not send another notice. A draft notice template is not dispatched. This does not place a call, buy a number, enable forwarding, or activate the receptionist.';


-- Remaining live consumers of receptionist acceptances. Historical rows stay;
-- current-cycle helpers decide the current gate.
CREATE OR REPLACE FUNCTION public.admin_commercial_connection_verification_v1(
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
AS $$
DECLARE
  s jsonb;
  actor uuid;
  fingerprint text;
  receipt admin_private.commercial_command_receipts;
  context jsonb;
  sub public.commercial_subscriptions;
  chosen_location uuid;
  current_version integer;
  expected_version integer;
  operation text;
  outcome_name text;
  call_ref text;
  recorded admin_private.commercial_connection_verifications;
  provision public.service_provisions;
  evidence jsonb;
  outcome jsonb;
  changed boolean := false;
  failure text;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR octet_length(p_payload::text) > 4000
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  operation := p_payload ->> 'operation';
  IF operation NOT IN ('confirm_forwarding', 'record_outcome')
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
    OR (p_payload ->> 'verificationVersion') !~ '^[0-9]+$'
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  expected_version := (p_payload ->> 'verificationVersion')::integer;
  outcome_name := p_payload ->> 'outcome';
  call_ref := nullif(pg_catalog.btrim(p_payload ->> 'providerCallRef'), '');
  IF operation = 'record_outcome' AND (
    outcome_name NOT IN ('passed', 'failed')
    OR call_ref IS NULL
    OR call_ref !~ '^[A-Za-z0-9_-]{1,128}$'
  ) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF operation = 'confirm_forwarding' AND (p_payload ? 'outcome' OR p_payload ? 'providerCallRef') THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  fingerprint := md5(jsonb_build_object(
    'operation', operation,
    'subscription', p_subscription,
    'version', p_version,
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer,
    'verificationVersion', expected_version,
    'outcome', outcome_name,
    'providerCallRef', call_ref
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
    outcome := jsonb_build_object('status', 'reauth_required', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('connection-verification:' || p_subscription::text, 0));
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.record_version IS DISTINCT FROM p_version THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  context := admin_private.commercial_setup_admin_context_v1(p_subscription);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, context || jsonb_build_object('live', false, 'forwardingVerified', false));
    RETURN context || jsonb_build_object('live', false, 'forwardingVerified', false);
  END IF;
  SELECT * INTO provision
  FROM public.service_provisions provision_row
  WHERE provision_row.location_id = chosen_location
    AND provision_row.business_id = sub.business_id
  FOR UPDATE;
  SELECT config.version INTO current_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id
    AND config.location_id = chosen_location
    AND config.customer_id = sub.customer_id
    AND config.business_id = sub.business_id
  ORDER BY config.version DESC
  LIMIT 1;
  IF provision.entitlement_id IS NULL
    OR current_version IS NULL
    OR current_version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer
    OR provision.state IS DISTINCT FROM 'READY_FOR_PROVIDER_VERIFICATION'
    OR NOT EXISTS (
      SELECT 1 FROM public.product_entitlements entitlement
      WHERE entitlement.id = provision.entitlement_id
        AND entitlement.commercial_subscription_id = sub.id
        AND entitlement.business_id = sub.business_id
        AND entitlement.location_id = chosen_location
        AND entitlement.component_code = 'TELLOYA'
        AND entitlement.state IN ('PENDING', 'ELIGIBLE')
    )
    OR NOT EXISTS (
      SELECT 1 FROM admin_private.current_receptionist_acceptance_v1(
        sub.id, chosen_location, current_version
      ) decision
      WHERE decision.decision = 'accepted'
    )
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT * INTO recorded
  FROM admin_private.commercial_connection_verifications verification
  WHERE verification.subscription_id = sub.id
    AND verification.location_id = chosen_location
    AND verification.configuration_version = current_version
  FOR UPDATE;
  IF coalesce(recorded.record_version, 0) IS DISTINCT FROM expected_version THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version', 'verificationVersion', coalesce(recorded.record_version, 0), 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF operation = 'confirm_forwarding' THEN
    IF recorded.id IS NULL THEN
      INSERT INTO admin_private.commercial_connection_verifications (
        subscription_id, customer_id, business_id, location_id, configuration_version,
        status, forwarding_confirmed_at
      ) VALUES (
        sub.id, sub.customer_id, sub.business_id, chosen_location, current_version,
        'forwarding_confirmed', pg_catalog.now()
      ) RETURNING * INTO recorded;
      changed := true;
    ELSIF recorded.status = 'pending' OR recorded.status = 'failed' THEN
      UPDATE admin_private.commercial_connection_verifications verification
      SET status = 'forwarding_confirmed',
          forwarding_confirmed_at = pg_catalog.now(),
          failure_reason = NULL,
          provider_call_ref = NULL,
          record_version = verification.record_version + 1,
          updated_at = pg_catalog.now()
      WHERE verification.id = recorded.id
      RETURNING * INTO recorded;
      changed := true;
    END IF;
  ELSE
    evidence := admin_private.connection_call_evidence_v1(sub.id, chosen_location, call_ref);
    IF outcome_name = 'passed'
      OR coalesce((evidence ->> 'unrelated')::boolean, false)
      OR coalesce((evidence ->> 'stale')::boolean, false)
      OR coalesce((evidence ->> 'crossTenant')::boolean, false)
      OR coalesce((evidence ->> 'recorded')::boolean, false) IS DISTINCT FROM true
      OR (
        coalesce((evidence ->> 'routingMatches')::boolean, false)
        AND coalesce((evidence ->> 'completed')::boolean, false)
      )
    THEN
      outcome := jsonb_build_object(
        'status', 'denied',
        'reason', CASE
          WHEN coalesce((evidence ->> 'unrelated')::boolean, false)
            OR coalesce((evidence ->> 'stale')::boolean, false)
            OR coalesce((evidence ->> 'crossTenant')::boolean, false)
            THEN 'call_not_for_this_test'
          WHEN coalesce((evidence ->> 'recorded')::boolean, false) IS DISTINCT FROM true
            THEN 'call_not_recorded'
          ELSE 'forwarding_evidence_unavailable'
        END,
        'dependency', evidence ->> 'dependency',
        'live', false,
        'forwardingVerified', false
      );
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    failure := CASE
      WHEN coalesce((evidence ->> 'routingMatches')::boolean, false) IS DISTINCT FROM true THEN 'incorrect_routing'
      ELSE 'call_not_completed'
    END;
    IF recorded.id IS NOT NULL
      AND recorded.status = 'failed'
      AND recorded.failure_reason = failure
      AND recorded.provider_call_ref = call_ref
    THEN
      changed := false;
    ELSIF recorded.id IS NULL THEN
      INSERT INTO admin_private.commercial_connection_verifications (
        subscription_id, customer_id, business_id, location_id, configuration_version,
        status, failure_reason, provider_call_ref
      ) VALUES (
        sub.id, sub.customer_id, sub.business_id, chosen_location, current_version,
        'failed', failure, call_ref
      ) RETURNING * INTO recorded;
      changed := true;
    ELSE
      UPDATE admin_private.commercial_connection_verifications verification
      SET status = 'failed',
          failure_reason = failure,
          provider_call_ref = call_ref,
          record_version = verification.record_version + 1,
          updated_at = pg_catalog.now()
      WHERE verification.id = recorded.id
      RETURNING * INTO recorded;
      changed := true;
    END IF;
  END IF;
  IF changed THEN
    INSERT INTO admin_private.commercial_connection_events (
      subscription_id, location_id, actor_id, request_id, operation, configuration_version
    ) VALUES (
      sub.id, chosen_location, actor, p_request,
      CASE WHEN operation = 'confirm_forwarding' THEN 'confirm_forwarding' ELSE 'record_failed_connection' END,
      current_version
    );
  END IF;
  outcome := jsonb_build_object(
    'status', 'ok',
    'operation', operation,
    'verificationStatus', coalesce(recorded.status, 'pending'),
    'verificationVersion', coalesce(recorded.record_version, 0),
    'failureReason', recorded.failure_reason,
    'forwardingVerified', false,
    'live', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_commercial_connection_verification_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_connection_verification_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.admin_commercial_connection_verification_v1(text, uuid, uuid, integer, jsonb) IS
  'Records that the customer says forwarding is configured, or records a failed connection against the controlled test call for the current configuration. Current-cycle customer acceptance is required. An unrelated, historical, or cross-tenant call is not attached. A passed outcome is refused because provider records do not prove forwarding from the customer business number. This does not place a call, change telephone settings, or activate the receptionist.';

CREATE OR REPLACE FUNCTION public.admin_commercial_revise_published_configuration_v1(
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
AS $$
DECLARE
  s jsonb;
  actor uuid;
  fingerprint text;
  receipt admin_private.commercial_command_receipts;
  context jsonb;
  sub public.commercial_subscriptions;
  chosen_location uuid;
  current_config admin_private.commercial_location_configurations;
  provision public.service_provisions;
  acceptance admin_private.commercial_receptionist_acceptances;
  agent text;
  revision text;
  published_attestation text;
  new_version integer;
  new_fingerprint text;
  attempts_before integer;
  allocated_before timestamptz;
  outcome jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    OR (p_payload ->> 'configurationVersion') !~ '^[1-9][0-9]*$'
    OR (p_payload ->> 'provisionVersion') !~ '^[1-9][0-9]*$'
    OR (p_payload ->> 'agentRef') !~ '^[A-Za-z0-9_-]{8,128}$'
    OR char_length(coalesce(p_payload ->> 'revision', '')) NOT BETWEEN 4 AND 128
    OR char_length(pg_catalog.btrim(coalesce(p_payload ->> 'attestation', ''))) NOT BETWEEN 20 AND 500
    OR (p_payload ->> 'staffConfirmed') IS DISTINCT FROM 'true'
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  agent := p_payload ->> 'agentRef';
  revision := p_payload ->> 'revision';
  published_attestation := pg_catalog.btrim(p_payload ->> 'attestation');
  fingerprint := md5(jsonb_build_object(
    'subscription', p_subscription,
    'version', p_version,
    'location', chosen_location,
    'configurationVersion', (p_payload ->> 'configurationVersion')::integer,
    'provisionVersion', (p_payload ->> 'provisionVersion')::integer,
    'agent', agent,
    'revision', revision,
    'attestation', published_attestation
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
    outcome := jsonb_build_object('status', 'reauth_required');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('receptionist-review:' || p_subscription::text, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('telloya-voice-agent:' || agent, 0));
  SELECT * INTO sub FROM public.commercial_subscriptions WHERE id = p_subscription FOR UPDATE;
  IF sub.record_version IS DISTINCT FROM p_version THEN
    outcome := jsonb_build_object('status', 'conflict', 'reason', 'version');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  context := admin_private.commercial_setup_admin_context_v1(p_subscription);
  IF context ->> 'status' IS DISTINCT FROM 'ready' THEN
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, context);
    RETURN context;
  END IF;
  SELECT * INTO provision
  FROM public.service_provisions provision_row
  WHERE provision_row.location_id = chosen_location
    AND provision_row.business_id = sub.business_id
  FOR UPDATE;
  SELECT * INTO current_config
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id
    AND config.location_id = chosen_location
    AND config.customer_id = sub.customer_id
    AND config.business_id = sub.business_id
  ORDER BY config.version DESC
  LIMIT 1
  FOR UPDATE;
  SELECT * INTO acceptance
  FROM admin_private.current_receptionist_acceptance_v1(
    sub.id, chosen_location, current_config.version
  ) recorded
  WHERE recorded.decision = 'changes_requested';
  SELECT count(*)::integer INTO attempts_before
  FROM admin_private.commercial_agent_test_attempts attempt
  WHERE attempt.subscription_id = sub.id
    AND attempt.location_id = chosen_location;
  allocated_before := provision.number_allocated_at;
  IF provision.entitlement_id IS NULL
    OR current_config.id IS NULL
    OR acceptance.id IS NULL
    OR current_config.version IS DISTINCT FROM (p_payload ->> 'configurationVersion')::integer
    OR provision.record_version IS DISTINCT FROM (p_payload ->> 'provisionVersion')::integer
    OR provision.state NOT IN ('AWAITING_CONFIRMATION', 'TEST_REQUIRED')
    OR provision.number_allocated_at IS NULL
    OR provision.forwarding_instructed_at IS NULL
    OR provision.live_at IS NOT NULL
    OR provision.provider_binding_ref IS NULL
  THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'setup');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF EXISTS (
    SELECT 1
    FROM admin_private.commercial_provider_agent_owners owner
    WHERE owner.provider = 'telloya_voice'
      AND owner.agent_ref = agent
      AND (
        owner.customer_id IS DISTINCT FROM sub.customer_id
        OR owner.business_id IS DISTINCT FROM sub.business_id
        OR owner.location_id IS DISTINCT FROM chosen_location
        OR owner.subscription_id IS DISTINCT FROM sub.id
        OR owner.environment IS DISTINCT FROM current_config.environment
      )
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'provider');
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  new_version := current_config.version + 1;
  new_fingerprint := md5(concat_ws('|',
    current_config.preference_id::text, current_config.preference_version::text,
    current_config.environment, agent, revision, current_config.chosen_voice, current_config.chosen_language,
    new_version::text
  ));
  INSERT INTO admin_private.commercial_location_configurations (
    subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
    preference_id, preference_version, version, business_name, location_name, timezone,
    opening_hours, exceptional_hours, out_of_hours, greeting, enquiry_details, callback_instructions,
    callback_windows, urgent_rules, direct_contact_rules, special_instructions, voice_presentation,
    accent, spoken_language, additional_languages, pronunciation_notes, provider, environment,
    agent_ref, provider_revision, configuration_fingerprint, chosen_voice, chosen_language,
    verification_basis, attestation, recorded_by, request_id
  )
  SELECT subscription_id, customer_id, business_id, onboarding_request_id, location_id, entitlement_id,
         preference_id, preference_version, new_version, business_name, location_name, timezone,
         opening_hours, exceptional_hours, out_of_hours, greeting, enquiry_details, callback_instructions,
         callback_windows, urgent_rules, direct_contact_rules, special_instructions, voice_presentation,
         accent, spoken_language, additional_languages, pronunciation_notes, provider, environment,
         agent, revision, new_fingerprint, chosen_voice, chosen_language,
         'OPERATOR_ATTESTED', published_attestation, actor, p_request
  FROM admin_private.commercial_location_configurations config
  WHERE config.id = current_config.id;
  INSERT INTO admin_private.commercial_provider_agent_owners (
    provider, agent_ref, environment, customer_id, business_id, location_id, subscription_id
  ) VALUES (
    'telloya_voice', agent, current_config.environment, sub.customer_id, sub.business_id, chosen_location, sub.id
  )
  ON CONFLICT (provider, agent_ref) DO UPDATE
  SET environment = admin_private.commercial_provider_agent_owners.environment
  WHERE admin_private.commercial_provider_agent_owners.customer_id = EXCLUDED.customer_id
    AND admin_private.commercial_provider_agent_owners.business_id = EXCLUDED.business_id
    AND admin_private.commercial_provider_agent_owners.location_id = EXCLUDED.location_id
    AND admin_private.commercial_provider_agent_owners.subscription_id = EXCLUDED.subscription_id
    AND admin_private.commercial_provider_agent_owners.environment = EXCLUDED.environment;
  UPDATE public.service_provisions provision_row
  SET state = 'TEST_REQUIRED',
      provider_test_call_ref = NULL,
      provider_test_outcome = NULL,
      agent_test_passed_at = NULL,
      customer_confirmed_at = NULL
  WHERE provision_row.entitlement_id = provision.entitlement_id
    AND provision_row.number_allocated_at IS NOT DISTINCT FROM allocated_before
    AND provision_row.forwarding_instructed_at IS NOT NULL
    AND provision_row.provider_binding_ref IS NOT NULL
    AND provision_row.live_at IS NULL
    AND provision_row.state IN ('AWAITING_CONFIRMATION', 'TEST_REQUIRED');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'published configuration revision changed a protected service field';
  END IF;
  INSERT INTO admin_private.commercial_configuration_events (
    configuration_id, subscription_id, location_id, actor_id, request_id, operation, version
  )
  SELECT config.id, sub.id, chosen_location, actor, p_request, 'revise_published_configuration', new_version
  FROM admin_private.commercial_location_configurations config
  WHERE config.subscription_id = sub.id
    AND config.location_id = chosen_location
    AND config.version = new_version;
  INSERT INTO admin_private.commercial_receptionist_review_events (
    subscription_id, location_id, actor_id, customer_id, request_id, operation, configuration_version
  ) VALUES (
    sub.id, chosen_location, actor, sub.customer_id, p_request, 'revise_configuration', new_version
  );
  outcome := jsonb_build_object(
    'status', 'ok',
    'configurationVersion', new_version,
    'attemptCount', attempts_before,
    'numberPreserved', true,
    'testPassed', false,
    'customerAccepted', false,
    'live', false,
    'forwardingVerified', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_commercial_revise_published_configuration_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_revise_published_configuration_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

COMMENT ON FUNCTION public.admin_commercial_revise_published_configuration_v1(text, uuid, uuid, integer, jsonb) IS
  'Appends a published configuration version after a current-cycle customer change request and number allocation. Historical change requests do not authorise revision. The recorded telephone allocation stays. Earlier QA and acceptance no longer apply to the new version. Attempt history is kept. The voice provider is not called, and the service is not activated.';

CREATE OR REPLACE FUNCTION public.admin_commercial_open_telephone_test_v1(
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
  caller text;
  session_id uuid;
  release admin_private.commercial_connection_test_releases;
  instruction admin_private.commercial_forwarding_instructions;
  agent text;
  lane text;
  intent text;
  allocated text;
  admission jsonb;
  config_version integer;
  direct_agent_version integer;
  outcome jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  actor := (s ->> 'userId')::uuid;
  IF p_request IS NULL OR p_subscription IS NULL OR p_version IS NULL OR p_version < 1
    OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR (p_payload ->> 'locationId') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  chosen_location := (p_payload ->> 'locationId')::uuid;
  caller := nullif(pg_catalog.btrim(p_payload ->> 'approvedCaller'), '');
  IF caller IS NULL OR caller !~ '^\+[1-9][0-9]{7,14}$' THEN
    RETURN jsonb_build_object('status', 'invalid', 'live', false, 'forwardingVerified', false);
  END IF;
  intent := coalesce(nullif(pg_catalog.btrim(p_payload ->> 'intent'), ''), 'forwarded');
  IF intent NOT IN ('direct', 'forwarded') THEN
    RETURN jsonb_build_object('status', 'invalid', 'live', false, 'forwardingVerified', false);
  END IF;
  fingerprint := md5(jsonb_build_object(
    'operation', 'open_telephone_test',
    'subscription', p_subscription,
    'version', p_version,
    'location', chosen_location,
    'caller', caller,
    'intent', intent
  )::text);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text, 0));
  SELECT * INTO receipt FROM admin_private.commercial_command_receipts WHERE request_id = p_request;
  IF receipt.request_id IS NOT NULL THEN
    IF receipt.actor_id IS DISTINCT FROM actor OR receipt.fingerprint IS DISTINCT FROM fingerprint THEN
      RETURN jsonb_build_object('status', 'conflict');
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
  SELECT * INTO instruction
  FROM admin_private.commercial_forwarding_instructions instr_row
  WHERE instr_row.subscription_id = sub.id
    AND instr_row.location_id = chosen_location
    AND instr_row.status = 'SHARED'
  ORDER BY instr_row.version DESC LIMIT 1;
  SELECT * INTO release
  FROM admin_private.commercial_connection_test_releases release_row
  WHERE release_row.subscription_id = sub.id
    AND release_row.location_id = chosen_location
    AND instruction.id IS NOT NULL
    AND release_row.instruction_version = instruction.version
    AND release_row.e164 = instruction.e164
  LIMIT 1;
  UPDATE admin_private.commercial_telephone_test_sessions session
  SET status = 'expired'
  WHERE session.subscription_id = sub.id
    AND session.location_id = chosen_location
    AND session.status = 'open'
    AND session.expires_at <= pg_catalog.now();
  IF intent = 'direct' THEN
    IF coalesce(p_payload ->> 'authorizeDirectTest', '') IS DISTINCT FROM 'true' THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'authorization_required', 'live', false, 'forwardingVerified', false, 'callPlaced', false);
      INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
      VALUES (p_request, actor, fingerprint, outcome);
      RETURN outcome;
    END IF;
    SELECT config.version INTO config_version
    FROM admin_private.commercial_location_configurations config
    WHERE config.subscription_id = sub.id
      AND config.location_id = chosen_location
      AND config.business_id = sub.business_id
    ORDER BY config.version DESC
    LIMIT 1;
    SELECT alloc_row.agent_ref, alloc_row.environment, alloc_row.e164
      INTO agent, lane, allocated
    FROM admin_private.commercial_location_allocations alloc_row
    WHERE alloc_row.subscription_id = sub.id
      AND alloc_row.location_id = chosen_location
      AND alloc_row.configuration_version = config_version
    ORDER BY alloc_row.version DESC
    LIMIT 1;
    admission := admin_private.commercial_telephone_admission_status_v1(allocated);
    direct_agent_version := CASE
      WHEN admission ->> 'agentVersion' ~ '^[0-9]+$' THEN (admission ->> 'agentVersion')::integer
      ELSE NULL
    END;
    IF sub.state IS DISTINCT FROM 'ACTIVE' OR sub.current_period_end IS NULL OR sub.current_period_end <= pg_catalog.now() THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'payment', 'live', false, 'forwardingVerified', false, 'callPlaced', false);
    ELSIF lane IS DISTINCT FROM 'dev' OR agent IS NULL OR allocated IS NULL THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'not_ready', 'live', false, 'forwardingVerified', false, 'callPlaced', false);
    ELSIF caller IS NOT DISTINCT FROM allocated THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'not_ready', 'live', false, 'forwardingVerified', false, 'callPlaced', false);
    ELSIF NOT EXISTS (
      SELECT 1 FROM admin_private.current_receptionist_acceptance_v1(
        sub.id, chosen_location, config_version
      ) decision
      WHERE decision.decision = 'accepted'
    ) THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'acceptance', 'live', false, 'forwardingVerified', false, 'callPlaced', false);
    ELSIF admin_private.current_receptionist_qa_passed_v1(
      sub.id, chosen_location, config_version
    ) IS DISTINCT FROM true THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'internal_test', 'live', false, 'forwardingVerified', false, 'callPlaced', false);
    ELSIF NOT EXISTS (
      SELECT 1 FROM admin_private.commercial_provider_number_owners owner_row
      WHERE owner_row.provider = 'telloya_voice'
        AND owner_row.environment = 'dev'
        AND owner_row.e164 = allocated
        AND owner_row.agent_ref = agent
        AND owner_row.subscription_id = sub.id
        AND owner_row.location_id = chosen_location
        AND owner_row.business_id = sub.business_id
        AND owner_row.customer_id = sub.customer_id
    ) THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'owner_binding', 'live', false, 'forwardingVerified', false, 'callPlaced', false);
    ELSIF coalesce((admission ->> 'verified')::boolean, false) IS DISTINCT FROM true
      OR admission ->> 'agentRef' IS DISTINCT FROM agent
      OR direct_agent_version IS NULL
    THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'provider_admission_unverified', 'live', false, 'forwardingVerified', false, 'callPlaced', false);
    ELSIF EXISTS (
      SELECT 1 FROM admin_private.commercial_telephone_test_sessions session
      WHERE session.subscription_id = sub.id
        AND session.location_id = chosen_location
        AND session.status = 'open'
        AND session.expires_at > pg_catalog.now()
    ) THEN
      outcome := jsonb_build_object('status', 'denied', 'reason', 'session_open', 'live', false, 'forwardingVerified', false, 'callPlaced', false);
    ELSE
      INSERT INTO admin_private.commercial_telephone_test_sessions(
        subscription_id, customer_id, business_id, location_id, release_id,
        configuration_version, instruction_version, business_e164, allocated_e164, agent_ref, agent_version,
        approved_caller_e164, intent, environment, status, expires_at, opened_by, request_id
      ) VALUES (
        sub.id, sub.customer_id, sub.business_id, chosen_location, NULL,
        config_version, NULL, NULL, allocated, agent, direct_agent_version,
        caller, 'DIRECT_REACHABILITY', 'dev', 'open', pg_catalog.now() + interval '30 minutes', actor, p_request
      ) RETURNING id INTO session_id;
      outcome := jsonb_build_object(
        'status', 'ok',
        'sessionId', session_id,
        'intent', 'DIRECT_REACHABILITY',
        'expiresInMinutes', 30,
        'live', false,
        'forwardingVerified', false,
        'callPlaced', false
      );
    END IF;
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  SELECT alloc_row.agent_ref, alloc_row.environment INTO agent, lane
  FROM admin_private.commercial_location_allocations alloc_row
  WHERE release.id IS NOT NULL AND alloc_row.id = release.allocation_id;
  IF release.id IS NULL
    OR agent IS NULL
    OR agent !~ '^[A-Za-z0-9_-]{8,128}$'
    OR lane IS NULL
    OR instruction.customer_telephone IS NULL
    OR instruction.customer_telephone !~ '^\+[1-9][0-9]{7,14}$'
    OR caller IS NOT DISTINCT FROM instruction.customer_telephone
    OR caller IS NOT DISTINCT FROM instruction.e164
    OR EXISTS (
      SELECT 1 FROM admin_private.commercial_telephone_test_sessions session
      WHERE session.subscription_id = sub.id
        AND session.location_id = chosen_location
        AND session.status = 'open'
        AND session.expires_at > pg_catalog.now()
    )
  THEN
    outcome := jsonb_build_object(
      'status', 'denied',
      'reason', CASE WHEN EXISTS (
        SELECT 1 FROM admin_private.commercial_telephone_test_sessions session
        WHERE session.subscription_id = sub.id
          AND session.location_id = chosen_location
          AND session.status = 'open'
      ) THEN 'session_open' ELSE 'not_ready' END,
      'live', false,
      'forwardingVerified', false
    );
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF sub.state IS DISTINCT FROM 'ACTIVE' OR sub.current_period_end IS NULL OR sub.current_period_end <= pg_catalog.now() THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'payment', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_connection_events event
    WHERE event.subscription_id = sub.id
      AND event.location_id = chosen_location
      AND event.release_id = release.id
      AND event.operation = 'confirm_forwarding'
      AND event.id = (
        SELECT latest.id FROM admin_private.commercial_connection_events latest
        WHERE latest.subscription_id = sub.id
          AND latest.location_id = chosen_location
          AND latest.release_id = release.id
          AND latest.operation IN ('confirm_forwarding', 'withdraw_forwarding')
        ORDER BY latest.id DESC
        LIMIT 1
      )
  ) OR NOT EXISTS (
    SELECT 1 FROM admin_private.commercial_connection_verifications verification
    WHERE verification.subscription_id = sub.id
      AND verification.location_id = chosen_location
      AND verification.configuration_version = release.configuration_version
      AND verification.status = 'forwarding_confirmed'
  ) THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'confirmation_withdrawn', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  IF coalesce((admin_private.commercial_telephone_admission_status_v1(instruction.e164) ->> 'verified')::boolean, false) IS DISTINCT FROM true THEN
    outcome := jsonb_build_object('status', 'denied', 'reason', 'provider_admission_unverified', 'live', false, 'forwardingVerified', false);
    INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
    VALUES (p_request, actor, fingerprint, outcome);
    RETURN outcome;
  END IF;
  INSERT INTO admin_private.commercial_telephone_test_sessions(
    subscription_id, customer_id, business_id, location_id, release_id,
    configuration_version, instruction_version, business_e164, allocated_e164, agent_ref,
    approved_caller_e164, intent, environment, status, expires_at, opened_by, request_id
  ) VALUES (
    sub.id, sub.customer_id, sub.business_id, chosen_location, release.id,
    release.configuration_version, instruction.version, instruction.customer_telephone, instruction.e164,
    agent,
    caller, 'FORWARDED_CONNECTION', lane, 'open', pg_catalog.now() + interval '30 minutes', actor, p_request
  ) RETURNING id INTO session_id;
  outcome := jsonb_build_object(
    'status', 'ok',
    'sessionId', session_id,
    'expiresInMinutes', 30,
    'live', false,
    'forwardingVerified', false,
    'callPlaced', false
  );
  INSERT INTO admin_private.commercial_command_receipts(request_id, actor_id, fingerprint, response)
  VALUES (p_request, actor, fingerprint, outcome);
  RETURN outcome;
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_commercial_open_telephone_test_v1(text, uuid, uuid, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_open_telephone_test_v1(text, uuid, uuid, integer, jsonb)
  TO service_role;

CREATE OR REPLACE FUNCTION admin_private.customer_portal_telloya_settings_v1(
  p_token_hash text,
  p_location_selector text,
  p_environment text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  selected record;
  locations jsonb;
  as_of timestamptz := pg_catalog.now();
  forwarding text;
  rx_name text;
  published jsonb;
BEGIN
  IF p_environment IS DISTINCT FROM 'dev' AND p_environment IS DISTINCT FROM 'production' THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;

  sess := admin_private.customer_portal_session_v1(p_token_hash);
  IF sess IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  BEGIN
    customer := (sess ->> 'customerId')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END;
  IF customer IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;

  SELECT * INTO selected
  FROM admin_private.customer_portal_telloya_resolve_location_v1(customer, p_location_selector);
  IF selected.location_id IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;

  locations := admin_private.customer_portal_telloya_location_options_v1(customer);

  IF selected.forwarding_instructed THEN
    forwarding := 'Forwarding instructions recorded. Live forwarding remains a separate activation step.';
  ELSE
    forwarding := 'Forwarding is not active yet.';
  END IF;

  SELECT nullif(pg_catalog.btrim(naming.answers #>> '{receptionist,receptionistName}'), '')
  INTO rx_name
  FROM admin_private.commercial_setup_preference_reviews naming
  WHERE naming.subscription_id = selected.subscription_id
    AND naming.status = 'confirmed'
  ORDER BY naming.review_version DESC
  LIMIT 1;

  SELECT jsonb_build_object(
    'greeting', config.greeting,
    'voice', CASE config.voice_presentation
      WHEN 'female' THEN 'Female'
      WHEN 'male' THEN 'Male'
      ELSE 'No preference'
    END,
    'language', config.spoken_language,
    'accent', config.accent,
    'hoursNote', config.exceptional_hours
  )
  INTO published
  FROM admin_private.commercial_location_configurations config
  JOIN LATERAL admin_private.current_receptionist_acceptance_v1(
    config.subscription_id, config.location_id, config.version
  ) decision ON decision.decision = 'accepted'
  WHERE config.subscription_id = selected.subscription_id
    AND config.location_id = selected.location_id
    AND config.customer_id = customer
  ORDER BY config.version DESC
  LIMIT 1;

  RETURN jsonb_build_object(
    'status', 'ready',
    'settings', jsonb_build_object(
      'asOf', as_of,
      'status', selected.service_status,
      'statusLabel', admin_private.customer_portal_telloya_status_label_v1(selected.service_status),
      'planLabel', selected.plan_label,
      'businessName', selected.business_name,
      'locations', locations,
      'forwardingStatus', forwarding,
      'receptionistName', rx_name,
      'published', published,
      'receptionistCapabilities', jsonb_build_array(
        'Capture caller name and callback number',
        'Record service requested and callback window',
        'Store a short lead summary when captured'
      ),
      'billingHref', '/portal/payments',
      'supportHref', '/portal/messages',
      'notes', jsonb_build_array(
        'Plan changes and cancellation are handled through ProfileRelaunch support — this page does not invent self-service controls.',
        'Provider settings are not edited from the Customer Portal.',
        'Capabilities listed are supported capture features, not a live configuration dump.',
        'The published setup is the configuration you approved. Request changes through support.'
      )
    )
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('status', 'unavailable', 'reason', 'read_failed');
END;
$$;

COMMIT;
