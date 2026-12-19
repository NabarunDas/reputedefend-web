-- Executable assertions for the Telloya connectionPreference / forwardingSupport validator.
-- Not a migration. A failing assertion RAISE EXCEPTION and aborts the script.
-- The runner applies schema migrations first, then this file, on a disposable database.

CREATE SCHEMA IF NOT EXISTS telloya_enquiry_connection_preference_test;

CREATE OR REPLACE FUNCTION telloya_enquiry_connection_preference_test.assert_valid(
  p_name text,
  p_data jsonb,
  p_manual boolean,
  p_expected boolean
) RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  actual boolean;
BEGIN
  actual := admin_private.valid_enquiry_v1(p_data, p_manual);
  IF actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'ASSERTION FAILED [%]: expected % but valid_enquiry_v1 returned %', p_name, p_expected, actual;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION telloya_enquiry_connection_preference_test.telloya(p_extra jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'source','telloya',
    'fullName','Jane Doe',
    'email','jane@example.co.uk',
    'phone','+44 7700 900123',
    'businessName','Jane Plumbing',
    'country','United Kingdom',
    'trade','Plumbing',
    'locations','',
    'websiteUrl','',
    'product','telloya',
    'missedCallProblem','',
    'phoneSetup','',
    'contactPreference','',
    'details','Interested in Telloya.',
    'privacyAccepted', true
  ) || p_extra;
$$;

CREATE OR REPLACE FUNCTION telloya_enquiry_connection_preference_test.relaunch(p_extra jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'source','homepage',
    'fullName','John Smith',
    'email','john@example.com',
    'phone','+44 20 1234 5678',
    'businessName','Example Business Ltd',
    'country','United Kingdom',
    'service','relaunch',
    'subject','general-question',
    'details','Need help with my business profile.',
    'websiteUrl','',
    'businessProfileUrl','',
    'reviewUrl','',
    'informationAccurate', false,
    'privacyAccepted', false
  ) || p_extra;
$$;

-- Historical payloads omit both keys (pre-#609).
SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'historical Telloya payload without connection fields',
  telloya_enquiry_connection_preference_test.telloya(),
  false,
  true
);

-- Feature-flag off: telloyaEnquiryToPayload() always emits empty strings.
SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'flag-off empty connectionPreference and forwardingSupport',
  telloya_enquiry_connection_preference_test.telloya('{"connectionPreference":"","forwardingSupport":""}'::jsonb),
  false,
  true
);

SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'flag-off empty strings with a plan tier',
  telloya_enquiry_connection_preference_test.telloya('{
    "planTier":"growth",
    "guardInterested":false,
    "overageInterested":false,
    "connectionPreference":"",
    "forwardingSupport":""
  }'::jsonb),
  false,
  true
);

-- Feature-flag on: each allowed enum, including empty string independently.
SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'flag-on existing + yes',
  telloya_enquiry_connection_preference_test.telloya('{"connectionPreference":"existing","forwardingSupport":"yes"}'::jsonb),
  false,
  true
);

SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'flag-on managed + no',
  telloya_enquiry_connection_preference_test.telloya('{"connectionPreference":"managed","forwardingSupport":"no"}'::jsonb),
  false,
  true
);

SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'flag-on unsure + unsure',
  telloya_enquiry_connection_preference_test.telloya('{"connectionPreference":"unsure","forwardingSupport":"unsure"}'::jsonb),
  false,
  true
);

SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'only connectionPreference present',
  telloya_enquiry_connection_preference_test.telloya('{"connectionPreference":"managed"}'::jsonb),
  false,
  true
);

SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'only forwardingSupport present',
  telloya_enquiry_connection_preference_test.telloya('{"forwardingSupport":"yes"}'::jsonb),
  false,
  true
);

