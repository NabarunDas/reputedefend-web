-- Unapplied DRAFT proposal only. Do not apply to DEV or Production from this PR.
-- Do not approve, select, or dispatch these rows. Do not rewrite applied
-- migrations 20261204200000, 20261209160000, 20261221180000, 20261223200000,
-- or 20261224180000. Do not move the migration ledger head.
--
-- After independent approval, prepare a properly timestamped forward
-- migration with canonical version tracking. This file is not that migration.
--
-- Remaining activation/approval requirements after this proposal:
-- 1. Independent review of TypeScript composers and this SQL.
-- 2. Apply once to canonical DEV if approved. Never replay. Never apply to
--    Production from this change.
-- 3. Approve catalogue versions only through the existing settings command.
--    This proposal inserts DRAFT only.
-- 4. Do not relabel historic TELLOYA_ACTIVATION_CONFIRMATION v1/v2/v3.
-- 5. Do not change TELLOYA_OFFER_COMPOSER_CONTRACT_V2 or its fingerprint.
--    fingerprint=sha256:2f93f390e5429ada0ffc7746ee99ae1c0ab4d44edaeac8687dd8337f8b8d507b
--    is SHA256 of the contract ID, not the email body. Prose-only opening and
--    next-step edits stay inside telloya_offer_body_reason_v1 checks
--    (subject, prices, contract marker, operator, sign-off, legal, security,
--    href). Do not silently reuse a new contract.
-- 6. Live payment confirmation queue remains
--    admin_private.telloya_payment_confirmation_compose_v1 until this function
--    is applied. App-side offer queue uses the TypeScript composer immediately;
--    SQL fallback stays on 20261223200000 wording until this function is applied.
-- 7. Preserve already-queued MIME. Do not rewrite queue, RPC, grants, or data
--    logic. No new grants.

BEGIN;

DO $guard$
DECLARE
  missing text;
  approved text;
  v_subject text;
  v_body text;
  v_status text;
  v_exists int;
BEGIN
  SELECT string_agg(required.key, ', ' ORDER BY required.key) INTO missing
  FROM (
    SELECT unnest(ARRAY[
    'SETUP_ASSISTANCE_ACKNOWLEDGEMENT',
    'SETUP_CONSULTATION_ARRANGED',
    'SETUP_CONSULTATION_RESCHEDULED',
    'SETUP_CONSULTATION_CANCELLED',
    'SETUP_PREFERENCES_READY',
    'SETUP_PREFERENCES_CONFIRMED',
    'TELLOYA_CONNECTION_READY'
    ]) AS key
  ) AS required
  WHERE NOT EXISTS (
    SELECT 1
    FROM admin_private.communication_templates AS template
    WHERE template.template_key = required.key
  );
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'telloya customer email copy proposal: missing catalogue key(s): %', missing;
  END IF;

  SELECT string_agg(template.template_key || ' v' || template.version::text, ', ' ORDER BY template.template_key, template.version)
    INTO approved
  FROM admin_private.communication_templates AS template
  WHERE template.template_key IN (
    'SETUP_ASSISTANCE_ACKNOWLEDGEMENT',
    'SETUP_CONSULTATION_ARRANGED',
    'SETUP_CONSULTATION_RESCHEDULED',
    'SETUP_CONSULTATION_CANCELLED',
    'SETUP_PREFERENCES_READY',
    'SETUP_PREFERENCES_CONFIRMED',
    'TELLOYA_CONNECTION_READY'
  )
    AND template.status IN ('APPROVED', 'RETIRED');
  IF approved IS NOT NULL THEN
    RAISE EXCEPTION 'telloya customer email copy proposal: approved/retired row(s) must not change: %', approved;
  END IF;

  SELECT subject_template, body_text_template, status
    INTO v_subject, v_body, v_status
  FROM admin_private.communication_templates
  WHERE template_key = 'SETUP_ASSISTANCE_ACKNOWLEDGEMENT' AND version = 2;
  IF NOT FOUND THEN
    SELECT 1 INTO v_exists
    FROM admin_private.communication_templates
    WHERE template_key = 'SETUP_ASSISTANCE_ACKNOWLEDGEMENT'
      AND version = 3
      AND subject_template = 'We''ve received your Telloya setup request'
      AND body_text_template = $body$Hello,

Thanks for asking for help with your setup. We're happy to help. Our setup team will review your details and get in touch using the information you provided. We'll agree any appointment with you separately; your receptionist is not answering calls yet.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$
      AND status = 'DRAFT';
    IF v_exists IS NULL THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % base v% missing or drifted', 'SETUP_ASSISTANCE_ACKNOWLEDGEMENT', 2;
    END IF;
  ELSE
    IF v_status IS DISTINCT FROM 'DRAFT'
       OR v_subject IS DISTINCT FROM 'We''ve received your Telloya setup request'
       OR v_body IS DISTINCT FROM $body$Hello,

Thank you for asking for help setting up your Telloya receptionist. A member of the setup team will review your request and contact you using the details you provided.

This message does not book an appointment or turn your receptionist on.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$ THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % v% drifted from verified base', 'SETUP_ASSISTANCE_ACKNOWLEDGEMENT', 2;
    END IF;
    SELECT 1 INTO v_exists
    FROM admin_private.communication_templates
    WHERE template_key = 'SETUP_ASSISTANCE_ACKNOWLEDGEMENT'
      AND version = 3
      AND NOT (
        subject_template = 'We''ve received your Telloya setup request'
        AND body_text_template = $body$Hello,

Thanks for asking for help with your setup. We're happy to help. Our setup team will review your details and get in touch using the information you provided. We'll agree any appointment with you separately; your receptionist is not answering calls yet.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$
        AND status = 'DRAFT'
      );
    IF FOUND THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % v% exists with different content', 'SETUP_ASSISTANCE_ACKNOWLEDGEMENT', 3;
    END IF;
  END IF;
  v_exists := NULL;


  SELECT subject_template, body_text_template, status
    INTO v_subject, v_body, v_status
  FROM admin_private.communication_templates
  WHERE template_key = 'SETUP_CONSULTATION_ARRANGED' AND version = 1;
  IF NOT FOUND THEN
    SELECT 1 INTO v_exists
    FROM admin_private.communication_templates
    WHERE template_key = 'SETUP_CONSULTATION_ARRANGED'
      AND version = 2
      AND subject_template = 'Your Telloya setup consultation is arranged'
      AND body_text_template = $body$Hello,

