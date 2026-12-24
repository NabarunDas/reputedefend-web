-- Telloya E2E remediation: customer email deep-link grammar, DEV grant
-- expiry on reads, managed-service access, and canonical enquiry notice status.
-- Source-only. appliedToDev stays false until a human applies this file.
-- Do not apply 20261224180000 to hosted DEV.
-- Do not apply 20261224180000 to Production.
-- Does not send mail, change provider routing, or charge a customer.
-- Does not rewrite previously applied migrations.

BEGIN;

-- ---------------------------------------------------------------------------
-- DEV grant expiry on portal and Admin reads. Inbound admission already
-- enforces expiry. This keeps Admin and Customer Portal current without a
-- manual database update. An already admitted call can still finish.
-- ---------------------------------------------------------------------------

CREATE FUNCTION admin_private.telloya_dev_operational_grant_enforce_due_v1()
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  n integer := 0;
  rec record;
BEGIN
  IF NOT admin_private.telloya_dev_database_identity_ok_v1() THEN
    RETURN 0;
  END IF;
  FOR rec IN
    SELECT existing.subscription_id, existing.location_id
    FROM admin_private.telloya_named_operational_grants existing
    WHERE existing.environment = 'dev'
      AND existing.revoked_at IS NULL
      AND existing.expires_at IS NOT NULL
      AND existing.expires_at <= pg_catalog.now()
  LOOP
    IF admin_private.telloya_dev_operational_grant_enforce_expiry_v1(rec.subscription_id, rec.location_id) THEN
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_dev_operational_grant_enforce_due_v1()
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.telloya_dev_operational_grant_enforce_due_v1() IS
  'Applies the audited DEV operational grant expiry to every due grant on the verified DEV database only. Callers must already have authenticated. Admin operations, managed services, setup queue and setup item each run this after session validation so concurrent Overview and Services reads agree. New calls are not admitted. An already admitted call can still finish. It does not send mail or change provider routing.';

CREATE FUNCTION admin_private.telloya_dev_operational_grant_enforce_due_for_customer_v1(p_customer uuid)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  n integer := 0;
  rec record;
BEGIN
  IF p_customer IS NULL THEN
    RETURN 0;
  END IF;
  IF NOT admin_private.telloya_dev_database_identity_ok_v1() THEN
    RETURN 0;
  END IF;
  FOR rec IN
    SELECT existing.subscription_id, existing.location_id
    FROM admin_private.telloya_named_operational_grants existing
    JOIN public.commercial_subscriptions sub ON sub.id = existing.subscription_id
    WHERE existing.environment = 'dev'
      AND existing.revoked_at IS NULL
      AND existing.expires_at IS NOT NULL
      AND existing.expires_at <= pg_catalog.now()
      AND sub.customer_id = p_customer
  LOOP
    IF admin_private.telloya_dev_operational_grant_enforce_expiry_v1(rec.subscription_id, rec.location_id) THEN
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_dev_operational_grant_enforce_due_for_customer_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.telloya_dev_operational_grant_enforce_due_for_customer_v1(uuid) IS
  'Applies due DEV operational grant expiry only for one authenticated customer on the verified DEV database. It does not expire other customers from a portal read.';

-- ---------------------------------------------------------------------------
-- Canonical enquiry notification status: intent + communications.
-- The legacy voice notification outbox only allowed pending/failed/skipped,
-- so delivered operational mail stayed Pending there.
-- ---------------------------------------------------------------------------

DO $do$
DECLARE
  cons name;
BEGIN
  SELECT con.conname INTO cons
  FROM pg_catalog.pg_constraint con
  JOIN pg_catalog.pg_class rel ON rel.oid = con.conrelid
  JOIN pg_catalog.pg_namespace nsp ON nsp.oid = rel.relnamespace
  WHERE nsp.nspname = 'public'
    AND rel.relname = 'telloya_voice_notification_outbox'
    AND con.contype = 'c'
    AND pg_catalog.pg_get_constraintdef(con.oid) LIKE '%delivery_status%';
  IF cons IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.telloya_voice_notification_outbox DROP CONSTRAINT %I', cons);
  END IF;
END;
$do$;

ALTER TABLE public.telloya_voice_notification_outbox
  ADD CONSTRAINT telloya_voice_notification_outbox_delivery_status_check
  CHECK (delivery_status IN ('pending', 'queued', 'accepted', 'delivered', 'failed', 'skipped', 'sent'));

CREATE FUNCTION admin_private.telloya_enquiry_intent_sync_outbox_v1()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  mapped text;
  delivery text;
BEGIN
  SELECT comm.delivery_status INTO delivery
  FROM public.communications comm
  WHERE comm.id = NEW.communication_id;
  mapped := CASE
    WHEN delivery = 'DELIVERED' THEN 'delivered'
    WHEN NEW.status LIKE 'skipped_%' THEN 'skipped'
    WHEN NEW.status = 'failed' THEN 'failed'
    WHEN delivery = 'PROVIDER_ACCEPTED' THEN 'accepted'
    WHEN NEW.status = 'delivered' THEN 'delivered'
    WHEN NEW.status IN ('queued', 'accepted') THEN 'queued'
    ELSE 'pending'
  END;
  UPDATE public.telloya_voice_notification_outbox outbox
  SET delivery_status = mapped,
      updated_at = pg_catalog.now()
  WHERE outbox.lead_id = NEW.lead_id
    AND outbox.delivery_status IS DISTINCT FROM mapped
    AND NOT (outbox.delivery_status = 'failed' AND mapped IS DISTINCT FROM 'failed')
    AND NOT (outbox.delivery_status = 'delivered');
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_enquiry_intent_sync_outbox_v1()
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.telloya_enquiry_intent_sync_outbox_v1() IS
  'Copies enquiry intent status onto the legacy voice outbox. Confirmed provider delivery on the communication takes precedence over a later failed or skipped intent. It does not send mail.';

DROP TRIGGER IF EXISTS telloya_enquiry_intent_sync_outbox ON admin_private.telloya_enquiry_notification_intents;
CREATE TRIGGER telloya_enquiry_intent_sync_outbox
AFTER INSERT OR UPDATE OF status, communication_id
ON admin_private.telloya_enquiry_notification_intents
FOR EACH ROW
EXECUTE FUNCTION admin_private.telloya_enquiry_intent_sync_outbox_v1();

