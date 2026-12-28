-- Source-only. Do not apply without owner approval. Do not apply to Production.
-- Never replay 20261228120000. Never replay 20261227160000. Never replay
-- 20261227140000. Never replay 20261227120000.
-- CREATE OR REPLACE of customer_portal_linked_action_status_v1 so a fulfilled
-- evidence request projects as a completed portal message even when the linked
-- COMMUNICATION_ACCESS action remains OPEN. Cancelled evidence requests project
-- as cancelled. Pending, expired, declined and completed customer_actions keep
-- their existing mapping. Historical communication and evidence rows are not
-- rewritten. Action identifiers are not returned. This does not activate a
-- service, grant Google access, send mail, or take payment.

CREATE OR REPLACE FUNCTION admin_private.customer_portal_linked_action_status_v1(
  p_customer uuid,
  p_action_id uuid
) RETURNS text
LANGUAGE sql
STABLE
SET search_path=''
AS $$
  SELECT CASE
    WHEN a.kind = 'COMMUNICATION_ACCESS' AND er.status = 'FULFILLED' THEN 'complete'
    WHEN a.status = 'COMPLETED' THEN 'complete'
    WHEN a.status = 'DECLINED' THEN 'declined'
    WHEN a.status = 'REVOKED' OR (a.kind = 'COMMUNICATION_ACCESS' AND er.status = 'CANCELLED') THEN 'cancelled'
    WHEN a.status = 'OPEN' AND a.expires_at <= clock_timestamp() THEN 'expired'
    WHEN a.status = 'OPEN' THEN 'pending'
    ELSE NULL
  END
  FROM public.customer_actions a
  LEFT JOIN public.evidence_requests er
    ON er.id = a.evidence_request_id
   AND er.case_id = a.case_id
  WHERE a.id = p_action_id
    AND a.customer_id = p_customer;
$$;

REVOKE ALL ON FUNCTION admin_private.customer_portal_linked_action_status_v1(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