We're looking forward to helping you set up your Telloya receptionist. Your consultation is arranged for the time and method agreed with your setup team. You'll find the details in Setup Centre. This does not take a payment or activate your service.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$
      AND status = 'DRAFT';
    IF v_exists IS NULL THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % base v% missing or drifted', 'SETUP_CONSULTATION_ARRANGED', 1;
    END IF;
  ELSE
    IF v_status IS DISTINCT FROM 'DRAFT'
       OR v_subject IS DISTINCT FROM 'Your Telloya setup consultation is arranged'
       OR v_body IS DISTINCT FROM $body$Hello,

Your setup consultation is arranged for the time and method agreed with your setup team. Please use the details shown in Setup Centre.

This is not a booking engine confirmation, a payment step, or service activation.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$ THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % v% drifted from verified base', 'SETUP_CONSULTATION_ARRANGED', 1;
    END IF;
    SELECT 1 INTO v_exists
    FROM admin_private.communication_templates
    WHERE template_key = 'SETUP_CONSULTATION_ARRANGED'
      AND version = 2
      AND NOT (
        subject_template = 'Your Telloya setup consultation is arranged'
        AND body_text_template = $body$Hello,

We're looking forward to helping you set up your Telloya receptionist. Your consultation is arranged for the time and method agreed with your setup team. You'll find the details in Setup Centre. This does not take a payment or activate your service.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$
        AND status = 'DRAFT'
      );
    IF FOUND THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % v% exists with different content', 'SETUP_CONSULTATION_ARRANGED', 2;
    END IF;
  END IF;
  v_exists := NULL;


  SELECT subject_template, body_text_template, status
    INTO v_subject, v_body, v_status
  FROM admin_private.communication_templates
  WHERE template_key = 'SETUP_CONSULTATION_RESCHEDULED' AND version = 1;
  IF NOT FOUND THEN
    SELECT 1 INTO v_exists
    FROM admin_private.communication_templates
    WHERE template_key = 'SETUP_CONSULTATION_RESCHEDULED'
      AND version = 2
      AND subject_template = 'Your Telloya setup consultation has been rescheduled'
      AND body_text_template = $body$Hello,

Your Telloya setup consultation has been moved to the new time agreed with your setup team. Please check Setup Centre for the updated details; the previous time no longer applies. Your service has not been activated.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$
      AND status = 'DRAFT';
    IF v_exists IS NULL THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % base v% missing or drifted', 'SETUP_CONSULTATION_RESCHEDULED', 1;
    END IF;
  ELSE
    IF v_status IS DISTINCT FROM 'DRAFT'
       OR v_subject IS DISTINCT FROM 'Your Telloya setup consultation has been rescheduled'
       OR v_body IS DISTINCT FROM $body$Hello,

Your setup consultation has been moved to the new time agreed with your setup team. The previous time no longer applies. Current details are shown in Setup Centre.

This is not service activation.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$ THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % v% drifted from verified base', 'SETUP_CONSULTATION_RESCHEDULED', 1;
    END IF;
    SELECT 1 INTO v_exists
    FROM admin_private.communication_templates
    WHERE template_key = 'SETUP_CONSULTATION_RESCHEDULED'
      AND version = 2
      AND NOT (
        subject_template = 'Your Telloya setup consultation has been rescheduled'
        AND body_text_template = $body$Hello,

Your Telloya setup consultation has been moved to the new time agreed with your setup team. Please check Setup Centre for the updated details; the previous time no longer applies. Your service has not been activated.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$
        AND status = 'DRAFT'
      );
    IF FOUND THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % v% exists with different content', 'SETUP_CONSULTATION_RESCHEDULED', 2;
    END IF;
  END IF;
  v_exists := NULL;


  SELECT subject_template, body_text_template, status
    INTO v_subject, v_body, v_status
  FROM admin_private.communication_templates
  WHERE template_key = 'SETUP_CONSULTATION_CANCELLED' AND version = 1;
  IF NOT FOUND THEN
    SELECT 1 INTO v_exists
    FROM admin_private.communication_templates
    WHERE template_key = 'SETUP_CONSULTATION_CANCELLED'
      AND version = 2
      AND subject_template = 'Your Telloya setup consultation has been cancelled'
      AND body_text_template = $body$Hello,

Your setup consultation has been cancelled, but your questionnaire answers are safely saved. Your setup team will get in touch when a new conversation needs to be arranged.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$
      AND status = 'DRAFT';
    IF v_exists IS NULL THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % base v% missing or drifted', 'SETUP_CONSULTATION_CANCELLED', 1;
    END IF;
  ELSE
    IF v_status IS DISTINCT FROM 'DRAFT'
       OR v_subject IS DISTINCT FROM 'Your Telloya setup consultation has been cancelled'
       OR v_body IS DISTINCT FROM $body$Hello,

Your setup consultation has been cancelled. Your questionnaire answers remain saved. Your setup team will contact you when a new conversation should be arranged.

This page and this message do not invent available appointment times.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$ THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % v% drifted from verified base', 'SETUP_CONSULTATION_CANCELLED', 1;
    END IF;
    SELECT 1 INTO v_exists
    FROM admin_private.communication_templates
    WHERE template_key = 'SETUP_CONSULTATION_CANCELLED'
      AND version = 2
      AND NOT (
        subject_template = 'Your Telloya setup consultation has been cancelled'
        AND body_text_template = $body$Hello,

Your setup consultation has been cancelled, but your questionnaire answers are safely saved. Your setup team will get in touch when a new conversation needs to be arranged.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$
        AND status = 'DRAFT'
      );
    IF FOUND THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % v% exists with different content', 'SETUP_CONSULTATION_CANCELLED', 2;
    END IF;
  END IF;
  v_exists := NULL;


  SELECT subject_template, body_text_template, status
    INTO v_subject, v_body, v_status
  FROM admin_private.communication_templates
  WHERE template_key = 'SETUP_PREFERENCES_READY' AND version = 2;
  IF NOT FOUND THEN
    SELECT 1 INTO v_exists
    FROM admin_private.communication_templates
    WHERE template_key = 'SETUP_PREFERENCES_READY'
      AND version = 3
      AND subject_template = 'Your Telloya business preferences are ready to review'
      AND body_text_template = $body$Hello,