UPDATE public.telloya_voice_notification_outbox outbox
SET delivery_status = CASE
      WHEN comm.delivery_status = 'DELIVERED' THEN 'delivered'
      WHEN intent.status LIKE 'skipped_%' THEN 'skipped'
      WHEN intent.status = 'failed' THEN 'failed'
      WHEN comm.delivery_status = 'PROVIDER_ACCEPTED' THEN 'accepted'
      WHEN intent.status = 'delivered' THEN 'delivered'
      WHEN intent.status IN ('queued', 'accepted') THEN 'queued'
      ELSE outbox.delivery_status
    END,
    updated_at = pg_catalog.now()
FROM admin_private.telloya_enquiry_notification_intents intent
LEFT JOIN public.communications comm ON comm.id = intent.communication_id
WHERE outbox.lead_id = intent.lead_id
  AND outbox.delivery_status IN ('pending', 'sent', 'queued')
  AND (
    intent.status LIKE 'skipped_%'
    OR intent.status IN ('failed', 'queued', 'accepted', 'delivered')
    OR comm.delivery_status IN ('DELIVERED', 'PROVIDER_ACCEPTED')
  );

CREATE FUNCTION admin_private.telloya_enquiry_communication_sync_outbox_v1()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  mapped text;
BEGIN
  mapped := CASE
    WHEN NEW.delivery_status = 'DELIVERED' THEN 'delivered'
    WHEN NEW.delivery_status = 'PROVIDER_ACCEPTED' THEN 'accepted'
    WHEN NEW.delivery_status IN ('FAILED', 'BOUNCED', 'COMPLAINED', 'SUPPRESSED') THEN 'failed'
    ELSE NULL
  END;
  IF mapped IS NULL THEN
    RETURN NEW;
  END IF;
  UPDATE public.telloya_voice_notification_outbox outbox
  SET delivery_status = mapped,
      updated_at = pg_catalog.now()
  FROM admin_private.telloya_enquiry_notification_intents intent
  WHERE intent.communication_id = NEW.id
    AND outbox.lead_id = intent.lead_id
    AND outbox.delivery_status IS DISTINCT FROM mapped
    AND NOT (outbox.delivery_status = 'failed' AND mapped IS DISTINCT FROM 'failed')
    AND NOT (outbox.delivery_status = 'delivered' AND mapped = 'accepted');
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_enquiry_communication_sync_outbox_v1()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS telloya_enquiry_communication_sync_outbox ON public.communications;
CREATE TRIGGER telloya_enquiry_communication_sync_outbox
AFTER UPDATE OF delivery_status ON public.communications
FOR EACH ROW
WHEN (NEW.template_key = 'TELLOYA_ENQUIRY_CAPTURED')
EXECUTE FUNCTION admin_private.telloya_enquiry_communication_sync_outbox_v1();

COMMENT ON TABLE public.telloya_voice_notification_outbox IS
  'Legacy voice notice row. Canonical operational enquiry status is telloya_enquiry_notification_intents plus communications.delivery_status. This outbox is synced from that path and is not a second dispatcher.';

