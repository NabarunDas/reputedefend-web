-- Gate B G-B-09 follow-up: evidence-upload begin receipt replay must not
-- treat historic success as fresh authority after the current case, request,
-- action, item or pending version is no longer eligible.
--
-- Source-only. Do not apply without owner approval. Do not apply to Production.
-- Never replay 20270101200000. Never replay 20270101180000.
-- Preserve current signatures, role grants, SECURITY DEFINER, empty
-- search_path, original request fingerprint/receipt lock, audit and version
-- behaviour. Do not rewrite historical rows. Do not reset customer data.
-- Do not switch buckets. Do not enable MONITORING_PERSISTENCE_ENABLED.
--
-- Already-issued presigned POST leases can remain valid until expiry. This
-- overlay does not invent a provider-side overwrite guarantee.

BEGIN;

CREATE FUNCTION admin_private.customer_evidence_begin_cached_current_v1(
  p_cached jsonb,
  p_actor uuid,
  p_action_id uuid,
  p_portal boolean,
  p_customer_id uuid,
  p_evidence_request uuid,
  p_reference text,
  p_selector text,
  p_item_title text,
  p_filename text,
  p_content_type text,
  p_size bigint,
  p_bucket text
) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a public.customer_actions; cs public.cases; req public.evidence_requests;
  d public.case_documents; v public.case_document_versions;
  v_case uuid; v_version_id uuid; v_document_id uuid;
BEGIN
  IF p_cached IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  IF p_cached->>'status' IS DISTINCT FROM 'success' THEN RETURN p_cached; END IF;
  IF p_actor IS NULL
    OR p_filename IS NULL OR p_content_type IS NULL OR p_size IS NULL OR p_bucket IS NULL
    OR nullif(p_cached->>'storageKey', '') IS NULL
    OR nullif(p_cached->>'storageBucket', '') IS NULL
  THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;

  IF p_cached ? 'versionId' AND nullif(p_cached->>'versionId', '') IS NOT NULL THEN
    BEGIN
      v_version_id := (p_cached->>'versionId')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END;
  END IF;
  IF p_cached ? 'documentId' AND nullif(p_cached->>'documentId', '') IS NOT NULL THEN
    BEGIN
      v_document_id := (p_cached->>'documentId')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END;
  END IF;

  IF p_portal THEN
    IF p_customer_id IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    v_case := admin_private.customer_portal_owned_case_v1(p_customer_id, p_reference);
    IF v_case IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    SELECT * INTO cs FROM public.cases WHERE id = v_case AND customer_id = p_customer_id FOR UPDATE;
    IF cs.id IS NULL OR cs.status IN ('CLOSED', 'CANCELLED') THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    SELECT * INTO req FROM public.evidence_requests
      WHERE id = admin_private.customer_portal_evidence_selector_v1(cs.id, p_selector)
      FOR UPDATE;
    IF req.id IS NULL OR req.case_id <> cs.id OR req.status <> 'OPEN' THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
  ELSE
    IF p_action_id IS NULL OR p_evidence_request IS NULL THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    SELECT * INTO a FROM public.customer_actions WHERE id = p_action_id;
    IF a.id IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
    SELECT * INTO cs FROM public.cases WHERE id = a.case_id FOR UPDATE;
    IF cs.id IS NULL OR cs.status IN ('CLOSED', 'CANCELLED') THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    SELECT * INTO req FROM public.evidence_requests WHERE id = p_evidence_request FOR UPDATE;
    IF NOT admin_private.customer_action_may_use_evidence_request_v1(a, req, cs) THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
  END IF;

  IF p_item_title IS NOT NULL THEN
    IF btrim(p_item_title) = '' OR char_length(btrim(p_item_title)) > 200 THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM unnest(string_to_array(req.title, '; ')) AS parts(part)
      WHERE btrim(parts.part) = btrim(p_item_title)
    ) OR (
      SELECT count(*) FROM unnest(string_to_array(req.title, '; ')) AS parts(part)
      WHERE btrim(parts.part) <> ''
    ) > 16 THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(req.id::text || ':customer-evidence', 0));

  SELECT cv.* INTO v
  FROM public.case_document_versions cv
  WHERE cv.storage_key = p_cached->>'storageKey'
    AND cv.storage_bucket = p_cached->>'storageBucket'
    AND (v_version_id IS NULL OR cv.id = v_version_id)
  ORDER BY cv.created_at, cv.id
  LIMIT 1
  FOR UPDATE;
  IF v.id IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  IF v.upload_status = 'UPLOADED' THEN RETURN jsonb_build_object('status', 'conflict'); END IF;
  IF v.upload_status IS DISTINCT FROM 'PENDING_UPLOAD' THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  SELECT * INTO d FROM public.case_documents WHERE id = v.document_id FOR UPDATE;
  IF d.id IS NULL OR d.case_id IS DISTINCT FROM cs.id THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF v_document_id IS NOT NULL AND v.document_id IS DISTINCT FROM v_document_id THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF v.submission_source IS DISTINCT FROM 'CUSTOMER'
    OR v.customer_evidence_request_id IS DISTINCT FROM req.id
    OR v.original_filename IS DISTINCT FROM btrim(p_filename)
    OR v.declared_content_type IS DISTINCT FROM p_content_type
    OR v.declared_size_bytes IS DISTINCT FROM p_size
    OR v.storage_bucket IS DISTINCT FROM p_bucket
    OR v.storage_key IS DISTINCT FROM p_cached->>'storageKey'
  THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;

  IF p_portal THEN
    IF v.portal_submission IS NOT TRUE
      OR v.customer_action_id IS NOT NULL
      OR v.created_by IS DISTINCT FROM p_actor
    THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  ELSE
    IF v.customer_action_id IS DISTINCT FROM a.id
      OR v.portal_submission IS TRUE
      OR v.created_by IS DISTINCT FROM p_actor
    THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  END IF;

  IF p_item_title IS NOT NULL THEN
    IF coalesce(v.evidence_item_title, d.title) IS DISTINCT FROM btrim(p_item_title) THEN
      RETURN jsonb_build_object('status', 'unavailable');
    END IF;
  END IF;

  RETURN p_cached;