Your receptionist is taking shape! We've brought together your business information and preferences. Please review them in Setup Centre. Confirming your preferences does not take another payment or turn your receptionist on.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$
      AND status = 'DRAFT';
    IF v_exists IS NULL THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % base v% missing or drifted', 'SETUP_PREFERENCES_READY', 2;
    END IF;
  ELSE
    IF v_status IS DISTINCT FROM 'DRAFT'
       OR v_subject IS DISTINCT FROM 'Your Telloya business preferences are ready to review'
       OR v_body IS DISTINCT FROM $body$Hello,

Your receptionist is taking shape. We have brought together your business information and agreed preferences. Please review the details in Setup Centre so we can prepare your receptionist for the next stage.

Confirming your preferences does not turn the receptionist on and does not take a further payment.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$ THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % v% drifted from verified base', 'SETUP_PREFERENCES_READY', 2;
    END IF;
    SELECT 1 INTO v_exists
    FROM admin_private.communication_templates
    WHERE template_key = 'SETUP_PREFERENCES_READY'
      AND version = 3
      AND NOT (
        subject_template = 'Your Telloya business preferences are ready to review'
        AND body_text_template = $body$Hello,

Your receptionist is taking shape! We've brought together your business information and preferences. Please review them in Setup Centre. Confirming your preferences does not take another payment or turn your receptionist on.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$
        AND status = 'DRAFT'
      );
    IF FOUND THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % v% exists with different content', 'SETUP_PREFERENCES_READY', 3;
    END IF;
  END IF;
  v_exists := NULL;


  SELECT subject_template, body_text_template, status
    INTO v_subject, v_body, v_status
  FROM admin_private.communication_templates
  WHERE template_key = 'SETUP_PREFERENCES_CONFIRMED' AND version = 2;
  IF NOT FOUND THEN
    SELECT 1 INTO v_exists
    FROM admin_private.communication_templates
    WHERE template_key = 'SETUP_PREFERENCES_CONFIRMED'
      AND version = 3
      AND subject_template = 'Your Telloya business preferences are confirmed'
      AND body_text_template = $body$Hello,

Thanks for confirming your preferences. We'll use them to prepare your AI receptionist. Technical setup comes next. Your receptionist isn't operational yet, and no telephone number has been allocated.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$
      AND status = 'DRAFT';
    IF v_exists IS NULL THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % base v% missing or drifted', 'SETUP_PREFERENCES_CONFIRMED', 2;
    END IF;
  ELSE
    IF v_status IS DISTINCT FROM 'DRAFT'
       OR v_subject IS DISTINCT FROM 'Your Telloya business preferences are confirmed'
       OR v_body IS DISTINCT FROM $body$Hello,

Thank you. Your receptionist preferences are confirmed. Technical setup comes next. This is not yet an operational receptionist and no telephone number has been allocated.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$ THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % v% drifted from verified base', 'SETUP_PREFERENCES_CONFIRMED', 2;
    END IF;
    SELECT 1 INTO v_exists
    FROM admin_private.communication_templates
    WHERE template_key = 'SETUP_PREFERENCES_CONFIRMED'
      AND version = 3
      AND NOT (
        subject_template = 'Your Telloya business preferences are confirmed'
        AND body_text_template = $body$Hello,

Thanks for confirming your preferences. We'll use them to prepare your AI receptionist. Technical setup comes next. Your receptionist isn't operational yet, and no telephone number has been allocated.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$
        AND status = 'DRAFT'
      );
    IF FOUND THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % v% exists with different content', 'SETUP_PREFERENCES_CONFIRMED', 3;
    END IF;
  END IF;
  v_exists := NULL;


  SELECT subject_template, body_text_template, status
    INTO v_subject, v_body, v_status
  FROM admin_private.communication_templates
  WHERE template_key = 'TELLOYA_CONNECTION_READY' AND version = 1;
  IF NOT FOUND THEN
    SELECT 1 INTO v_exists
    FROM admin_private.communication_templates
    WHERE template_key = 'TELLOYA_CONNECTION_READY'
      AND version = 2
      AND subject_template = 'Your Telloya connection is ready to review'
      AND body_text_template = $body$Hello,

You're getting closer to using Telloya. Your connection guidance is ready to review in Setup Centre. Please follow the instructions for your chosen connection method. This update does not turn forwarding or live answering on.

Telloya$body$
      AND status = 'DRAFT';
    IF v_exists IS NULL THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % base v% missing or drifted', 'TELLOYA_CONNECTION_READY', 1;
    END IF;
  ELSE
    IF v_status IS DISTINCT FROM 'DRAFT'
       OR v_subject IS DISTINCT FROM 'Your Telloya connection is ready to review'
       OR v_body IS DISTINCT FROM $body$Hello,

Telloya has a connection update for you to review. This message does not turn forwarding on.

Telloya$body$ THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % v% drifted from verified base', 'TELLOYA_CONNECTION_READY', 1;
    END IF;
    SELECT 1 INTO v_exists
    FROM admin_private.communication_templates
    WHERE template_key = 'TELLOYA_CONNECTION_READY'
      AND version = 2
      AND NOT (
        subject_template = 'Your Telloya connection is ready to review'
        AND body_text_template = $body$Hello,

You're getting closer to using Telloya. Your connection guidance is ready to review in Setup Centre. Please follow the instructions for your chosen connection method. This update does not turn forwarding or live answering on.

Telloya$body$
        AND status = 'DRAFT'
      );
    IF FOUND THEN
      RAISE EXCEPTION 'telloya customer email copy proposal: % v% exists with different content', 'TELLOYA_CONNECTION_READY', 2;
    END IF;
  END IF;
  v_exists := NULL;

