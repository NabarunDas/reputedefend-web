-- Source-only. Do not apply without owner approval. Do not apply to Production.
-- Never replay 20261227160000. Never replay 20261227140000. Never replay 20261227120000.
-- Projects a customer-safe linked actionStatus on each communication entry from
-- that row's communications.customer_action_id and customer_actions.status.
-- Conversation-level latest-action status is not applied to a later team
-- message that does not own the action. Closed conversations are not treated
-- as completed actions. Historical communication rows are not rewritten.
-- Action identifiers are not returned. This does not activate a service, grant
-- Google access, send mail, or take payment.

CREATE FUNCTION admin_private.customer_portal_linked_action_status_v1(
  p_customer uuid,
  p_action_id uuid
) RETURNS text
LANGUAGE sql
STABLE
SET search_path=''
AS $$
  SELECT CASE
    WHEN a.status = 'COMPLETED' THEN 'complete'
    WHEN a.status = 'DECLINED' THEN 'declined'
    WHEN a.status = 'REVOKED' THEN 'cancelled'
    WHEN a.status = 'OPEN' AND a.expires_at <= clock_timestamp() THEN 'expired'
    WHEN a.status = 'OPEN' THEN 'pending'
    ELSE NULL
  END
  FROM public.customer_actions a
  WHERE a.id = p_action_id
    AND a.customer_id = p_customer;
$$;

CREATE OR REPLACE FUNCTION admin_private.customer_portal_message_entries_v1(
  p_customer uuid,
  p_conversation uuid,
  p_communication uuid
) RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path=''
AS $$
  WITH raw AS (
    SELECT
      comm.id AS entry_id,
      'ProfileRelaunch'::text AS role,
      coalesce(comm.delivered_at, comm.provider_accepted_at, comm.queued_at, comm.created_at) AS activity_at,
      nullif(btrim(comm.subject), '') AS subject,
      comm.body_text AS body,
      CASE comm.delivery_status
        WHEN 'DELIVERED' THEN 'Delivered by email'
        WHEN 'PROVIDER_ACCEPTED' THEN 'Accepted by the email provider. Delivery is not confirmed.'
        ELSE NULL
      END AS delivery,
      admin_private.customer_portal_linked_action_status_v1(p_customer, comm.customer_action_id) AS action_status
    FROM public.communications comm
    WHERE admin_private.customer_portal_outbound_visible_v1(comm, p_customer) IS TRUE
      AND (
        (
          p_conversation IS NOT NULL
          AND comm.conversation_id = p_conversation
          AND comm.case_id = (
            SELECT conv.case_id FROM public.conversations conv WHERE conv.id = p_conversation
          )
        )
        OR (p_communication IS NOT NULL AND comm.id = p_communication AND comm.conversation_id IS NULL)
      )
    UNION ALL
    SELECT
      msg.id,
      'From your verified email address'::text,
      coalesce(msg.received_at, msg.created_at),
      nullif(btrim(msg.subject), ''),
      msg.body_text,
      NULL::text,
      NULL::text
    FROM public.conversation_messages msg
    WHERE p_conversation IS NOT NULL
      AND msg.conversation_id = p_conversation
      AND admin_private.customer_portal_inbound_visible_v1(msg, p_customer) IS TRUE
  ),
  ranked AS (
    SELECT *, row_number() OVER (ORDER BY activity_at DESC, entry_id DESC) AS rn, count(*) OVER () AS total
    FROM raw
  ),
  page AS (
    SELECT * FROM ranked WHERE rn <= 50
  )
  SELECT jsonb_build_object(
    'entries', coalesce((
      SELECT jsonb_agg(
        jsonb_strip_nulls(jsonb_build_object(
          'role', role,
          'at', activity_at,
          'subject', subject,
          'body', body,
          'delivery', delivery,
          'actionStatus', action_status
        ))
        ORDER BY activity_at ASC, entry_id ASC
      )
      FROM page
    ), '[]'::jsonb),
    'complete', coalesce((SELECT bool_and(total <= 50) FROM page), true)
  );
$$;

DROP FUNCTION IF EXISTS admin_private.customer_portal_message_threads_v1(uuid);