-- Personalised demo plus connection fields.
SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'personalised-demo with managed connection',
  telloya_enquiry_connection_preference_test.telloya('{
    "requestIntent":"personalised-demo",
    "connectionPreference":"managed",
    "forwardingSupport":"unsure"
  }'::jsonb),
  false,
  true
);

SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'personalised-demo with flag-off empty strings',
  telloya_enquiry_connection_preference_test.telloya('{
    "requestIntent":"personalised-demo",
    "connectionPreference":"",
    "forwardingSupport":""
  }'::jsonb),
  false,
  true
);

SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'personalised-demo without connection fields remains valid',
  telloya_enquiry_connection_preference_test.telloya('{"requestIntent":"personalised-demo"}'::jsonb),
  false,
  true
);

-- Invalid types and values.
SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'unknown connectionPreference is rejected',
  telloya_enquiry_connection_preference_test.telloya('{"connectionPreference":"new-number"}'::jsonb),
  false,
  false
);

SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'unknown forwardingSupport is rejected',
  telloya_enquiry_connection_preference_test.telloya('{"forwardingSupport":"maybe"}'::jsonb),
  false,
  false
);

SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'non-string connectionPreference is rejected',
  telloya_enquiry_connection_preference_test.telloya('{"connectionPreference":true}'::jsonb),
  false,
  false
);

SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'non-string forwardingSupport is rejected',
  telloya_enquiry_connection_preference_test.telloya('{"forwardingSupport":1}'::jsonb),
  false,
  false
);

SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'object connectionPreference is rejected',
  telloya_enquiry_connection_preference_test.telloya('{"connectionPreference":{"choice":"managed"}}'::jsonb),
  false,
  false
);

SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'unknown top-level key is still rejected',
  telloya_enquiry_connection_preference_test.telloya('{"connectionPreference":"managed","billingAuthorised":true}'::jsonb),
  false,
  false
);

-- ProfileRelaunch must not accept Telloya-only keys.
SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'ProfileRelaunch homepage still valid',
  telloya_enquiry_connection_preference_test.relaunch(),
  false,
  true
);

SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'ProfileRelaunch rejects connectionPreference',
  telloya_enquiry_connection_preference_test.relaunch('{"connectionPreference":"managed"}'::jsonb),
  false,
  false
);

SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'ProfileRelaunch rejects forwardingSupport',
  telloya_enquiry_connection_preference_test.relaunch('{"forwardingSupport":"yes"}'::jsonb),
  false,
  false
);

SELECT telloya_enquiry_connection_preference_test.assert_valid(
  'ProfileRelaunch manual phone enquiry still valid',
  telloya_enquiry_connection_preference_test.relaunch('{"source":"phone","email":""}'::jsonb),
  true,
  true
);

DO $$
DECLARE
  volatility "char";
  config text[];
  args smallint;