END;
$guard$;

INSERT INTO admin_private.communication_templates (
  template_key, version, name, subject_template, body_text_template, status, reason
)
SELECT
  'SETUP_ASSISTANCE_ACKNOWLEDGEMENT',
  3,
  'Setup assistance acknowledgement',
  'We''ve received your Telloya setup request',
  $body$Hello,

Thanks for asking for help with your setup. We're happy to help. Our setup team will review your details and get in touch using the information you provided. We'll agree any appointment with you separately; your receptionist is not answering calls yet.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$,
  'DRAFT',
  'Unapplied customer-copy DRAFT. Previous versions stay immutable. This insert does not approve the template or send mail.'
WHERE NOT EXISTS (
  SELECT 1
  FROM admin_private.communication_templates
  WHERE template_key = 'SETUP_ASSISTANCE_ACKNOWLEDGEMENT'
    AND version = 3
    AND subject_template = 'We''ve received your Telloya setup request'
    AND body_text_template = $body$Hello,

Thanks for asking for help with your setup. We're happy to help. Our setup team will review your details and get in touch using the information you provided. We'll agree any appointment with you separately; your receptionist is not answering calls yet.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$
    AND status = 'DRAFT'
);


INSERT INTO admin_private.communication_templates (
  template_key, version, name, subject_template, body_text_template, status, reason
)
SELECT
  'SETUP_CONSULTATION_ARRANGED',
  2,
  'Setup consultation arranged',
  'Your Telloya setup consultation is arranged',
  $body$Hello,

We're looking forward to helping you set up your Telloya receptionist. Your consultation is arranged for the time and method agreed with your setup team. You'll find the details in Setup Centre. This does not take a payment or activate your service.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$,
  'DRAFT',
  'Unapplied customer-copy DRAFT. Previous versions stay immutable. This insert does not approve the template or send mail.'
WHERE NOT EXISTS (
  SELECT 1
  FROM admin_private.communication_templates
  WHERE template_key = 'SETUP_CONSULTATION_ARRANGED'
    AND version = 2
    AND subject_template = 'Your Telloya setup consultation is arranged'
    AND body_text_template = $body$Hello,

We're looking forward to helping you set up your Telloya receptionist. Your consultation is arranged for the time and method agreed with your setup team. You'll find the details in Setup Centre. This does not take a payment or activate your service.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$
    AND status = 'DRAFT'
);


INSERT INTO admin_private.communication_templates (
  template_key, version, name, subject_template, body_text_template, status, reason
)
SELECT
  'SETUP_CONSULTATION_RESCHEDULED',
  2,
  'Setup consultation rescheduled',
  'Your Telloya setup consultation has been rescheduled',
  $body$Hello,

Your Telloya setup consultation has been moved to the new time agreed with your setup team. Please check Setup Centre for the updated details; the previous time no longer applies. Your service has not been activated.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$,
  'DRAFT',
  'Unapplied customer-copy DRAFT. Previous versions stay immutable. This insert does not approve the template or send mail.'
WHERE NOT EXISTS (
  SELECT 1
  FROM admin_private.communication_templates
  WHERE template_key = 'SETUP_CONSULTATION_RESCHEDULED'
    AND version = 2
    AND subject_template = 'Your Telloya setup consultation has been rescheduled'
    AND body_text_template = $body$Hello,

Your Telloya setup consultation has been moved to the new time agreed with your setup team. Please check Setup Centre for the updated details; the previous time no longer applies. Your service has not been activated.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$
    AND status = 'DRAFT'
);


INSERT INTO admin_private.communication_templates (
  template_key, version, name, subject_template, body_text_template, status, reason
)
SELECT
  'SETUP_CONSULTATION_CANCELLED',
  2,
  'Setup consultation cancelled',
  'Your Telloya setup consultation has been cancelled',
  $body$Hello,

Your setup consultation has been cancelled, but your questionnaire answers are safely saved. Your setup team will get in touch when a new conversation needs to be arranged.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$,
  'DRAFT',
  'Unapplied customer-copy DRAFT. Previous versions stay immutable. This insert does not approve the template or send mail.'
WHERE NOT EXISTS (
  SELECT 1
  FROM admin_private.communication_templates
  WHERE template_key = 'SETUP_CONSULTATION_CANCELLED'
    AND version = 2
    AND subject_template = 'Your Telloya setup consultation has been cancelled'
    AND body_text_template = $body$Hello,

Your setup consultation has been cancelled, but your questionnaire answers are safely saved. Your setup team will get in touch when a new conversation needs to be arranged.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$
    AND status = 'DRAFT'
);


INSERT INTO admin_private.communication_templates (
  template_key, version, name, subject_template, body_text_template, status, reason
)
SELECT
  'SETUP_PREFERENCES_READY',
  3,
  'Final preferences ready for review',
  'Your Telloya business preferences are ready to review',
  $body$Hello,

Your receptionist is taking shape! We've brought together your business information and preferences. Please review them in Setup Centre. Confirming your preferences does not take another payment or turn your receptionist on.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$,
  'DRAFT',
  'Unapplied customer-copy DRAFT. Previous versions stay immutable. This insert does not approve the template or send mail.'
WHERE NOT EXISTS (
  SELECT 1
  FROM admin_private.communication_templates
  WHERE template_key = 'SETUP_PREFERENCES_READY'
    AND version = 3
    AND subject_template = 'Your Telloya business preferences are ready to review'
    AND body_text_template = $body$Hello,

Your receptionist is taking shape! We've brought together your business information and preferences. Please review them in Setup Centre. Confirming your preferences does not take another payment or turn your receptionist on.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$
    AND status = 'DRAFT'
);


INSERT INTO admin_private.communication_templates (
  template_key, version, name, subject_template, body_text_template, status, reason
)
SELECT
  'SETUP_PREFERENCES_CONFIRMED',
  3,
  'Customer preferences confirmed',
  'Your Telloya business preferences are confirmed',
  $body$Hello,

Thanks for confirming your preferences. We'll use them to prepare your AI receptionist. Technical setup comes next. Your receptionist isn't operational yet, and no telephone number has been allocated.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$,
  'DRAFT',
  'Unapplied customer-copy DRAFT. Previous versions stay immutable. This insert does not approve the template or send mail.'