CREATE FUNCTION admin_private.customer_portal_message_threads_v1(p_customer uuid)
RETURNS TABLE (
  selector text,
  subject text,
  case_reference text,
  business_name text,
  location_name text,
  activity_at timestamptz,
  state_label text,
  preview text,
  action_status text
)
LANGUAGE sql
STABLE
SET search_path=''
AS $$
  WITH visible_outbound AS (
    SELECT
      comm.id,
      comm.conversation_id,
      comm.case_id,
      comm.customer_action_id,
      comm.subject,
      comm.body_text,
      coalesce(comm.delivered_at, comm.provider_accepted_at, comm.queued_at, comm.created_at) AS activity_at
    FROM public.communications comm
    WHERE admin_private.customer_portal_outbound_visible_v1(comm, p_customer) IS TRUE
  ),
  visible_inbound AS (
    SELECT
      msg.id,
      msg.conversation_id,
      msg.subject,
      msg.body_text,
      coalesce(msg.received_at, msg.created_at) AS activity_at
    FROM public.conversation_messages msg
    WHERE admin_private.customer_portal_inbound_visible_v1(msg, p_customer) IS TRUE
  ),
  conversation_threads AS (
    SELECT
      admin_private.customer_portal_message_selector_v1('mc-', conv.id) AS selector,
      coalesce(nullif(btrim(latest.subject), ''), 'Message') AS subject,
      parent_case.public_ref AS case_reference,
      biz.display_name AS business_name,
      loc.location_name AS location_name,
      latest.activity_at,
      CASE conv.state
        WHEN 'OPEN' THEN 'Open conversation'
        ELSE 'Previous conversation'
      END AS state_label,
      left(btrim(regexp_replace(latest.body_text, '[[:space:]]+', ' ', 'g')), 180) AS preview,
      admin_private.customer_portal_linked_action_status_v1(p_customer, linked_action.customer_action_id) AS action_status
    FROM public.conversations conv
    JOIN public.cases parent_case ON parent_case.id = conv.case_id AND parent_case.customer_id = p_customer
    JOIN public.businesses biz ON biz.id = parent_case.business_id
    JOIN public.locations loc ON loc.id = parent_case.location_id AND loc.business_id = parent_case.business_id
    JOIN LATERAL (
      SELECT entry.activity_at, entry.subject, entry.body_text
      FROM (
        SELECT outbound.activity_at, outbound.subject, outbound.body_text, outbound.id
        FROM visible_outbound outbound
        WHERE outbound.conversation_id = conv.id
          AND outbound.case_id = conv.case_id
        UNION ALL
        SELECT inbound.activity_at, inbound.subject, inbound.body_text, inbound.id
        FROM visible_inbound inbound
        WHERE inbound.conversation_id = conv.id
      ) entry
      ORDER BY entry.activity_at DESC, entry.id DESC
      LIMIT 1
    ) latest ON true
    LEFT JOIN LATERAL (
      SELECT outbound.customer_action_id
      FROM visible_outbound outbound
      WHERE outbound.conversation_id = conv.id
        AND outbound.case_id = conv.case_id
        AND outbound.customer_action_id IS NOT NULL
      ORDER BY outbound.activity_at DESC, outbound.id DESC
      LIMIT 1
    ) linked_action ON true
    WHERE conv.state IN ('OPEN', 'CLOSED')
      AND (conv.customer_id IS NULL OR conv.customer_id = p_customer)
  ),
  standalone AS (
    SELECT
      admin_private.customer_portal_message_selector_v1('mm-', outbound.id) AS selector,
      coalesce(nullif(btrim(outbound.subject), ''), 'Message') AS subject,
      parent_case.public_ref AS case_reference,
      biz.display_name AS business_name,
      loc.location_name AS location_name,
      outbound.activity_at,
      'Message from ProfileRelaunch'::text AS state_label,
      left(btrim(regexp_replace(outbound.body_text, '[[:space:]]+', ' ', 'g')), 180) AS preview,
      admin_private.customer_portal_linked_action_status_v1(p_customer, outbound.customer_action_id) AS action_status
    FROM visible_outbound outbound
    LEFT JOIN public.cases parent_case ON parent_case.id = outbound.case_id AND parent_case.customer_id = p_customer
    LEFT JOIN public.businesses biz ON biz.id = parent_case.business_id
    LEFT JOIN public.locations loc ON loc.id = parent_case.location_id AND loc.business_id = parent_case.business_id
    WHERE outbound.conversation_id IS NULL
  )
  SELECT * FROM conversation_threads
  UNION ALL
  SELECT * FROM standalone;
$$;

