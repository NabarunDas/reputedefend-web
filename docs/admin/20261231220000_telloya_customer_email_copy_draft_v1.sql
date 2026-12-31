-- Unapplied DRAFT proposal only. Do not apply to DEV or Production from this PR.
-- Do not approve, select, or dispatch these rows. Do not rewrite
-- 20261204200000, 20261209160000, 20261220190000, 20261221180000, or 20261223200000.
-- Owner apply checklist:
-- 1. Independent review of this file and the matching TypeScript composers.
-- 2. Confirm TELLOYA_OFFER contract id, fingerprint, operator, sign-off, prices,
--    trusted link, managed-number and legal/security markers are unchanged.
-- 3. Apply once to canonical DEV if approved. Never replay. Do not apply to Production
--    until a separate production change is authorised.
-- 4. Approve catalogue versions only through the existing settings command.
-- 5. Do not relabel historic TELLOYA_ACTIVATION_CONFIRMATION v1/v2/v3.

BEGIN;

INSERT INTO admin_private.communication_templates (
  template_key, version, name, subject_template, body_text_template, status, reason
)
SELECT
  template.template_key,
  COALESCE(template.version, 0) + 1,
  template.name,
  CASE template.template_key
    WHEN 'SETUP_ASSISTANCE_ACKNOWLEDGEMENT' THEN 'We''ve received your Telloya setup request'
    WHEN 'SETUP_CONSULTATION_ARRANGED' THEN 'Your Telloya setup consultation is arranged'
    WHEN 'SETUP_CONSULTATION_RESCHEDULED' THEN 'Your Telloya setup consultation has been rescheduled'
    WHEN 'SETUP_CONSULTATION_CANCELLED' THEN 'Your Telloya setup consultation has been cancelled'
    WHEN 'SETUP_PREFERENCES_READY' THEN 'Your Telloya business preferences are ready to review'
    WHEN 'SETUP_PREFERENCES_CONFIRMED' THEN 'Your Telloya business preferences are confirmed'
    WHEN 'TELLOYA_CONNECTION_READY' THEN 'Your Telloya connection is ready to review'
    ELSE template.subject_template
  END,
  CASE template.template_key
    WHEN 'SETUP_ASSISTANCE_ACKNOWLEDGEMENT' THEN
      E'Hello,\n\nThanks for asking for help with your setup. We''re happy to help. Our setup team will review your details and get in touch using the information you provided. We''ll agree any appointment with you separately; your receptionist is not answering calls yet.\n\nYour answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.\n\nTelloya'
    WHEN 'SETUP_CONSULTATION_ARRANGED' THEN
      E'Hello,\n\nWe''re looking forward to helping you set up your Telloya receptionist. Your consultation is arranged for the time and method agreed with your setup team. You''ll find the details in Setup Centre. This does not take a payment or activate your service.\n\nYour answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.\n\nTelloya'
    WHEN 'SETUP_CONSULTATION_RESCHEDULED' THEN
      E'Hello,\n\nYour Telloya setup consultation has been moved to the new time agreed with your setup team. Please check Setup Centre for the updated details; the previous time no longer applies. Your service has not been activated.\n\nYour answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.\n\nTelloya'
    WHEN 'SETUP_CONSULTATION_CANCELLED' THEN
      E'Hello,\n\nYour setup consultation has been cancelled, but your questionnaire answers are safely saved. Your setup team will get in touch when a new conversation needs to be arranged.\n\nYour answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.\n\nTelloya'
    WHEN 'SETUP_PREFERENCES_READY' THEN
      E'Hello,\n\nYour receptionist is taking shape! We''ve brought together your business information and preferences. Please review them in Setup Centre. Confirming your preferences does not take another payment or turn your receptionist on.\n\nYour answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.\n\nTelloya'
    WHEN 'SETUP_PREFERENCES_CONFIRMED' THEN
      E'Hello,\n\nThanks for confirming your preferences. We''ll use them to prepare your AI receptionist. Technical setup comes next. Your receptionist isn''t operational yet, and no telephone number has been allocated.\n\nYour answers are used to personalise and operate your AI receptionist. How we handle personal information — including processing by service providers — is described in our privacy notice.\n\nTelloya'
    WHEN 'TELLOYA_CONNECTION_READY' THEN
      E'Hello,\n\nYou''re getting closer to using Telloya. Your connection guidance is ready to review in Setup Centre. Please follow the instructions for your chosen connection method. This update does not turn forwarding or live answering on.\n\nTelloya'
    ELSE template.body_text_template
  END,
  'DRAFT',
  'Unapplied customer-copy DRAFT. Previous versions stay immutable. This insert does not approve the template or send mail.'
FROM (
  SELECT DISTINCT ON (template_key)
    template_key, version, name, subject_template, body_text_template
  FROM admin_private.communication_templates
  WHERE template_key IN (
    'SETUP_ASSISTANCE_ACKNOWLEDGEMENT',
    'SETUP_CONSULTATION_ARRANGED',
    'SETUP_CONSULTATION_RESCHEDULED',
    'SETUP_CONSULTATION_CANCELLED',
    'SETUP_PREFERENCES_READY',
    'SETUP_PREFERENCES_CONFIRMED',
    'TELLOYA_CONNECTION_READY'
  )
  ORDER BY template_key, version DESC
) AS template
ON CONFLICT (template_key, version) DO NOTHING;

-- Payment confirmation live queue composer is SQL. After this function is applied,
-- insert the following paragraph after the greeting and before the payment summary:
-- Thank you for choosing Telloya! Your payment is confirmed. Let's get your receptionist ready for your business.
-- Keep subject, live-off sentence, totals, receipt reference, Continue your setup,
-- View your receipt, operator, legal and security markers unchanged.

-- Offer SQL fallback: after greeting, insert issued opening
-- "Thank you for sharing your requirements. We've put together your Telloya proposal for you to review."
-- or draft opening "Here's an illustrative proposal based on the details you've shared."
-- Keep TELLOYA_OFFER_COMPOSER_CONTRACT_V2, fingerprint, subject, operator, prices,
-- managed-number, next-step meaning, "This link is not a payment link.", sign-off.

COMMIT;