WHERE NOT EXISTS (
  SELECT 1
  FROM admin_private.communication_templates
  WHERE template_key = 'SETUP_PREFERENCES_CONFIRMED'
    AND version = 3
    AND subject_template = 'Your Telloya business preferences are confirmed'
    AND body_text_template = $body$Hello,

Thanks for confirming your preferences. We'll use them to prepare your AI receptionist. Technical setup comes next. Your receptionist isn't operational yet, and no telephone number has been allocated.

Your answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.

Telloya$body$
    AND status = 'DRAFT'
);


INSERT INTO admin_private.communication_templates (
  template_key, version, name, subject_template, body_text_template, status, reason
)
SELECT
  'TELLOYA_CONNECTION_READY',
  2,
  'Connection ready',
  'Your Telloya connection is ready to review',
  $body$Hello,

You're getting closer to using Telloya. Your connection guidance is ready to review in Setup Centre. Please follow the instructions for your chosen connection method. This update does not turn forwarding or live answering on.

Telloya$body$,
  'DRAFT',
  'Unapplied customer-copy DRAFT. Previous versions stay immutable. This insert does not approve the template or send mail.'
WHERE NOT EXISTS (
  SELECT 1
  FROM admin_private.communication_templates
  WHERE template_key = 'TELLOYA_CONNECTION_READY'
    AND version = 2
    AND subject_template = 'Your Telloya connection is ready to review'
    AND body_text_template = $body$Hello,

You're getting closer to using Telloya. Your connection guidance is ready to review in Setup Centre. Please follow the instructions for your chosen connection method. This update does not turn forwarding or live answering on.

Telloya$body$
    AND status = 'DRAFT'
);


-- PAYMENT_COMPOSE_PROPOSAL_BEGIN
CREATE OR REPLACE FUNCTION admin_private.telloya_payment_confirmation_compose_v1(
  p_origin text,
  p_plan_label text,
  p_plan_amount text,
  p_managed_amount text,
  p_guard_text text,
  p_total_amount text,
  p_receipt_ref text,
  p_customer_name text
) RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $fn$
DECLARE
  v_setup text;
  v_receipt text;
  v_greeting text;
  v_subject text := 'Your Telloya payment is confirmed';
  v_text text;
  v_html text;
  v_font text := '-apple-system, BlinkMacSystemFont, ''Segoe UI'', Roboto, Helvetica, Arial, sans-serif';
  v_forest text := '#10261F';
  v_green text := '#0A6E3C';
  v_name text;
BEGIN
  IF NOT admin_private.telloya_payment_confirmation_origin_ok_v1(p_origin) THEN
    RETURN NULL;
  END IF;
  IF p_plan_label IS NULL OR p_plan_amount IS NULL OR p_total_amount IS NULL OR p_receipt_ref IS NULL THEN
    RETURN NULL;
  END IF;
  v_setup := p_origin || '/portal/onboarding/setup';
  v_receipt := p_origin || '/portal/payments';
  v_name := nullif(btrim(coalesce(p_customer_name, '')), '');
  v_greeting := CASE WHEN v_name IS NULL THEN 'Hello,' ELSE 'Hello ' || v_name || ',' END;
  v_text := 'Telloya'
    || E'\n\nYour Telloya payment is confirmed'
    || E'\n\nTelloya — a ProfileRelaunch company'
    || E'\n\n' || v_greeting
    || E'\n\nThank you for choosing Telloya! Your payment is confirmed. Let''s get your receptionist ready for your business.'
    || E'\n\nPayment received: ' || p_total_amount
    || E'\n' || p_plan_label || ': ' || p_plan_amount
    || CASE
      WHEN nullif(btrim(coalesce(p_managed_amount, '')), '') IS NULL THEN ''
      ELSE E'\nManaged Business Number: ' || p_managed_amount
    END
    || CASE
      WHEN nullif(btrim(coalesce(p_guard_text, '')), '') IS NULL THEN ''
      ELSE E'\n' || p_guard_text
    END
    || E'\nReceipt reference: ' || p_receipt_ref
    || E'\n\nThe receptionist will not start answering calls until service setup and checks are complete.'
    || E'\n\nContinue your setup'
    || E'\n' || v_setup
    || E'\n\nView your receipt'
    || E'\n' || v_receipt
    || E'\n\nKind regards,'
    || E'\n\nThe Telloya team'
    || E'\n\nhttps://telloya.com'
    || E'\n\nTelloya is operated by ProfileRelaunch Ltd.'
    || E'\n\nCompany number 17520826. Registered in England and Wales.'
    || E'\n\nRegistered office: 71–75 Shelton Street, Covent Garden, London, WC2H 9JQ, United Kingdom'
    || E'\n\nFor your security, please never share passwords, verification codes or sign-in credentials.';
  v_html := '<!-- TELLOYA_PAYMENT_CONFIRMATION_V1 -->'
    || '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
    || '<meta name="viewport" content="width=device-width, initial-scale=1">'
    || '<title>Your Telloya payment is confirmed</title></head>'
    || '<body style="margin:0;padding:0;background-color:#F7F8F3;">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F7F8F3;">'
    || '<tr><td align="center" style="padding:24px 16px;">'
    || '<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background-color:#ffffff;">'
    || '<tr><td bgcolor="' || v_forest || '" style="background-color:' || v_forest
    || ';padding:20px 24px;"><img src="cid:telloya-logo" width="180" height="88" alt="Telloya" style="display:block;border:0;"></td></tr>'
    || '<tr><td style="padding:24px;font-family:' || v_font || ';color:' || v_forest || ';">'
    || '<p style="margin:0 0 16px 0;font-size:14px;color:#5D6D66;">Telloya — a ProfileRelaunch company</p>'
    || '<h1 style="margin:0 0 16px 0;font-size:24px;line-height:1.3;">Your Telloya payment is confirmed</h1>'
    || '<p style="margin:0 0 16px 0;font-size:16px;line-height:1.6;">' || admin_private.telloya_offer_html_v1(v_greeting) || '</p>'
    || '<p style="margin:0 0 16px 0;font-size:16px;line-height:1.6;">' || admin_private.telloya_offer_html_v1('Thank you for choosing Telloya! Your payment is confirmed. Let''s get your receptionist ready for your business.') || '</p>'
    || '<p style="margin:0 0 8px 0;font-size:16px;line-height:1.6;"><strong>Payment received:</strong> '
    || admin_private.telloya_offer_html_v1(p_total_amount) || '</p>'
    || '<p style="margin:0 0 8px 0;font-size:16px;line-height:1.6;">'
    || admin_private.telloya_offer_html_v1(p_plan_label) || ': '
    || admin_private.telloya_offer_html_v1(p_plan_amount) || '</p>'
    || CASE
      WHEN nullif(btrim(coalesce(p_managed_amount, '')), '') IS NULL THEN ''
      ELSE '<p style="margin:0 0 8px 0;font-size:16px;line-height:1.6;">Managed Business Number: '
        || admin_private.telloya_offer_html_v1(p_managed_amount) || '</p>'
    END
    || CASE
      WHEN nullif(btrim(coalesce(p_guard_text, '')), '') IS NULL THEN ''
      ELSE '<p style="margin:0 0 8px 0;font-size:16px;line-height:1.6;">'
        || admin_private.telloya_offer_html_v1(p_guard_text) || '</p>'
    END
    || '<p style="margin:0 0 16px 0;font-size:16px;line-height:1.6;">Receipt reference: '
    || admin_private.telloya_offer_html_v1(p_receipt_ref) || '</p>'
    || '<p style="margin:0 0 16px 0;font-size:16px;line-height:1.6;">The receptionist will not start answering calls until service setup and checks are complete.</p>'
    || '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px 0;"><tr><td bgcolor="'
    || v_green || '" style="border-radius:4px;background-color:' || v_green || ';">'
    || '<a href="' || admin_private.telloya_offer_html_v1(v_setup)
    || '" style="display:inline-block;padding:14px 22px;font-family:' || v_font
    || ';font-size:16px;line-height:1.4;font-weight:700;color:#ffffff;text-decoration:none;">Continue your setup</a></td></tr></table>'
    || '<p style="margin:0 0 16px 0;font-size:16px;line-height:1.6;"><a href="'
    || admin_private.telloya_offer_html_v1(v_receipt)
    || '" style="color:' || v_green || ';">View your receipt</a></p>'
    || '<p style="margin:0 0 8px 0;font-size:16px;line-height:1.6;">Kind regards,</p>'
    || '<p style="margin:0 0 16px 0;font-size:16px;line-height:1.6;">The Telloya team</p>'
    || '<p style="margin:0;font-size:12px;line-height:1.5;color:#5D6D66;">Telloya is operated by ProfileRelaunch Ltd. Company number 17520826. Registered in England and Wales. Registered office: 71–75 Shelton Street, Covent Garden, London, WC2H 9JQ, United Kingdom</p>'
    || '</td></tr></table></td></tr></table></body></html>';
  RETURN jsonb_build_object('subject', v_subject, 'text', v_text, 'html', v_html);