END; $$;
REVOKE ALL ON FUNCTION admin_private.customer_evidence_begin_cached_current_v1(
  jsonb, uuid, uuid, boolean, uuid, uuid, text, text, text, text, text, bigint, text
) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.customer_evidence_begin_v1(
  p_token_hash text, p_request uuid, p_evidence_request uuid,
  p_filename text, p_content_type text, p_size bigint, p_bucket text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a public.customer_actions; sess admin_private.customer_action_sessions;
  cs public.cases; req public.evidence_requests; d public.case_documents; existing public.case_document_versions;
  actor uuid; fp text; cached jsonb; result jsonb; version_id uuid; object_key text; version_no integer; abandoned uuid;
BEGIN
  a := admin_private.customer_case_access_action_v1(p_token_hash);
  IF a.id IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  SELECT * INTO sess FROM admin_private.customer_action_sessions WHERE token_hash = p_token_hash AND expires_at > now();
  IF sess.token_hash IS NULL OR sess.action_id <> a.id THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  actor := sess.auth_user_id;
  IF p_request IS NULL OR p_evidence_request IS NULL OR p_filename IS NULL OR p_content_type IS NULL OR p_size IS NULL OR p_bucket IS NULL
    OR length(p_bucket) NOT BETWEEN 3 AND 63
    OR p_size < 1 OR p_size > 10485760
    OR NOT admin_private.evidence_extension_ok_v1(p_filename, p_content_type)
    THEN RETURN jsonb_build_object('status', 'invalid'); END IF;
  fp := md5(jsonb_build_array(p_evidence_request, btrim(p_filename), p_content_type, p_size, p_bucket, 'begin')::text);
  cached := admin_private.customer_evidence_receipt_v1(actor, p_request, fp);
  IF cached IS NOT NULL THEN
    RETURN admin_private.customer_evidence_begin_cached_current_v1(
      cached, actor, a.id, false, a.customer_id, p_evidence_request, NULL, NULL, NULL,
      p_filename, p_content_type, p_size, p_bucket
    );
  END IF;
  SELECT * INTO cs FROM public.cases WHERE id = a.case_id FOR UPDATE;
  IF cs.id IS NULL OR cs.status IN ('CLOSED', 'CANCELLED') THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  SELECT * INTO req FROM public.evidence_requests WHERE id = p_evidence_request FOR UPDATE;
  IF NOT admin_private.customer_action_may_use_evidence_request_v1(a, req, cs) THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(req.id::text || ':customer-evidence', 0));
  SELECT v.* INTO existing
  FROM public.case_document_versions v
  WHERE v.customer_evidence_request_id = req.id
    AND v.submission_source = 'CUSTOMER'
    AND v.upload_status IN ('PENDING_UPLOAD', 'UPLOADED')
  ORDER BY v.created_at, v.id
  LIMIT 1
  FOR UPDATE;
  IF existing.upload_status = 'UPLOADED' THEN RETURN jsonb_build_object('status', 'conflict'); END IF;
  IF existing.upload_status = 'PENDING_UPLOAD'
    AND existing.customer_action_id = a.id
    AND existing.original_filename = btrim(p_filename)
    AND existing.declared_content_type = p_content_type
    AND existing.declared_size_bytes = p_size
    AND existing.storage_bucket = p_bucket
  THEN
    SELECT * INTO d FROM public.case_documents WHERE id = existing.document_id;
    result := jsonb_build_object(
      'status', 'success', 'documentId', d.id, 'versionId', existing.id, 'versionNumber', existing.version_number,
      'storageKey', existing.storage_key, 'storageBucket', existing.storage_bucket,
      'contentType', existing.declared_content_type, 'maxBytes', 10485760
    );
    INSERT INTO admin_private.customer_evidence_upload_receipts VALUES (p_request, actor, fp, result, now());
    RETURN result;
  END IF;
  IF existing.upload_status = 'PENDING_UPLOAD' THEN
    UPDATE public.case_document_versions
      SET upload_status = 'FAILED'
      WHERE id = existing.id AND upload_status = 'PENDING_UPLOAD';
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'conflict'); END IF;
    INSERT INTO public.case_document_events(case_id, document_id, version_id, actor_id, event, details)
    VALUES (cs.id, existing.document_id, existing.id, actor, 'UPLOAD_FAILED', jsonb_build_object(
      'versionNumber', existing.version_number, 'source', 'CUSTOMER_CASE_ACCESS', 'reason', 'RESTARTED_BEFORE_FINALIZE'
    ));
    abandoned := existing.id;
    SELECT * INTO d FROM public.case_documents WHERE id = existing.document_id FOR UPDATE;
  ELSE
    SELECT doc.* INTO d
    FROM public.case_documents doc
    WHERE doc.evidence_request_id = req.id
      AND EXISTS (
        SELECT 1 FROM public.case_document_versions v
        WHERE v.document_id = doc.id AND v.submission_source = 'CUSTOMER'
      )
    ORDER BY doc.created_at, doc.id
    LIMIT 1
    FOR UPDATE;
    IF d.id IS NULL THEN
      INSERT INTO public.case_documents(case_id, evidence_request_id, title, created_by)
      VALUES (cs.id, req.id, req.title, actor) RETURNING * INTO d;
    END IF;
  END IF;
  SELECT coalesce(max(version_number), 0) + 1 INTO version_no FROM public.case_document_versions WHERE document_id = d.id;
  version_id := gen_random_uuid();
  object_key := 'cases/' || cs.id::text || '/documents/' || d.id::text || '/versions/' || version_id::text;
  INSERT INTO public.case_document_versions(
    id, document_id, version_number, original_filename, declared_content_type, declared_size_bytes,
    storage_provider, storage_bucket, storage_key, created_by,
    submission_source, customer_action_id, customer_evidence_request_id
  ) VALUES (
    version_id, d.id, version_no, btrim(p_filename), p_content_type, p_size, 'S3', p_bucket, object_key, actor,
    'CUSTOMER', a.id, req.id
  );
  INSERT INTO public.case_document_events(case_id, document_id, version_id, actor_id, event, details)
  VALUES (cs.id, d.id, version_id, actor, 'UPLOAD_BEGUN', jsonb_build_object(
    'versionNumber', version_no, 'contentType', p_content_type, 'sizeBytes', p_size, 'source', 'CUSTOMER_CASE_ACCESS'
  ));
  PERFORM admin_private.write_record_audit_v1(
    actor, 'EVIDENCE_CHANGED', 'success', cs.id, p_request, 'case',
    'Customer evidence upload started',
    jsonb_build_object(
      'operation', 'begin', 'source', 'CUSTOMER_CASE_ACCESS', 'documentId', d.id, 'versionId', version_id
    ) || CASE WHEN abandoned IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('abandonedVersionId', abandoned) END
  );
  result := jsonb_build_object(
    'status', 'success', 'documentId', d.id, 'versionId', version_id, 'versionNumber', version_no,
    'storageKey', object_key, 'storageBucket', p_bucket, 'contentType', p_content_type, 'maxBytes', 10485760
  );
  INSERT INTO admin_private.customer_evidence_upload_receipts VALUES (p_request, actor, fp, result, now());
  RETURN result;