CREATE OR REPLACE FUNCTION public.customer_portal_messages_v1(
  p_token_hash text,
  p_before_time timestamptz,
  p_before_selector text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $list$
DECLARE
  v_customer uuid;
  result jsonb;
BEGIN
  SELECT customer_id INTO v_customer FROM admin_private.customer_portal_actor_v1(p_token_hash);
  IF v_customer IS NULL THEN RETURN NULL; END IF;
  IF (p_before_time IS NULL) IS DISTINCT FROM (p_before_selector IS NULL) THEN RETURN NULL; END IF;
  IF p_before_selector IS NOT NULL AND p_before_selector !~ '^(mc|mm)-[a-f0-9]{64}$' THEN RETURN NULL; END IF;
  WITH page AS (
    SELECT
      thread.selector,
      thread.subject,
      thread.case_reference,
      thread.business_name,
      thread.location_name,
      thread.activity_at,
      thread.state_label,
      thread.preview,
      thread.action_status,
      row_number() OVER (ORDER BY thread.activity_at DESC, thread.selector DESC) AS rn,
      count(*) OVER () AS total
    FROM admin_private.customer_portal_message_threads_v1(v_customer) thread
    WHERE p_before_time IS NULL
      OR (thread.activity_at, thread.selector) < (p_before_time, p_before_selector)
    ORDER BY thread.activity_at DESC, thread.selector DESC
    LIMIT 21
  )
  SELECT jsonb_build_object(
    'threads', coalesce((
      SELECT jsonb_agg(
        jsonb_strip_nulls(jsonb_build_object(
          'selector', selector,
          'subject', subject,
          'caseReference', case_reference,
          'businessName', business_name,
          'locationName', location_name,
          'activityAt', activity_at,
          'state', state_label,
          'preview', preview,
          'actionStatus', action_status
        ))
        ORDER BY rn
      )
      FROM page
      WHERE rn <= 20
    ), '[]'::jsonb),
    'complete', NOT EXISTS (SELECT 1 FROM page WHERE rn = 21),
    'nextCursor', (
      SELECT CASE
        WHEN EXISTS (SELECT 1 FROM page WHERE rn = 21)
          THEN jsonb_build_object('activityAt', activity_at, 'selector', selector)
        ELSE NULL
      END
      FROM page
      WHERE rn = 20
    )
  ) INTO result;
  RETURN jsonb_strip_nulls(result);
END;
$list$;

CREATE OR REPLACE FUNCTION public.customer_portal_message_v1(p_token_hash text, p_selector text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $one$
DECLARE
  v_customer uuid;
  conv_id uuid;
  comm_id uuid;
  header record;
  entries jsonb;
BEGIN
  SELECT customer_id INTO v_customer FROM admin_private.customer_portal_actor_v1(p_token_hash);
  IF v_customer IS NULL THEN RETURN NULL; END IF;
  IF p_selector IS NULL OR p_selector !~ '^(mc|mm)-[a-f0-9]{64}$' THEN
    RETURN jsonb_build_object('found', false);
  END IF;
  IF p_selector LIKE 'mc-%' THEN
    SELECT conv.id INTO conv_id
    FROM public.conversations conv
    JOIN public.cases parent_case ON parent_case.id = conv.case_id
    WHERE parent_case.customer_id = v_customer
      AND conv.state IN ('OPEN', 'CLOSED')
      AND (conv.customer_id IS NULL OR conv.customer_id = v_customer)
      AND admin_private.customer_portal_message_selector_v1('mc-', conv.id) = p_selector;
  ELSE
    SELECT comm.id INTO comm_id
    FROM public.communications comm
    WHERE comm.conversation_id IS NULL
      AND admin_private.customer_portal_outbound_visible_v1(comm, v_customer) IS TRUE
      AND admin_private.customer_portal_message_selector_v1('mm-', comm.id) = p_selector;
  END IF;
  IF conv_id IS NULL AND comm_id IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;
  SELECT * INTO header
  FROM admin_private.customer_portal_message_threads_v1(v_customer) thread
  WHERE thread.selector = p_selector;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false);
  END IF;
  entries := admin_private.customer_portal_message_entries_v1(v_customer, conv_id, comm_id);
  RETURN jsonb_build_object(
    'found', true,
    'thread', jsonb_strip_nulls(jsonb_build_object(
      'selector', header.selector,
      'subject', header.subject,
      'caseReference', header.case_reference,
      'businessName', header.business_name,
      'locationName', header.location_name,
      'activityAt', header.activity_at,
      'state', header.state_label,
      'preview', header.preview,
      'actionStatus', header.action_status,
      'entries', entries->'entries',
      'complete', coalesce((entries->>'complete')::boolean, false)
    ))
  );
END;
$one$;

REVOKE ALL ON FUNCTION admin_private.customer_portal_linked_action_status_v1(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.customer_portal_message_entries_v1(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION admin_private.customer_portal_message_threads_v1(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.customer_portal_messages_v1(text, timestamptz, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.customer_portal_message_v1(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_messages_v1(text, timestamptz, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.customer_portal_message_v1(text, text) TO service_role;