-- ---------------------------------------------------------------------------
-- Customer portal grammar and grant-expiry on overview reads.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.customer_portal_telloya_overview_v1(
  p_token_hash text,
  p_location_selector text,
  p_environment text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  sess jsonb;
  customer uuid;
  result jsonb;
  calls integer;
  enquiries integer;
BEGIN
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
  PERFORM admin_private.telloya_dev_operational_grant_enforce_due_for_customer_v1(customer);
  result := admin_private.customer_portal_telloya_overview_v1(
    p_token_hash, p_location_selector, p_environment
  );
  IF result IS NULL THEN
    RETURN NULL;
  END IF;
  IF result -> 'data' ? 'callsHandled' AND (result -> 'data' -> 'callsHandled' ->> 'state') IN ('ready', 'zero') THEN
    BEGIN
      calls := (result -> 'data' -> 'callsHandled' ->> 'value')::integer;
    EXCEPTION WHEN others THEN
      calls := NULL;
    END;
    IF calls IS NOT NULL THEN
      result := jsonb_set(
        result,
        '{data,callsHandled,label}',
        to_jsonb(
          CASE
            WHEN calls = 1 THEN '1 call this period'
            ELSE calls::text || ' calls this period'
          END
        )
      );
    END IF;
  END IF;
  IF result -> 'data' ? 'enquiriesCaptured' AND (result -> 'data' -> 'enquiriesCaptured' ->> 'state') IN ('ready', 'zero') THEN
    BEGIN
      enquiries := (result -> 'data' -> 'enquiriesCaptured' ->> 'value')::integer;
    EXCEPTION WHEN others THEN
      enquiries := NULL;
    END;
    IF enquiries IS NOT NULL THEN
      result := jsonb_set(
        result,
        '{data,enquiriesCaptured,label}',
        to_jsonb(
          CASE
            WHEN enquiries = 1 THEN '1 enquiry this period'
            ELSE enquiries::text || ' enquiries this period'
          END
        )
      );
    END IF;
  END IF;
  RETURN result;
END;
$$;

COMMENT ON FUNCTION public.customer_portal_telloya_overview_v1(text, text, text) IS
  'Customer Telloya overview. Authenticates the session first, then applies due DEV grant expiry only for that customer on the verified DEV database. Metric labels use singular grammar for a count of one. It does not send mail or change provider routing.';

REVOKE ALL ON FUNCTION public.customer_portal_telloya_overview_v1(text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_telloya_overview_v1(text, text, text)
  TO service_role;

-- ---------------------------------------------------------------------------
-- Handover overlay: suspended provisions stay off the setup queue and remain
-- reachable as managed services.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION admin_private.commercial_setup_handover_v1(p_subscription uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  result jsonb;
  live_count integer := 0;
  suspended_count integer := 0;
  provision_count integer := 0;
BEGIN
  result := admin_private.commercial_setup_handover_standard_v1(p_subscription);
  IF result IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT count(*) FILTER (WHERE provision.state = 'LIVE'),
         count(*) FILTER (WHERE provision.state = 'SUSPENDED'),
         count(*)
    INTO live_count, suspended_count, provision_count
  FROM public.product_entitlements entitlement
  JOIN public.service_provisions provision ON provision.entitlement_id = entitlement.id
  WHERE entitlement.commercial_subscription_id = p_subscription
    AND entitlement.component_code = 'TELLOYA'
    AND entitlement.state IN ('PENDING', 'ELIGIBLE');
  IF provision_count > 0 AND live_count = 0 AND suspended_count = provision_count THEN
    result := result || jsonb_build_object(
      'operationalStatus', 'suspended',
      'customerDisplay', 'Service suspended',
      'nextAction', 'Manage suspended service'
    );
  ELSIF result ->> 'operationalStatus' = 'active'
    AND (result ->> 'nextAction' IS NULL OR btrim(result ->> 'nextAction') = '') THEN
    result := result || jsonb_build_object(
      'nextAction', 'Manage live service',
      'customerDisplay', coalesce(nullif(btrim(result ->> 'customerDisplay'), ''), 'Service active')
    );
  END IF;
  IF NOT admin_private.telloya_subscription_managed_number_v1(p_subscription) THEN
    RETURN result;
  END IF;
  -- Command postconditions keep the standard contract:
  -- Record provider and number allocation, Record forwarding instructions,
  -- and Telephone number and forwarding. Admin and customer UI present
  -- Managed Business Number terminology from connectionMethod. The
  -- customer-facing message is not a command postcondition.
  IF coalesce(result ->> 'message', '') ~* 'forwarding' THEN
    result := result || jsonb_build_object(
      'message',
      'Telloya assigns and configures this business number. You do not need to set up call forwarding. The receptionist is not answering live calls.'
    );
  END IF;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION admin_private.commercial_setup_handover_v1(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.commercial_setup_handover_v1(uuid) IS
  'Setup handover for one paid Telloya or Complete subscription. Suspended provisions are labelled suspended so they leave the setup queue and remain reachable as managed services. Command postconditions keep Record provider and number allocation, Record forwarding instructions, and Telephone number and forwarding. Managed Business Number presentation uses connectionMethod in Admin and customer UI. Number allocation is not activation.';

CREATE OR REPLACE FUNCTION public.admin_commercial_setup_queue_v1(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  items jsonb;
BEGIN
  IF public.admin_session_v1(p_token) IS NULL THEN
    RETURN NULL;
  END IF;
  IF admin_private.telloya_dev_database_identity_ok_v1() THEN
    PERFORM admin_private.telloya_dev_operational_grant_enforce_due_v1();
  END IF;
  SELECT COALESCE(jsonb_agg(
    built.item || jsonb_build_object(
      'subscriptionId', built.subscription_id,
      'subscriptionVersion', built.subscription_version,
      'customerId', built.customer_id,
      'onboardingRequestId', built.request_id,
      'onboardingVersion', built.request_version,
      'setupStartedAt', built.started_at,
      'questionnaireStatus', built.questionnaire_status,
      'questionnaireUpdatedAt', built.questionnaire_updated_at,
      'questionnaireStep', built.questionnaire_step,
      'questionnaireRecordVersion', built.questionnaire_record_version,
      'assistanceStatus', built.assistance_status,
      'assistanceUpdatedAt', built.assistance_updated_at,
      'assistanceRecordVersion', built.assistance_record_version,
      'consultationStatus', built.consultation_status,
      'consultationArrangedAt', built.consultation_arranged_at,
      'consultationRecordVersion', built.consultation_record_version,
      'preferenceReviewStatus', built.preference_review_status,
      'preferenceReviewVersion', built.preference_review_version,
      'preferenceReviewRecordVersion', built.preference_review_record_version,
      'configurationReadinessStatus', built.configuration_readiness_status,
      'setupFilter', built.setup_filter,
      'nextAction', built.next_action,
      'nextActionId', admin_private.commercial_next_action_id_v1(built.next_action),
      'connectionProgress', admin_private.commercial_connection_projection_v1(built.subscription_id),
      'activationReadiness', admin_private.commercial_activation_readiness_v1(built.subscription_id),
      'reviewNotice', admin_private.receptionist_review_notice_status_v1(built.subscription_id),
      'connectionMethod', CASE
        WHEN EXISTS (
          SELECT 1
          FROM admin_private.commercial_offer_managed_number managed
          WHERE managed.subscription_id = built.subscription_id
        ) THEN 'managed_business_number'
        ELSE 'existing_forwarding'
      END,
      'managedNumberProgress', (
        SELECT jsonb_build_object(
          'destinationRecorded', setup.destination_mobile_e164 IS NOT NULL AND btrim(setup.destination_mobile_e164) <> '',
          'assignedRecorded', setup.assigned_number_e164 IS NOT NULL AND btrim(setup.assigned_number_e164) <> '',
          'configurationStatus', coalesce(setup.configuration_status, 'pending'),
          'testResult', coalesce(setup.test_result, 'pending')
        )
        FROM admin_private.telloya_managed_number_setup setup
        WHERE setup.subscription_id = built.subscription_id
      )
    )
    ORDER BY built.item ->> 'paymentConfirmedAt', built.item ->> 'reference'
  ), '[]'::jsonb)
  INTO items
  FROM (
    SELECT
      subscription.id AS subscription_id,
      subscription.record_version AS subscription_version,
      subscription.customer_id AS customer_id,
      request.id AS request_id,
      request.record_version AS request_version,
      (
        SELECT event.created_at
        FROM admin_private.commercial_setup_events event
        WHERE event.subscription_id = subscription.id
          AND event.operation = 'begin_setup'
        ORDER BY event.id
        LIMIT 1
      ) AS started_at,
      handover_row.item AS item,
      CASE
        WHEN draft.subscription_id IS NULL THEN 'none'
        WHEN draft.status = 'submitted' THEN 'submitted'
        ELSE 'draft'
      END AS questionnaire_status,
      draft.updated_at AS questionnaire_updated_at,
      draft.current_step AS questionnaire_step,
      draft.record_version AS questionnaire_record_version,
      CASE
        WHEN assistance.subscription_id IS NULL THEN 'none'
        ELSE assistance.status
      END AS assistance_status,
      assistance.updated_at AS assistance_updated_at,
      assistance.record_version AS assistance_record_version,
      CASE
        WHEN consultation.subscription_id IS NULL THEN 'none'
        ELSE consultation.status
      END AS consultation_status,
      consultation.arranged_at AS consultation_arranged_at,
      consultation.record_version AS consultation_record_version,
      CASE
        WHEN review.id IS NULL THEN 'none'
        ELSE review.status
      END AS preference_review_status,
      review.review_version AS preference_review_version,
      review.record_version AS preference_review_record_version,
      readiness.status AS configuration_readiness_status,
      CASE
        WHEN readiness.status = 'input_ready' THEN 'preparing_receptionist'
        WHEN review.status = 'confirmed' THEN 'preferences_confirmed'
        WHEN review.status = 'change_requested' THEN 'preferences_change_requested'
        WHEN review.status = 'ready_for_review' THEN 'preferences_ready_for_review'
        WHEN review.status = 'draft' OR consultation.status = 'completed' THEN 'preferences_preparing'
        WHEN consultation.status = 'arranged' THEN 'consultation_arranged'
        WHEN assistance.status = 'open' THEN 'assistance_requested'
        WHEN consultation.status IN ('to_arrange', 'requested', 'reschedule_required') THEN 'consultation_to_arrange'
        WHEN draft.status = 'submitted' THEN 'submitted_for_review'
        WHEN draft.status = 'draft' THEN 'questionnaire_in_progress'
        ELSE 'awaiting_questionnaire'
      END AS setup_filter,
      CASE
        WHEN staged_action.authoritative THEN NULL
        WHEN readiness.status = 'input_ready' THEN 'Configuration input ready — do not provision yet'
        WHEN review.status = 'confirmed' THEN 'Preferences confirmed — prepare receptionist input'
        WHEN review.status = 'change_requested' THEN 'Review requested preference changes'
        WHEN review.status = 'ready_for_review' THEN 'Waiting for customer preference confirmation'
        WHEN review.status = 'draft' THEN 'Finish final preferences for customer review'
        WHEN consultation.status = 'completed' THEN 'Prepare final preferences'
        WHEN consultation.status = 'arranged' THEN 'Complete setup consultation'
        WHEN assistance.status = 'open' THEN 'Review assistance request'
        WHEN consultation.status IN ('to_arrange', 'requested', 'reschedule_required')
          OR draft.status = 'submitted'
        THEN 'Arrange setup consultation'
        WHEN draft.status = 'draft' THEN 'Review questionnaire progress'
        ELSE NULL
      END AS next_action_override
    FROM public.commercial_subscriptions subscription
    LEFT JOIN public.onboarding_requests request
      ON request.commercial_subscription_id = subscription.id
     AND request.state NOT IN ('CLOSED', 'DECLINED')
    LEFT JOIN admin_private.commercial_setup_questionnaire_drafts draft
      ON draft.subscription_id = subscription.id
    LEFT JOIN admin_private.commercial_setup_assistance_requests assistance
      ON assistance.subscription_id = subscription.id
    LEFT JOIN admin_private.commercial_setup_consultations consultation
      ON consultation.subscription_id = subscription.id
    LEFT JOIN LATERAL (
      SELECT working.*
      FROM admin_private.commercial_setup_preference_reviews working
      WHERE working.subscription_id = subscription.id
        AND working.status IN ('draft', 'ready_for_review', 'change_requested', 'confirmed')
      ORDER BY CASE working.status
        WHEN 'change_requested' THEN 1
        WHEN 'ready_for_review' THEN 2
        WHEN 'draft' THEN 3
        WHEN 'confirmed' THEN 4
        ELSE 5
      END, working.review_version DESC
      LIMIT 1
    ) review ON true
    LEFT JOIN admin_private.commercial_setup_configuration_readiness readiness
      ON readiness.subscription_id = subscription.id
    LEFT JOIN LATERAL (
      SELECT admin_private.commercial_setup_handover_v1(subscription.id) AS item
    ) handover_row ON true
    LEFT JOIN LATERAL (
      SELECT (
        handover_row.item ->> 'nextAction' IN (
          'Arrange customer demonstration',
          'Complete customer demonstration',
          'Request customer receptionist approval',
          'Waiting for customer receptionist approval',
          'Review customer change request',
          'Telephone connection verification'
        )
        OR (
          handover_row.item ->> 'nextAction' = 'Verify AI receptionist test call'
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements(coalesce(handover_row.item -> 'demonstrationProgress' -> 'locations', '[]'::jsonb)) location
            WHERE coalesce((location ->> 'configurationVersion')::integer, 0) > 1
          )
        )
      ) AS authoritative
    ) staged_action ON true
    WHERE subscription.state = 'ACTIVE'
      AND subscription.grant_kind = 'BILLABLE'
  ) staged,
  LATERAL (
    SELECT
      staged.*,
      coalesce(staged.next_action_override, staged.item ->> 'nextAction') AS next_action
  ) built
  WHERE built.item IS NOT NULL
    AND built.item ->> 'financialStatus' = 'verified'
    AND built.item ->> 'operationalStatus' IS DISTINCT FROM 'active'
    AND built.item ->> 'operationalStatus' IS DISTINCT FROM 'suspended';
  RETURN jsonb_build_object('items', items);
END;
$$;

COMMENT ON FUNCTION public.admin_commercial_setup_queue_v1(text) IS
  'Read-only Admin queue of paid Telloya and Complete subscriptions that are not operationally active or suspended. Authenticates the Admin session first, then applies due DEV grant expiry only on the verified DEV database so the queue matches Overview, Services and customer detail. Includes connectionMethod, managed-number routing progress, a stable nextActionId, telephone connection progress and activation readiness. Preference-readiness wording cannot replace a customer demonstration, acceptance, revision, or telephone verification action. It does not provision a service, confirm preferences, dispatch mail, or call Retell.';

REVOKE ALL ON FUNCTION public.admin_commercial_setup_queue_v1(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_setup_queue_v1(text) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_commercial_setup_item_v1(p_token text, p_reference text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  items jsonb;
BEGIN
  IF public.admin_session_v1(p_token) IS NULL THEN
    RETURN NULL;
  END IF;
  IF admin_private.telloya_dev_database_identity_ok_v1() THEN
    PERFORM admin_private.telloya_dev_operational_grant_enforce_due_v1();
  END IF;
  IF p_reference IS NULL OR p_reference !~ '^[A-Za-z0-9-]{4,40}$' THEN
    RETURN jsonb_build_object('items', '[]'::jsonb);
  END IF;
  SELECT COALESCE(jsonb_agg(
    built.item || jsonb_build_object(
      'subscriptionId', built.subscription_id,
      'subscriptionVersion', built.subscription_version,
      'customerId', built.customer_id,
      'onboardingRequestId', built.request_id,
      'onboardingVersion', built.request_version,
      'setupStartedAt', built.started_at,
      'questionnaireStatus', built.questionnaire_status,
      'questionnaireUpdatedAt', built.questionnaire_updated_at,
      'questionnaireStep', built.questionnaire_step,
      'questionnaireRecordVersion', built.questionnaire_record_version,
      'assistanceStatus', built.assistance_status,
      'assistanceUpdatedAt', built.assistance_updated_at,
      'assistanceRecordVersion', built.assistance_record_version,
      'consultationStatus', built.consultation_status,
      'consultationArrangedAt', built.consultation_arranged_at,
      'consultationRecordVersion', built.consultation_record_version,
      'preferenceReviewStatus', built.preference_review_status,
      'preferenceReviewVersion', built.preference_review_version,
      'preferenceReviewRecordVersion', built.preference_review_record_version,
      'configurationReadinessStatus', built.configuration_readiness_status,
      'setupFilter', built.setup_filter,
      'nextAction', built.next_action,
      'nextActionId', admin_private.commercial_next_action_id_v1(built.next_action),
      'connectionProgress', admin_private.commercial_connection_projection_v1(built.subscription_id),
      'activationReadiness', admin_private.commercial_activation_readiness_v1(built.subscription_id),
      'reviewNotice', admin_private.receptionist_review_notice_status_v1(built.subscription_id),
      'connectionMethod', CASE
        WHEN EXISTS (
          SELECT 1
          FROM admin_private.commercial_offer_managed_number managed
          WHERE managed.subscription_id = built.subscription_id
        ) THEN 'managed_business_number'
        ELSE 'existing_forwarding'
      END,
      'managedNumberProgress', (
        SELECT jsonb_build_object(
          'destinationRecorded', setup.destination_mobile_e164 IS NOT NULL AND btrim(setup.destination_mobile_e164) <> '',
          'assignedRecorded', setup.assigned_number_e164 IS NOT NULL AND btrim(setup.assigned_number_e164) <> '',
          'configurationStatus', coalesce(setup.configuration_status, 'pending'),
          'testResult', coalesce(setup.test_result, 'pending')
        )
        FROM admin_private.telloya_managed_number_setup setup
        WHERE setup.subscription_id = built.subscription_id
      )
    )
    ORDER BY built.item ->> 'paymentConfirmedAt', built.item ->> 'reference'
  ), '[]'::jsonb)
  INTO items
  FROM (
    SELECT
      subscription.id AS subscription_id,
      subscription.record_version AS subscription_version,
      subscription.customer_id AS customer_id,
      request.id AS request_id,
      request.record_version AS request_version,
      (
        SELECT event.created_at
        FROM admin_private.commercial_setup_events event
        WHERE event.subscription_id = subscription.id
          AND event.operation = 'begin_setup'
        ORDER BY event.id
        LIMIT 1
      ) AS started_at,
      handover_row.item AS item,
      CASE
        WHEN draft.subscription_id IS NULL THEN 'none'
        WHEN draft.status = 'submitted' THEN 'submitted'
        ELSE 'draft'
      END AS questionnaire_status,
      draft.updated_at AS questionnaire_updated_at,
      draft.current_step AS questionnaire_step,
      draft.record_version AS questionnaire_record_version,
      CASE
        WHEN assistance.subscription_id IS NULL THEN 'none'
        ELSE assistance.status
      END AS assistance_status,
      assistance.updated_at AS assistance_updated_at,
      assistance.record_version AS assistance_record_version,
      CASE
        WHEN consultation.subscription_id IS NULL THEN 'none'
        ELSE consultation.status
      END AS consultation_status,
      consultation.arranged_at AS consultation_arranged_at,
      consultation.record_version AS consultation_record_version,
      CASE
        WHEN review.id IS NULL THEN 'none'
        ELSE review.status
      END AS preference_review_status,
      review.review_version AS preference_review_version,
      review.record_version AS preference_review_record_version,
      readiness.status AS configuration_readiness_status,
      CASE
        WHEN readiness.status = 'input_ready' THEN 'preparing_receptionist'
        WHEN review.status = 'confirmed' THEN 'preferences_confirmed'
        WHEN review.status = 'change_requested' THEN 'preferences_change_requested'
        WHEN review.status = 'ready_for_review' THEN 'preferences_ready_for_review'
        WHEN review.status = 'draft' OR consultation.status = 'completed' THEN 'preferences_preparing'
        WHEN consultation.status = 'arranged' THEN 'consultation_arranged'
        WHEN assistance.status = 'open' THEN 'assistance_requested'
        WHEN consultation.status IN ('to_arrange', 'requested', 'reschedule_required') THEN 'consultation_to_arrange'
        WHEN draft.status = 'submitted' THEN 'submitted_for_review'
        WHEN draft.status = 'draft' THEN 'questionnaire_in_progress'
        ELSE 'awaiting_questionnaire'
      END AS setup_filter,
      CASE
        WHEN staged_action.authoritative THEN NULL
        WHEN readiness.status = 'input_ready' THEN 'Configuration input ready — do not provision yet'
        WHEN review.status = 'confirmed' THEN 'Preferences confirmed — prepare receptionist input'
        WHEN review.status = 'change_requested' THEN 'Review requested preference changes'
        WHEN review.status = 'ready_for_review' THEN 'Waiting for customer preference confirmation'
        WHEN review.status = 'draft' THEN 'Finish final preferences for customer review'
        WHEN consultation.status = 'completed' THEN 'Prepare final preferences'
        WHEN consultation.status = 'arranged' THEN 'Complete setup consultation'
        WHEN assistance.status = 'open' THEN 'Review assistance request'
        WHEN consultation.status IN ('to_arrange', 'requested', 'reschedule_required')
          OR draft.status = 'submitted'
        THEN 'Arrange setup consultation'
        WHEN draft.status = 'draft' THEN 'Review questionnaire progress'
        ELSE NULL
      END AS next_action_override
    FROM public.commercial_subscriptions subscription
    LEFT JOIN public.onboarding_requests request
      ON request.commercial_subscription_id = subscription.id
     AND request.state NOT IN ('CLOSED', 'DECLINED')
    LEFT JOIN admin_private.commercial_setup_questionnaire_drafts draft
      ON draft.subscription_id = subscription.id
    LEFT JOIN admin_private.commercial_setup_assistance_requests assistance
      ON assistance.subscription_id = subscription.id
    LEFT JOIN admin_private.commercial_setup_consultations consultation
      ON consultation.subscription_id = subscription.id
    LEFT JOIN LATERAL (
      SELECT working.*
      FROM admin_private.commercial_setup_preference_reviews working
      WHERE working.subscription_id = subscription.id
        AND working.status IN ('draft', 'ready_for_review', 'change_requested', 'confirmed')
      ORDER BY CASE working.status
        WHEN 'change_requested' THEN 1
        WHEN 'ready_for_review' THEN 2
        WHEN 'draft' THEN 3
        WHEN 'confirmed' THEN 4
        ELSE 5
      END, working.review_version DESC
      LIMIT 1
    ) review ON true
    LEFT JOIN admin_private.commercial_setup_configuration_readiness readiness
      ON readiness.subscription_id = subscription.id
    LEFT JOIN LATERAL (
      SELECT admin_private.commercial_setup_handover_v1(subscription.id) AS item
    ) handover_row ON true
    LEFT JOIN LATERAL (
      SELECT (
        handover_row.item ->> 'nextAction' IN (
          'Arrange customer demonstration',
          'Complete customer demonstration',
          'Request customer receptionist approval',
          'Waiting for customer receptionist approval',
          'Review customer change request',
          'Telephone connection verification'
        )
        OR (
          handover_row.item ->> 'nextAction' = 'Verify AI receptionist test call'
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements(coalesce(handover_row.item -> 'demonstrationProgress' -> 'locations', '[]'::jsonb)) location
            WHERE coalesce((location ->> 'configurationVersion')::integer, 0) > 1
          )
        )
      ) AS authoritative
    ) staged_action ON true
    WHERE subscription.state = 'ACTIVE'
      AND subscription.grant_kind = 'BILLABLE'
  ) staged,
  LATERAL (
    SELECT
      staged.*,
      coalesce(
        CASE
          WHEN staged.item ->> 'operationalStatus' IN ('active', 'suspended') THEN staged.item ->> 'nextAction'
          ELSE staged.next_action_override
        END,
        staged.item ->> 'nextAction'
      ) AS next_action
  ) built
  WHERE built.item IS NOT NULL
    AND built.item ->> 'financialStatus' = 'verified'
    AND lower(built.item ->> 'reference') = lower(p_reference);
  RETURN jsonb_build_object('items', items);
END;
$$;

COMMENT ON FUNCTION public.admin_commercial_setup_item_v1(text, text) IS
  'Read-only Admin lookup of one paid Telloya or Complete subscription by public reference, including active and suspended services. Authenticates the Admin session first, then applies due DEV grant expiry only on the verified DEV database so opening a customer directly matches Overview and Services. It does not begin setup, send mail, or call Retell.';

REVOKE ALL ON FUNCTION public.admin_commercial_setup_item_v1(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commercial_setup_item_v1(text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_telloya_operations_v1(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  s jsonb;
  items jsonb;
BEGIN
  s := public.admin_session_v1(p_token);
  IF s IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF admin_private.telloya_dev_database_identity_ok_v1() THEN
    PERFORM admin_private.telloya_dev_operational_grant_enforce_due_v1();
  END IF;
  SELECT COALESCE(jsonb_agg(row_value ORDER BY business_name, location_name), '[]'::jsonb)
    INTO items
  FROM (
    SELECT
      jsonb_build_object(
        'subscriptionId', owner.subscription_id,
        'reference', sub.public_ref,
        'businessName', bus.display_name,
        'locationName', COALESCE(NULLIF(loc.location_name, ''), 'Location'),
        'environment', owner.environment,
        'e164', owner.e164,
        'agentBound', owner.agent_ref IS NOT NULL,
        'callsReceived', (
          SELECT count(*)::integer
          FROM admin_private.commercial_usage_events event
          WHERE event.subscription_id = owner.subscription_id
            AND event.location_id = owner.location_id
            AND event.environment = owner.environment
            AND event.call_scope = 'customer_phone'
        ),
        'enquiriesCaptured', (
          SELECT count(*)::integer
          FROM public.telloya_voice_leads lead
          WHERE lead.business_id = owner.business_id
            AND lead.location_id = owner.location_id
            AND lead.environment = owner.environment
            AND lead.call_scope = 'customer_phone'
            AND lead.enquiry_kind = 'actionable_enquiry'
        ),
        'lastProcessedAt', (
          SELECT max(receipt.updated_at)
          FROM public.telloya_voice_event_receipts receipt
          JOIN public.telloya_voice_leads lead
            ON lead.environment = receipt.environment
           AND lead.provider_call_ref = receipt.provider_call_ref
          WHERE lead.business_id = owner.business_id
            AND lead.location_id = owner.location_id
            AND receipt.processing_status = 'accepted'
        ),
        'activeCalls', (
          SELECT count(*)::integer
          FROM public.telloya_voice_leads lead
          WHERE lead.business_id = owner.business_id
            AND lead.location_id = owner.location_id
            AND lead.environment = owner.environment
            AND lead.call_scope = 'customer_phone'
            AND lead.summary = 'Call in progress.'
            AND lead.analysis_pending
        ),
        'awaitingAnalysis', (
          SELECT count(*)::integer
          FROM public.telloya_voice_leads lead
          WHERE lead.business_id = owner.business_id
            AND lead.location_id = owner.location_id
            AND lead.environment = owner.environment
            AND lead.call_scope = 'customer_phone'
            AND lead.summary = 'Awaiting analysis.'
            AND lead.analysis_pending
            AND lead.updated_at >= pg_catalog.now() - interval '15 minutes'
        ),
        'missingAnalysis', (
          SELECT count(*)::integer
          FROM public.telloya_voice_leads lead
          WHERE lead.business_id = owner.business_id
            AND lead.location_id = owner.location_id
            AND lead.environment = owner.environment
            AND lead.call_scope = 'customer_phone'
            AND lead.summary = 'Awaiting analysis.'
            AND lead.analysis_pending
            AND lead.updated_at < pg_catalog.now() - interval '15 minutes'
        ),
        'providerFailures', (
          SELECT count(*)::integer
          FROM public.telloya_voice_leads lead
          WHERE lead.business_id = owner.business_id
            AND lead.location_id = owner.location_id
            AND lead.environment = owner.environment
            AND lead.provider_error
        ),
        'callsFinalised', (
          SELECT count(*)::integer
          FROM public.telloya_voice_leads lead
          WHERE lead.business_id = owner.business_id
            AND lead.location_id = owner.location_id
            AND lead.environment = owner.environment
            AND lead.call_scope = 'customer_phone'
            AND lead.finalised
        ),
        'bindingErrors', (
          SELECT count(*)::integer
          FROM admin_private.telloya_operational_event_diagnostics d
          WHERE d.environment = owner.environment
            AND d.reason IN ('unknown_binding', 'binding_mismatch')
            AND d.created_at > now() - interval '7 days'
        ),
        'webhookFailures', (
          SELECT count(*)::integer
          FROM admin_private.telloya_operational_event_diagnostics d
          WHERE d.environment = owner.environment
            AND d.reason LIKE 'usage_%'
            AND d.created_at > now() - interval '7 days'
        ),
        'notificationsQueued', (
          SELECT count(*)::integer
          FROM admin_private.telloya_enquiry_notification_intents intent
          JOIN public.communications comm ON comm.id = intent.communication_id
          WHERE intent.subscription_id = owner.subscription_id
            AND intent.status = 'queued'
            AND comm.delivery_status = 'NONE'
        ),
        'notificationsAccepted', (
          SELECT count(*)::integer
          FROM admin_private.telloya_enquiry_notification_intents intent
          JOIN public.communications comm ON comm.id = intent.communication_id
          WHERE intent.subscription_id = owner.subscription_id
            AND comm.delivery_status = 'PROVIDER_ACCEPTED'
        ),
        'notificationsDelivered', (
          SELECT count(*)::integer
          FROM admin_private.telloya_enquiry_notification_intents intent
          JOIN public.communications comm ON comm.id = intent.communication_id
          WHERE intent.subscription_id = owner.subscription_id
            AND comm.delivery_status = 'DELIVERED'
        ),
        'notificationsFailed', (
          SELECT count(*)::integer
          FROM admin_private.telloya_enquiry_notification_intents intent
          LEFT JOIN public.communications comm ON comm.id = intent.communication_id
          WHERE intent.subscription_id = owner.subscription_id
            AND (
              intent.status = 'failed'
              OR comm.delivery_status IN ('FAILED', 'BOUNCED', 'COMPLAINED', 'SUPPRESSED')
            )
        ),
        'notificationsSkipped', (
          SELECT count(*)::integer
          FROM admin_private.telloya_enquiry_notification_intents intent
          WHERE intent.subscription_id = owner.subscription_id
            AND intent.status LIKE 'skipped_%'
        ),
        'usageIssues', (
          SELECT count(*)::integer
          FROM admin_private.telloya_operational_event_diagnostics d
          WHERE d.environment = owner.environment
            AND d.reason LIKE 'usage_%'
        ),
        'attention', (
          EXISTS (
            SELECT 1 FROM public.telloya_voice_leads lead
            WHERE lead.business_id = owner.business_id
              AND lead.location_id = owner.location_id
              AND lead.call_scope = 'customer_phone'
              AND lead.summary = 'Awaiting analysis.'
              AND lead.analysis_pending
              AND lead.updated_at < pg_catalog.now() - interval '15 minutes'
          )
          OR EXISTS (
            SELECT 1 FROM admin_private.telloya_operational_event_diagnostics d
            WHERE d.environment = owner.environment
              AND (
                d.reason IN ('unknown_binding', 'binding_mismatch')
                OR d.reason LIKE 'usage_%'
              )
              AND d.created_at > now() - interval '7 days'
          )
        )
      ) AS row_value,
      bus.display_name AS business_name,
      COALESCE(NULLIF(loc.location_name, ''), 'Location') AS location_name
    FROM admin_private.commercial_provider_number_owners owner
    JOIN public.businesses bus ON bus.id = owner.business_id
    JOIN public.locations loc ON loc.id = owner.location_id
    LEFT JOIN public.commercial_subscriptions sub ON sub.id = owner.subscription_id
  ) staged;
  RETURN jsonb_build_object('status', 'ready', 'items', items);
END;
$$;

COMMENT ON FUNCTION public.admin_telloya_operations_v1(text) IS
  'Admin Telloya operations read. Authenticates the Admin session first, then applies due DEV grant expiry only on the verified DEV database. Counts operational customer-phone activity and includes the commercial public reference. Controlled tests and internal QA are excluded from those counts.';

REVOKE ALL ON FUNCTION public.admin_telloya_operations_v1(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_telloya_operations_v1(text) TO service_role;

-- ---------------------------------------------------------------------------
-- Active and suspended services from entitlement and provision state.
-- Allocated numbers are not this list.
-- ---------------------------------------------------------------------------

CREATE FUNCTION public.admin_telloya_managed_services_v1(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  items jsonb;
BEGIN
  IF public.admin_session_v1(p_token) IS NULL THEN
    RETURN jsonb_build_object('status', 'unauthorized');
  END IF;
  IF admin_private.telloya_dev_database_identity_ok_v1() THEN
    PERFORM admin_private.telloya_dev_operational_grant_enforce_due_v1();
  END IF;
  SELECT COALESCE(jsonb_agg(row_value ORDER BY business_name, reference), '[]'::jsonb)
    INTO items
  FROM (
    SELECT
      jsonb_build_object(
        'subscriptionId', staged.subscription_id,
        'reference', staged.reference,
        'businessName', staged.business_name,
        'customerName', staged.customer_name,
        'operationalStatus', staged.operational_status,
        'locationCount', staged.location_count,
        'locations', staged.locations
      ) AS row_value,
      staged.business_name,
      staged.reference
    FROM (
      SELECT
        sub.id AS subscription_id,
        sub.public_ref AS reference,
        bus.display_name AS business_name,
        coalesce(cust.full_name, '') AS customer_name,
        CASE
          WHEN bool_or(prov.state = 'LIVE') THEN 'active'
          ELSE 'suspended'
        END AS operational_status,
        count(DISTINCT loc.id)::integer AS location_count,
        coalesce(
          jsonb_agg(DISTINCT jsonb_build_object(
            'locationId', loc.id,
            'locationName', coalesce(nullif(loc.location_name, ''), 'Location')
          )) FILTER (WHERE loc.id IS NOT NULL),
          '[]'::jsonb
        ) AS locations
      FROM public.product_entitlements ent
      JOIN public.service_provisions prov ON prov.entitlement_id = ent.id
      JOIN public.commercial_subscriptions sub ON sub.id = ent.commercial_subscription_id
      JOIN public.businesses bus ON bus.id = sub.business_id
      LEFT JOIN public.customers cust ON cust.id = sub.customer_id
      JOIN public.locations loc ON loc.id = prov.location_id AND loc.business_id = prov.business_id
      WHERE ent.component_code = 'TELLOYA'
        AND ent.state IN ('PENDING', 'ELIGIBLE')
        AND prov.state IN ('LIVE', 'SUSPENDED')
        AND sub.state = 'ACTIVE'
        AND sub.grant_kind = 'BILLABLE'
      GROUP BY sub.id, sub.public_ref, bus.display_name, cust.full_name
    ) staged
  ) listed;
  RETURN jsonb_build_object('status', 'ready', 'items', items);
END;
$$;

COMMENT ON FUNCTION public.admin_telloya_managed_services_v1(text) IS
  'Read-only Admin list of distinct Telloya subscriptions that have a LIVE or SUSPENDED provision. Authenticates the Admin session first, then applies due DEV grant expiry only on the verified DEV database so Overview and Services agree without opening Call Operations. Number allocation is not evidence of an active service. LIVE here is authorised DEV testing, not production live answering. It does not send mail or change provider routing.';

REVOKE ALL ON FUNCTION public.admin_telloya_managed_services_v1(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_telloya_managed_services_v1(text) TO service_role;

-- ---------------------------------------------------------------------------
-- Location-specific receptionist name for the activation welcome preview.
-- ---------------------------------------------------------------------------

CREATE FUNCTION admin_private.telloya_approved_receptionist_name_v1(
  p_subscription uuid,
  p_location uuid
) RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  named text;
BEGIN
  IF p_subscription IS NULL OR p_location IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT coalesce(
    (
      SELECT nullif(pg_catalog.btrim(item #>> '{receptionist,receptionistName}'), '')
      FROM pg_catalog.jsonb_array_elements(coalesce(review.location_overrides, '[]'::jsonb)) item
      WHERE item ->> 'locationId' = p_location::text
      LIMIT 1
    ),
    nullif(pg_catalog.btrim(review.answers #>> '{receptionist,receptionistName}'), '')
  )
    INTO named
  FROM admin_private.commercial_setup_preference_reviews review
  WHERE review.subscription_id = p_subscription
    AND review.status = 'confirmed'
  ORDER BY review.review_version DESC
  LIMIT 1;
  IF named IS NULL OR char_length(named) > 40 THEN
    RETURN NULL;
  END IF;
  RETURN named;
END;
$fn$;

REVOKE ALL ON FUNCTION admin_private.telloya_approved_receptionist_name_v1(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION admin_private.telloya_approved_receptionist_name_v1(uuid, uuid) IS
  'Confirmed location-specific receptionist name from the preference review. The configuration table has no name column. Returns null when no confirmed review exists.';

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
  receptionist_name text;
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
  IF p_operation IN ('welcome', 'welcome_queue')
    AND outcome ? 'customerName'
  THEN
    receptionist_name := admin_private.telloya_approved_receptionist_name_v1(p_subscription, p_location);
    IF receptionist_name IS NOT NULL THEN
      outcome := outcome || jsonb_build_object('receptionistName', receptionist_name);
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
  'Auth, version, tenant and request receipts stay in the closed command. Welcome preview includes the confirmed location-specific receptionist name. Paid entitlement is applied only after those checks. Production remains closed because it has no grants. This replace does not send mail.';

INSERT INTO admin_private.communication_templates (
  template_key, version, name, subject_template, body_text_template, status, reason
)
SELECT
  template.template_key,
  2,
  template.name,
  'Your Telloya business preferences are ready to review',
  template.body_text_template,
  'DRAFT',
  'Source-only DRAFT subject correction. Version 1 stays immutable. This insert does not approve the template or send mail.'
FROM admin_private.communication_templates template
WHERE template.template_key = 'SETUP_PREFERENCES_READY'
  AND template.version = 1
ON CONFLICT (template_key, version) DO NOTHING;

INSERT INTO admin_private.communication_templates (
  template_key, version, name, subject_template, body_text_template, status, reason
)
SELECT
  template.template_key,
  2,
  template.name,
  'Your Telloya business preferences are confirmed',
  template.body_text_template,
  'DRAFT',
  'Source-only DRAFT subject correction. Version 1 stays immutable. This insert does not approve the template or send mail.'
FROM admin_private.communication_templates template
WHERE template.template_key = 'SETUP_PREFERENCES_CONFIRMED'
  AND template.version = 1
ON CONFLICT (template_key, version) DO NOTHING;

INSERT INTO admin_private.communication_templates (
  template_key, version, name, subject_template, body_text_template, status, reason
)
SELECT
  template.template_key,
  2,
  template.name,
  'We''ve received your Telloya setup request',
  template.body_text_template,
  'DRAFT',
  'Source-only DRAFT subject correction. Version 1 stays immutable. This insert does not approve the template or send mail.'
FROM admin_private.communication_templates template
WHERE template.template_key = 'SETUP_ASSISTANCE_ACKNOWLEDGEMENT'
  AND template.version = 1
ON CONFLICT (template_key, version) DO NOTHING;

COMMIT;