END; $$;

CREATE OR REPLACE FUNCTION public.customer_evidence_begin_v2(
  p_token_hash text, p_request uuid, p_evidence_request uuid, p_item_title text,
  p_filename text, p_content_type text, p_size bigint, p_bucket text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a public.customer_actions; sess admin_private.customer_action_sessions;
  cs public.cases; req public.evidence_requests; d public.case_documents; existing public.case_document_versions;
  actor uuid; fp text; cached jsonb; result jsonb; version_id uuid; object_key text; version_no integer; abandoned uuid;
BEGIN
  a := admin_private.customer_case_access_action_v1(p_token_hash);
  IF a.id IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  SELECT * INTO sess FROM admin_private.customer_action_sessions WHERE token_hash = p_token_hash AND expires_at > now();
  IF sess.token_hash IS NULL OR sess.action_id <> a.id THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  actor := sess.auth_user_id;
  IF p_request IS NULL OR p_evidence_request IS NULL OR p_item_title IS NULL OR btrim(p_item_title) = ''
    OR char_length(btrim(p_item_title)) > 200 OR p_filename IS NULL OR p_content_type IS NULL OR p_size IS NULL OR p_bucket IS NULL
    OR length(p_bucket) NOT BETWEEN 3 AND 63
    OR p_size < 1 OR p_size > 10485760
    OR NOT admin_private.evidence_extension_ok_v1(p_filename, p_content_type)
    THEN RETURN jsonb_build_object('status', 'invalid'); END IF;
  fp := md5(jsonb_build_array(p_evidence_request, btrim(p_item_title), btrim(p_filename), p_content_type, p_size, p_bucket, 'begin_v2')::text);
  cached := admin_private.customer_evidence_receipt_v1(actor, p_request, fp);
  IF cached IS NOT NULL THEN
    RETURN admin_private.customer_evidence_begin_cached_current_v1(
      cached, actor, a.id, false, a.customer_id, p_evidence_request, NULL, NULL, btrim(p_item_title),
      p_filename, p_content_type, p_size, p_bucket
    );
  END IF;
  SELECT * INTO cs FROM public.cases WHERE id = a.case_id FOR UPDATE;
  IF cs.id IS NULL OR cs.status IN ('CLOSED', 'CANCELLED') THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  SELECT * INTO req FROM public.evidence_requests WHERE id = p_evidence_request FOR UPDATE;
  IF NOT admin_private.customer_action_may_use_evidence_request_v1(a, req, cs) THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM unnest(string_to_array(req.title, '; ')) AS parts(part)
    WHERE btrim(parts.part) = btrim(p_item_title)
  ) OR (
    SELECT count(*) FROM unnest(string_to_array(req.title, '; ')) AS parts(part)
    WHERE btrim(parts.part) <> ''
  ) > 16 THEN RETURN jsonb_build_object('status','invalid'); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(req.id::text || ':customer-evidence', 0));
  SELECT v.* INTO existing
  FROM public.case_document_versions v
  JOIN public.case_documents doc ON doc.id = v.document_id
  WHERE v.customer_evidence_request_id = req.id
    AND coalesce(v.evidence_item_title, doc.title) = btrim(p_item_title)
    AND v.submission_source = 'CUSTOMER'
    AND v.upload_status IN ('PENDING_UPLOAD', 'UPLOADED')
  ORDER BY v.created_at, v.id
  LIMIT 1
  FOR UPDATE;
  IF existing.upload_status = 'UPLOADED' THEN RETURN jsonb_build_object('status', 'conflict'); END IF;
  IF existing.upload_status = 'PENDING_UPLOAD'
    AND existing.customer_action_id = a.id
    AND existing.original_filename = btrim(p_filename)
    AND existing.declared_content_type = p_content_type
    AND existing.declared_size_bytes = p_size
    AND existing.storage_bucket = p_bucket
  THEN
    SELECT * INTO d FROM public.case_documents WHERE id = existing.document_id;
    result := jsonb_build_object(
      'status', 'success', 'documentId', d.id, 'versionId', existing.id, 'versionNumber', existing.version_number,
      'storageKey', existing.storage_key, 'storageBucket', existing.storage_bucket,
      'contentType', existing.declared_content_type, 'maxBytes', 10485760
    );
    INSERT INTO admin_private.customer_evidence_upload_receipts VALUES (p_request, actor, fp, result, now());
    RETURN result;
  END IF;
  IF existing.upload_status = 'PENDING_UPLOAD' THEN
    UPDATE public.case_document_versions
      SET upload_status = 'FAILED'
      WHERE id = existing.id AND upload_status = 'PENDING_UPLOAD';
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'conflict'); END IF;
    INSERT INTO public.case_document_events(case_id, document_id, version_id, actor_id, event, details)
    VALUES (cs.id, existing.document_id, existing.id, actor, 'UPLOAD_FAILED', jsonb_build_object(
      'versionNumber', existing.version_number, 'source', 'CUSTOMER_CASE_ACCESS', 'reason', 'RESTARTED_BEFORE_FINALIZE'
    ));
    abandoned := existing.id;
    SELECT * INTO d FROM public.case_documents WHERE id = existing.document_id FOR UPDATE;
  ELSE
    INSERT INTO public.case_documents(case_id, evidence_request_id, title, created_by)
    VALUES (cs.id, req.id, btrim(p_item_title), actor)
    RETURNING * INTO d;
  END IF;
  SELECT coalesce(max(version_number), 0) + 1 INTO version_no FROM public.case_document_versions WHERE document_id = d.id;
  version_id := gen_random_uuid();
  object_key := 'cases/' || cs.id::text || '/documents/' || d.id::text || '/versions/' || version_id::text;
  INSERT INTO public.case_document_versions(
    id, document_id, version_number, original_filename, declared_content_type, declared_size_bytes,
    storage_provider, storage_bucket, storage_key, created_by,
    submission_source, customer_action_id, customer_evidence_request_id, evidence_item_title
  ) VALUES (
    version_id, d.id, version_no, btrim(p_filename), p_content_type, p_size, 'S3', p_bucket, object_key, actor,
    'CUSTOMER', a.id, req.id, btrim(p_item_title)
  );
  INSERT INTO public.case_document_events(case_id, document_id, version_id, actor_id, event, details)
  VALUES (cs.id, d.id, version_id, actor, 'UPLOAD_BEGUN', jsonb_build_object(
    'versionNumber', version_no, 'contentType', p_content_type, 'sizeBytes', p_size, 'source', 'CUSTOMER_CASE_ACCESS'
  ));
  PERFORM admin_private.write_record_audit_v1(
    actor, 'EVIDENCE_CHANGED', 'success', cs.id, p_request, 'case',
    'Customer evidence upload started',
    jsonb_build_object(
      'operation', 'begin', 'source', 'CUSTOMER_CASE_ACCESS', 'documentId', d.id, 'versionId', version_id
    ) || CASE WHEN abandoned IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('abandonedVersionId', abandoned) END
  );
  result := jsonb_build_object(
    'status', 'success', 'documentId', d.id, 'versionId', version_id, 'versionNumber', version_no,
    'storageKey', object_key, 'storageBucket', p_bucket, 'contentType', p_content_type, 'maxBytes', 10485760
  );
  INSERT INTO admin_private.customer_evidence_upload_receipts VALUES (p_request, actor, fp, result, now());
  RETURN result;