END;
$fn$;
-- PAYMENT_COMPOSE_PROPOSAL_END

-- OFFER_COMPOSE_PROPOSAL_BEGIN
CREATE OR REPLACE FUNCTION admin_private.telloya_offer_compose_v1(
  p_enquiry_ref text,
  p_customer_name text,
  p_plan_label text,
  p_minutes_text text,
  p_base_price text,
  p_guard_text text,
  p_total_price text,
  p_custom_notes text,
  p_draft_estimate boolean,
  p_review_href text,
  p_managed_text text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $fn$
DECLARE
  v_greeting text;
  v_subject text;
  v_text text;
  v_html text;
  v_name text;
  v_notes text;
  v_href text;
  v_is_draft boolean;
  v_draft_banner text := 'Illustrative draft — not an approved offer; no email sent';
  v_portal_no_link text := 'Sign in to the Customer Portal to review your offer when it is issued. This is not a payment link.';
  v_security text := 'For your security, please never share passwords, verification codes or sign-in credentials.';
  v_font text := '-apple-system, BlinkMacSystemFont, ''Segoe UI'', Roboto, Helvetica, Arial, sans-serif';
  v_forest text := '#10261F';
  v_green text := '#0A6E3C';
  v_paper text := '#F7F8F3';
  v_muted text := '#5D6D66';
  v_mist text := '#A8B8B0';
  v_cta text;
  v_title text;
BEGIN
  v_name := nullif(btrim(coalesce(p_customer_name, '')), '');
  v_greeting := CASE
    WHEN v_name IS NULL THEN 'Hello,'
    ELSE 'Hello ' || v_name || ','
  END;
  v_notes := nullif(btrim(coalesce(p_custom_notes, '')), '');
  v_href := nullif(btrim(coalesce(p_review_href, '')), '');
  v_is_draft := coalesce(p_draft_estimate, false);
  v_title := CASE WHEN v_is_draft THEN 'Draft Telloya proposal' ELSE 'Your Telloya proposal' END;
  v_subject := CASE
    WHEN v_is_draft THEN '[Draft estimate] Your Telloya proposal — ' || p_enquiry_ref
    ELSE 'Your Telloya proposal — ' || p_enquiry_ref
  END;
  -- Customer-facing plain text must not expose the internal composer identifier.
  v_text := 'Telloya'
    || E'\n\n' || v_title
    || CASE WHEN v_is_draft THEN E'\n\n' || v_draft_banner ELSE '' END
    || E'\n\nTelloya — a ProfileRelaunch company'
    || E'\n\n' || v_greeting
    || E'\n\n' || CASE
      WHEN v_is_draft THEN 'Here''s an illustrative proposal based on the details you''ve shared.'
      ELSE 'Thank you for sharing your requirements. We''ve put together your Telloya proposal for you to review.'
    END
    || E'\n\nYour offer summary'
    || E'\nPlan: ' || p_plan_label
    || E'\nIncluded minutes: ' || p_minutes_text
    || E'\nMonthly Telloya amount: ' || p_base_price
    || E'\nRelaunch Guard: ' || p_guard_text
    || CASE
      WHEN admin_private.telloya_offer_managed_display_v1(p_managed_text) IS NULL THEN ''
      ELSE E'\nManaged Business Number: ' || admin_private.telloya_offer_managed_display_v1(p_managed_text)
    END
    || E'\nRecurring monthly total: ' || p_total_price
    || CASE WHEN v_notes IS NULL THEN '' ELSE E'\n\nCustom details: ' || v_notes END
    || E'\n\nStandard setup is included. One operating location and one receptionist number apply on standard tiers.'
    || E'\n\nOverage, if offered, needs your authenticated opt-in and a spending cap before any extra charge.'
    || E'\n\nNext steps'
    || E'\n- Review the offer in the Customer Portal.'
    || E'\n- Request changes, or accept the versioned service agreement and recurring payment consent.'
    || E'\n- Continue to secure payment when that step is available.'
    || CASE
      WHEN v_href IS NOT NULL THEN
        E'\n\nReview your offer'
        || E'\n' || v_href
        || E'\n\nThis link is not a payment link.'
      ELSE
        E'\n\n' || v_portal_no_link
    END
    || E'\n\nKind regards,'
    || E'\n\nThe Telloya team'
    || E'\n\nEnquiry: ' || p_enquiry_ref
    || E'\n\nhttps://telloya.com'
    || E'\n\nTelloya is operated by ProfileRelaunch Ltd.'
    || E'\n\nCompany number 17520826. Registered in England and Wales.'
    || E'\n\nRegistered office: 71–75 Shelton Street, Covent Garden, London, WC2H 9JQ, United Kingdom'
    || E'\n\n' || v_security;

  IF v_href IS NOT NULL THEN
    v_cta := '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px 0;border-collapse:collapse;"><tr><td bgcolor="'
      || v_green || '" style="border-radius:4px;background-color:' || v_green || ';"><a href="'
      || admin_private.telloya_offer_html_v1(v_href)
      || '" style="display:inline-block;padding:14px 22px;font-family:' || v_font
      || ';font-size:16px;line-height:1.4;font-weight:700;color:#ffffff;background-color:' || v_green
      || ';text-decoration:none;">Review your offer</a></td></tr></table>'
      || '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest
      || ';">This link is not a payment link.</p>';
  ELSE
    v_cta := '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest
      || ';">' || admin_private.telloya_offer_html_v1(v_portal_no_link) || '</p>';
  END IF;

  v_html := '<!-- TELLOYA_OFFER_COMPOSER_CONTRACT_V2 -->'
    || '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
    || '<meta name="viewport" content="width=device-width, initial-scale=1">'
    || '<title>' || admin_private.telloya_offer_html_v1(v_title) || '</title>'
    || '<!--[if mso]><style type="text/css">body, table, td { font-family: Arial, Helvetica, sans-serif !important; }</style><![endif]-->'
    || '<style>@media only screen and (max-width:620px){.email-container{width:100%!important;}.email-pad{padding-left:20px!important;padding-right:20px!important;}}</style>'
    || '</head><body style="margin:0;padding:0;background-color:' || v_paper || ';">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background-color:'
    || v_paper || ';border-collapse:collapse;"><tr><td align="center" style="padding:24px 12px;">'
    || '<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="email-container" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid '
    || v_mist || ';border-collapse:collapse;">'
    || '<tr><td class="email-pad" bgcolor="' || v_forest || '" style="padding:28px 36px;background-color:' || v_forest || ';">'
    || '<img src="cid:telloya-logo" alt="Telloya" width="180" height="88" '
    || 'style="display:block;width:180px;height:auto;max-width:100%;border:0;outline:none;text-decoration:none;" />'
    || '</td></tr>'
    || '<tr><td class="email-pad" style="padding:20px 36px 8px 36px;font-family:' || v_font || ';">'
    || '<h1 style="margin:0;font-size:22px;line-height:1.35;font-weight:700;color:' || v_forest || ';">'
    || admin_private.telloya_offer_html_v1(v_title) || '</h1></td></tr>'
    || '<tr><td class="email-pad" style="padding:16px 36px 8px 36px;">'
    || CASE
      WHEN v_is_draft THEN
        '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest || ';">'
        || admin_private.telloya_offer_html_v1(v_draft_banner) || '</p>'
      ELSE ''
    END
    || '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest
    || ';">Telloya — a ProfileRelaunch company</p>'
    || '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest
    || ';">' || admin_private.telloya_offer_html_v1(v_greeting) || '</p>'
    || '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest
    || ';">' || admin_private.telloya_offer_html_v1(
      CASE
        WHEN v_is_draft THEN 'Here''s an illustrative proposal based on the details you''ve shared.'
        ELSE 'Thank you for sharing your requirements. We''ve put together your Telloya proposal for you to review.'
      END
    ) || '</p>'
    || '<h2 style="margin:0 0 12px 0;font-family:' || v_font || ';font-size:16px;line-height:1.4;font-weight:700;color:' || v_forest
    || ';">Your offer summary</h2>'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:0 0 20px 0;border-collapse:collapse;background-color:'
    || v_paper || ';border:1px solid ' || v_mist || ';"><tr><td style="padding:16px 18px;">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">'
    || '<tr><td style="padding:8px 0;font-family:' || v_font || ';font-size:13px;line-height:1.5;color:' || v_muted
    || ';border-bottom:1px solid ' || v_mist || ';width:48%;">Plan</td>'
    || '<td style="padding:8px 0;font-family:' || v_font || ';font-size:15px;line-height:1.5;font-weight:400;color:' || v_forest
    || ';border-bottom:1px solid ' || v_mist || ';text-align:right;">' || admin_private.telloya_offer_html_v1(p_plan_label) || '</td></tr>'
    || '<tr><td style="padding:8px 0;font-family:' || v_font || ';font-size:13px;line-height:1.5;color:' || v_muted
    || ';border-bottom:1px solid ' || v_mist || ';width:48%;">Included minutes</td>'
    || '<td style="padding:8px 0;font-family:' || v_font || ';font-size:15px;line-height:1.5;font-weight:400;color:' || v_forest
    || ';border-bottom:1px solid ' || v_mist || ';text-align:right;">' || admin_private.telloya_offer_html_v1(p_minutes_text) || '</td></tr>'
    || '<tr><td style="padding:8px 0;font-family:' || v_font || ';font-size:13px;line-height:1.5;color:' || v_muted
    || ';border-bottom:1px solid ' || v_mist || ';width:48%;">Monthly Telloya amount</td>'
    || '<td style="padding:8px 0;font-family:' || v_font || ';font-size:15px;line-height:1.5;font-weight:400;color:' || v_forest
    || ';border-bottom:1px solid ' || v_mist || ';text-align:right;">' || admin_private.telloya_offer_html_v1(p_base_price) || '</td></tr>'
    || '<tr><td style="padding:8px 0;font-family:' || v_font || ';font-size:13px;line-height:1.5;color:' || v_muted
    || ';border-bottom:1px solid ' || v_mist || ';width:48%;">Relaunch Guard</td>'
    || '<td style="padding:8px 0;font-family:' || v_font || ';font-size:15px;line-height:1.5;font-weight:400;color:' || v_forest
    || ';border-bottom:1px solid ' || v_mist || ';text-align:right;">' || admin_private.telloya_offer_html_v1(p_guard_text) || '</td></tr>'
    || CASE
      WHEN admin_private.telloya_offer_managed_display_v1(p_managed_text) IS NULL THEN ''
      ELSE '<tr><td style="padding:8px 0;font-family:' || v_font || ';font-size:13px;line-height:1.5;color:' || v_muted
        || ';border-bottom:1px solid ' || v_mist || ';width:48%;">Managed Business Number</td>'
        || '<td style="padding:8px 0;font-family:' || v_font || ';font-size:15px;line-height:1.5;font-weight:400;color:' || v_forest
        || ';border-bottom:1px solid ' || v_mist || ';text-align:right;">' || admin_private.telloya_offer_html_v1(admin_private.telloya_offer_managed_display_v1(p_managed_text)) || '</td></tr>'
    END
    || '<tr><td style="padding:8px 0;font-family:' || v_font || ';font-size:13px;line-height:1.5;color:' || v_muted
    || ';border-bottom:1px solid ' || v_mist || ';width:48%;">Recurring monthly total</td>'
    || '<td style="padding:8px 0;font-family:' || v_font || ';font-size:18px;line-height:1.5;font-weight:700;color:' || v_forest
    || ';border-bottom:1px solid ' || v_mist || ';text-align:right;">' || admin_private.telloya_offer_html_v1(p_total_price) || '</td></tr>'
    || '</table></td></tr></table>'
    || CASE
      WHEN v_notes IS NULL THEN ''
      ELSE '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest
        || ';">Custom details: ' || admin_private.telloya_offer_html_v1(v_notes) || '</p>'
    END
    || '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest
    || ';">Standard setup is included. One operating location and one receptionist number apply on standard tiers.</p>'
    || '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest
    || ';">Overage, if offered, needs your authenticated opt-in and a spending cap before any extra charge.</p>'
    || '<h2 style="margin:0 0 8px 0;font-family:' || v_font || ';font-size:16px;line-height:1.4;font-weight:700;color:' || v_forest
    || ';">Next steps</h2>'
    || '<ul style="margin:0 0 16px 0;padding:0 0 0 20px;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest || ';">'
    || '<li style="margin:0 0 6px 0;">Review the offer in the Customer Portal.</li>'
    || '<li style="margin:0 0 6px 0;">Request changes, or accept the versioned service agreement and recurring payment consent.</li>'
    || '<li style="margin:0 0 6px 0;">Continue to secure payment when that step is available.</li>'
    || '</ul>'
    || v_cta
    || '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest || ';">Kind regards,</p>'
    || '<p style="margin:0 0 16px 0;font-family:' || v_font || ';font-size:16px;line-height:1.6;color:' || v_forest || ';">The Telloya team</p>'
    || '</td></tr>'
    || '<tr><td class="email-pad" style="padding:20px 36px 28px 36px;border-top:1px solid ' || v_mist
    || ';font-family:' || v_font || ';background-color:' || v_paper || ';">'
    || '<p style="margin:0 0 6px 0;font-size:13px;line-height:1.5;color:' || v_muted || ';">Enquiry: '
    || admin_private.telloya_offer_html_v1(p_enquiry_ref) || '</p>'
    || '<p style="margin:0 0 6px 0;font-size:14px;line-height:1.5;font-weight:700;color:' || v_forest || ';">Telloya</p>'
    || '<p style="margin:0 0 6px 0;font-size:13px;line-height:1.5;color:' || v_muted
    || ';">Your AI Receptionist — operated by ProfileRelaunch Ltd</p>'
    || '<p style="margin:0 0 8px 0;font-size:13px;line-height:1.5;"><a href="https://telloya.com" style="color:'
    || v_green || ';text-decoration:underline;">telloya.com</a></p>'
    || '<p style="margin:0 0 6px 0;font-size:12px;line-height:1.5;color:' || v_muted
    || ';">Telloya is operated by ProfileRelaunch Ltd.</p>'
    || '<p style="margin:0 0 6px 0;font-size:12px;line-height:1.5;color:' || v_muted
    || ';">Company number 17520826. Registered in England and Wales.</p>'
    || '<p style="margin:0 0 6px 0;font-size:12px;line-height:1.5;color:' || v_muted
    || ';">Registered office: 71–75 Shelton Street, Covent Garden, London, WC2H 9JQ, United Kingdom</p>'
    || '<p style="margin:8px 0 0 0;font-size:12px;line-height:1.5;color:' || v_muted || ';">'
    || admin_private.telloya_offer_html_v1(v_security) || '</p>'
    || '</td></tr></table></td></tr></table></body></html>';

  RETURN jsonb_build_object(
    'subject', v_subject,
    'text', v_text,
    'html', v_html,
    'composerVersion', 2,
    'composerContract', admin_private.telloya_offer_composer_contract_id_v1()
  );
END;
$fn$;
-- OFFER_COMPOSE_PROPOSAL_END

COMMIT;