BEGIN
  SELECT p.provolatile, p.proconfig, p.pronargs
    INTO volatility, config, args
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'admin_private' AND p.proname = 'valid_enquiry_v1';

  IF volatility IS DISTINCT FROM 'i' THEN
    RAISE EXCEPTION 'ASSERTION FAILED [immutable]: volatility is %', volatility;
  END IF;
  IF args IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'ASSERTION FAILED [signature]: argument count is %', args;
  END IF;
  IF config IS NULL OR NOT EXISTS (SELECT 1 FROM unnest(config) AS item WHERE item LIKE 'search_path=%') THEN
    RAISE EXCEPTION 'ASSERTION FAILED [search_path]: proconfig is %', config;
  END IF;

  IF has_function_privilege('anon', 'admin_private.valid_enquiry_v1(jsonb,boolean)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'admin_private.valid_enquiry_v1(jsonb,boolean)', 'EXECUTE')
     OR has_function_privilege('service_role', 'admin_private.valid_enquiry_v1(jsonb,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'ASSERTION FAILED [privileges]: valid_enquiry_v1 execute grant was widened';
  END IF;

  IF NOT has_function_privilege('service_role', 'public.create_general_enquiry_v1(uuid,jsonb,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'ASSERTION FAILED [privileges]: service_role lost create_general_enquiry_v1';
  END IF;

  IF has_function_privilege('anon', 'public.create_general_enquiry_v1(uuid,jsonb,boolean)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.create_general_enquiry_v1(uuid,jsonb,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'ASSERTION FAILED [privileges]: browser roles can execute create_general_enquiry_v1';
  END IF;

  IF NOT has_function_privilege('service_role', 'public.finish_general_enquiry_notification_v1(uuid,uuid,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'ASSERTION FAILED [privileges]: service_role lost finish_general_enquiry_notification_v1';
  END IF;

  IF has_function_privilege('anon', 'public.finish_general_enquiry_notification_v1(uuid,uuid,text,text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.finish_general_enquiry_notification_v1(uuid,uuid,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'ASSERTION FAILED [privileges]: browser roles can execute finish_general_enquiry_notification_v1';
  END IF;
END;
$$;

DO $$
DECLARE
  flag_off_key uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
  flag_on_key uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
  demo_key uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3';
  relaunch_key uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4';
  invalid_key uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb5';
  flag_off jsonb := telloya_enquiry_connection_preference_test.telloya('{
    "planTier":"growth",
    "guardInterested":false,
    "overageInterested":false,
    "connectionPreference":"",
    "forwardingSupport":"",
    "details":"Flag-off Telloya enquiry."
  }'::jsonb);
  flag_on jsonb := telloya_enquiry_connection_preference_test.telloya('{
    "planTier":"pro",
    "guardInterested":false,
    "overageInterested":false,
    "connectionPreference":"managed",
    "forwardingSupport":"no",
    "details":"Flag-on Telloya enquiry."
  }'::jsonb);
  demo jsonb := telloya_enquiry_connection_preference_test.telloya('{
    "requestIntent":"personalised-demo",
    "connectionPreference":"existing",
    "forwardingSupport":"yes",
    "details":"Personalised demo request."
  }'::jsonb);
  relaunch jsonb := telloya_enquiry_connection_preference_test.relaunch('{"source":"contact"}'::jsonb);
  invalid jsonb := telloya_enquiry_connection_preference_test.telloya('{"connectionPreference":"new-number"}'::jsonb);
  created jsonb;
  repeated jsonb;
  changed jsonb;
  demo_result jsonb;
  relaunch_result jsonb;
  invalid_result jsonb;
  stored jsonb;
  ref text;
  events int;
BEGIN
  created := public.create_general_enquiry_v1(flag_off_key, flag_off, false);
  IF created->>'status' IS DISTINCT FROM 'created' THEN
    RAISE EXCEPTION 'ASSERTION FAILED [flag-off persist]: expected created, got %', created;
  END IF;
  ref := created->>'enquiryRef';
  IF ref !~ '^TY-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
    RAISE EXCEPTION 'ASSERTION FAILED [flag-off ty-ref]: got %', ref;
  END IF;
  IF created->>'attempt' IS NULL THEN
    RAISE EXCEPTION 'ASSERTION FAILED [flag-off notification]: missing attempt %', created;
  END IF;

  repeated := public.create_general_enquiry_v1(flag_off_key, flag_off, false);
  IF repeated->>'status' IS DISTINCT FROM 'existing' OR repeated->>'enquiryRef' IS DISTINCT FROM ref THEN
    RAISE EXCEPTION 'ASSERTION FAILED [flag-off idempotency]: got %', repeated;
  END IF;

  changed := public.create_general_enquiry_v1(flag_off_key, flag_off || jsonb_build_object('trade','Changed'), false);
  IF changed->>'status' IS DISTINCT FROM 'conflict' THEN
    RAISE EXCEPTION 'ASSERTION FAILED [flag-off idempotency conflict]: got %', changed;
  END IF;

  SELECT payload INTO stored FROM public.enquiries WHERE submission_key = flag_off_key;
  IF stored->>'connectionPreference' IS DISTINCT FROM ''
     OR stored->>'forwardingSupport' IS DISTINCT FROM ''
     OR stored->>'planTier' IS DISTINCT FROM 'growth' THEN
    RAISE EXCEPTION 'ASSERTION FAILED [flag-off stored json]: %', stored;
  END IF;
  IF (SELECT count(*) FROM public.enquiries WHERE submission_key = flag_off_key) <> 1 THEN
    RAISE EXCEPTION 'ASSERTION FAILED [flag-off single row]';
  END IF;
  SELECT count(*) INTO events FROM public.enquiry_events e
    JOIN public.enquiries q ON q.id = e.enquiry_id
    WHERE q.submission_key = flag_off_key AND e.event = 'received';
  IF events <> 1 THEN
    RAISE EXCEPTION 'ASSERTION FAILED [flag-off notification event]: %', events;
  END IF;

  created := public.create_general_enquiry_v1(flag_on_key, flag_on, false);
  IF created->>'status' IS DISTINCT FROM 'created' THEN
    RAISE EXCEPTION 'ASSERTION FAILED [flag-on persist]: expected created, got %', created;
  END IF;
  repeated := public.create_general_enquiry_v1(flag_on_key, flag_on, false);
  IF repeated->>'status' IS DISTINCT FROM 'existing' THEN
    RAISE EXCEPTION 'ASSERTION FAILED [flag-on idempotency]: got %', repeated;
  END IF;
  SELECT payload INTO stored FROM public.enquiries WHERE submission_key = flag_on_key;
  IF stored->>'connectionPreference' IS DISTINCT FROM 'managed'
     OR stored->>'forwardingSupport' IS DISTINCT FROM 'no' THEN
    RAISE EXCEPTION 'ASSERTION FAILED [flag-on stored json]: %', stored;
  END IF;

  demo_result := public.create_general_enquiry_v1(demo_key, demo, false);
  IF demo_result->>'status' IS DISTINCT FROM 'created'
     OR demo_result->>'enquiryRef' !~ '^TY-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$' THEN
    RAISE EXCEPTION 'ASSERTION FAILED [demo persist]: %', demo_result;
  END IF;
  SELECT payload INTO stored FROM public.enquiries WHERE submission_key = demo_key;
  IF stored->>'requestIntent' IS DISTINCT FROM 'personalised-demo'
     OR stored->>'connectionPreference' IS DISTINCT FROM 'existing'
     OR stored->>'forwardingSupport' IS DISTINCT FROM 'yes' THEN
    RAISE EXCEPTION 'ASSERTION FAILED [demo stored json]: %', stored;
  END IF;

  relaunch_result := public.create_general_enquiry_v1(relaunch_key, relaunch, false);
  IF relaunch_result->>'status' IS DISTINCT FROM 'created' OR relaunch_result->>'enquiryRef' IS NOT NULL THEN
    RAISE EXCEPTION 'ASSERTION FAILED [profilerelaunch persist]: %', relaunch_result;
  END IF;
  IF (SELECT public_ref FROM public.enquiries WHERE submission_key = relaunch_key) IS NOT NULL THEN
    RAISE EXCEPTION 'ASSERTION FAILED [profilerelaunch ref]: ProfileRelaunch received a TY reference';
  END IF;

  invalid_result := public.create_general_enquiry_v1(invalid_key, invalid, false);
  IF invalid_result->>'status' IS DISTINCT FROM 'invalid' THEN
    RAISE EXCEPTION 'ASSERTION FAILED [invalid persist]: expected invalid, got %', invalid_result;
  END IF;
  IF (SELECT count(*) FROM public.enquiries WHERE submission_key = invalid_key) <> 0 THEN
    RAISE EXCEPTION 'ASSERTION FAILED [invalid row created]';
  END IF;
END;
$$;