END; $$;

CREATE OR REPLACE FUNCTION public.customer_portal_evidence_begin_v1(
  p_token_hash text, p_request uuid, p_reference text, p_selector text,
  p_filename text, p_content_type text, p_size bigint, p_bucket text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_customer uuid; v_auth uuid; v_email text; v_case uuid;
  cs public.cases; req public.evidence_requests; d public.case_documents; existing public.case_document_versions;
  fp text; cached jsonb; result jsonb; version_id uuid; object_key text; version_no integer; abandoned uuid;
BEGIN
  SELECT customer_id, auth_user_id, email INTO v_customer, v_auth, v_email
  FROM admin_private.customer_portal_actor_v1(p_token_hash);
  IF v_customer IS NULL OR v_auth IS NULL THEN RETURN NULL; END IF;
  IF p_request IS NULL OR p_filename IS NULL OR p_content_type IS NULL OR p_size IS NULL OR p_bucket IS NULL
    OR length(p_bucket) NOT BETWEEN 3 AND 63
    OR p_size < 1 OR p_size > 10485760
    OR NOT admin_private.evidence_extension_ok_v1(p_filename, p_content_type)
    THEN RETURN jsonb_build_object('status', 'invalid'); END IF;
  fp := md5(jsonb_build_array(p_reference, p_selector, btrim(p_filename), p_content_type, p_size, p_bucket, 'portal-begin')::text);
  cached := admin_private.customer_evidence_receipt_v1(v_auth, p_request, fp);
  IF cached IS NOT NULL THEN
    RETURN admin_private.customer_evidence_begin_cached_current_v1(
      cached, v_auth, NULL, true, v_customer, NULL, p_reference, p_selector, NULL,
      p_filename, p_content_type, p_size, p_bucket
    );
  END IF;
  v_case := admin_private.customer_portal_owned_case_v1(v_customer, p_reference);
  IF v_case IS NULL THEN RETURN jsonb_build_object('status', 'unavailable'); END IF;
  SELECT * INTO cs FROM public.cases WHERE id = v_case AND customer_id = v_customer FOR UPDATE;
  IF cs.id IS NULL OR cs.status IN ('CLOSED', 'CANCELLED') THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  SELECT * INTO req FROM public.evidence_requests
    WHERE id = admin_private.customer_portal_evidence_selector_v1(cs.id, p_selector)
    FOR UPDATE;
  IF req.id IS NULL OR req.case_id <> cs.id OR req.status <> 'OPEN' THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(req.id::text || ':customer-evidence', 0));
  SELECT v.* INTO existing
  FROM public.case_document_versions v
  WHERE v.customer_evidence_request_id = req.id
    AND v.submission_source = 'CUSTOMER'
    AND v.upload_status IN ('PENDING_UPLOAD', 'UPLOADED')
  ORDER BY v.created_at, v.id
  LIMIT 1
  FOR UPDATE;
  IF existing.upload_status = 'UPLOADED' THEN RETURN jsonb_build_object('status', 'conflict'); END IF;
  IF existing.upload_status = 'PENDING_UPLOAD'
    AND existing.portal_submission IS TRUE
    AND existing.customer_action_id IS NULL
    AND existing.created_by = v_auth
    AND existing.original_filename = btrim(p_filename)
    AND existing.declared_content_type = p_content_type
    AND existing.declared_size_bytes = p_size
    AND existing.storage_bucket = p_bucket
  THEN
    SELECT * INTO d FROM public.case_documents WHERE id = existing.document_id;
    result := jsonb_build_object(
      'status', 'success',
      'storageKey', existing.storage_key,
      'storageBucket', existing.storage_bucket,
      'contentType', existing.declared_content_type,
      'maxBytes', 10485760
    );
    INSERT INTO admin_private.customer_evidence_upload_receipts VALUES (p_request, v_auth, fp, result, now());
    RETURN result;
  END IF;
  IF existing.upload_status = 'PENDING_UPLOAD' THEN
    UPDATE public.case_document_versions
      SET upload_status = 'FAILED'
      WHERE id = existing.id AND upload_status = 'PENDING_UPLOAD';
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'conflict'); END IF;
    INSERT INTO public.case_document_events(case_id, document_id, version_id, actor_id, event, details)
    VALUES (cs.id, existing.document_id, existing.id, v_auth, 'UPLOAD_FAILED', jsonb_build_object(
      'versionNumber', existing.version_number, 'source', 'CUSTOMER_PORTAL', 'reason', 'RESTARTED_BEFORE_FINALIZE'
    ));
    abandoned := existing.id;
    SELECT * INTO d FROM public.case_documents WHERE id = existing.document_id FOR UPDATE;
  ELSE
    SELECT doc.* INTO d
    FROM public.case_documents doc
    WHERE doc.evidence_request_id = req.id
      AND EXISTS (
        SELECT 1 FROM public.case_document_versions v
        WHERE v.document_id = doc.id AND v.submission_source = 'CUSTOMER'
      )
    ORDER BY doc.created_at, doc.id
    LIMIT 1
    FOR UPDATE;
    IF d.id IS NULL THEN
      INSERT INTO public.case_documents(case_id, evidence_request_id, title, created_by)
      VALUES (cs.id, req.id, req.title, v_auth) RETURNING * INTO d;
    END IF;
  END IF;
  SELECT coalesce(max(version_number), 0) + 1 INTO version_no
  FROM public.case_document_versions WHERE document_id = d.id;
  version_id := gen_random_uuid();
  object_key := 'cases/' || cs.id::text || '/documents/' || d.id::text || '/versions/' || version_id::text;
  INSERT INTO public.case_document_versions(
    id, document_id, version_number, original_filename, declared_content_type, declared_size_bytes,
    storage_provider, storage_bucket, storage_key, created_by,
    submission_source, customer_action_id, customer_evidence_request_id, portal_submission
  ) VALUES (
    version_id, d.id, version_no, btrim(p_filename), p_content_type, p_size, 'S3', p_bucket, object_key, v_auth,
    'CUSTOMER', NULL, req.id, true
  );
  INSERT INTO public.case_document_events(case_id, document_id, version_id, actor_id, event, details)
  VALUES (cs.id, d.id, version_id, v_auth, 'UPLOAD_BEGUN', jsonb_build_object(
    'versionNumber', version_no, 'contentType', p_content_type, 'sizeBytes', p_size, 'source', 'CUSTOMER_PORTAL'
  ));
  PERFORM admin_private.write_record_audit_v1(
    v_auth, 'EVIDENCE_CHANGED', 'success', cs.id, p_request, 'case',
    'Customer evidence upload started',
    jsonb_build_object('operation', 'begin', 'source', 'CUSTOMER_PORTAL', 'documentId', d.id, 'versionId', version_id)
      || CASE WHEN abandoned IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('abandonedVersionId', abandoned) END
  );
  result := jsonb_build_object(
    'status', 'success',
    'storageKey', object_key,
    'storageBucket', p_bucket,
    'contentType', p_content_type,
    'maxBytes', 10485760
  );
  INSERT INTO admin_private.customer_evidence_upload_receipts VALUES (p_request, v_auth, fp, result, now());
  RETURN result;
END; $$;

REVOKE ALL ON FUNCTION public.customer_evidence_begin_v1(text, uuid, uuid, text, text, bigint, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.customer_evidence_begin_v1(text, uuid, uuid, text, text, bigint, text)
  TO service_role;
REVOKE ALL ON FUNCTION public.customer_evidence_begin_v2(text, uuid, uuid, text, text, text, bigint, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.customer_evidence_begin_v2(text, uuid, uuid, text, text, text, bigint, text)
  TO service_role;
REVOKE ALL ON FUNCTION public.customer_portal_evidence_begin_v1(text, uuid, text, text, text, text, bigint, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_portal_evidence_begin_v1(text, uuid, text, text, text, text, bigint, text)
  TO service_role;

COMMIT;
