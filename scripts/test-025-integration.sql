-- ============================================================
-- Integration tests for migration 025 (TI-1 .. TI-24 sequential)
-- LOCAL TEST DB ONLY — never run against hosted Supabase.
--
-- Run:
--   docker exec -i supabase_db_Doctor-Booking-DB-Test \
--     psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - \
--     < scripts/test-025-integration.sql
--
-- TI-4 and TI-25 (concurrency) are exercised separately via two
-- parallel psql sessions (see scripts/test-025-concurrency.sql).
-- Results accumulate in public.ti_results_025.
-- ============================================================

\set ON_ERROR_STOP on

DROP TABLE IF EXISTS public.ti_results_025;
CREATE TABLE public.ti_results_025 (
  id     text PRIMARY KEY,
  descr  text,
  pass   boolean,
  detail text
);

-- ── Assertion helper ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION pg_temp.ti_check(cond boolean, msg text)
RETURNS void LANGUAGE plpgsql AS $h$
BEGIN
  IF NOT COALESCE(cond, false) THEN
    RAISE EXCEPTION '%', msg;
  END IF;
END $h$;

-- ── Fixtures ─────────────────────────────────────────────────
DELETE FROM public.order_items
 WHERE order_id IN (SELECT id FROM public.orders
                    WHERE order_number LIKE 'TI-%'
                       OR idempotency_key LIKE 'ti%'
                       OR idempotency_key LIKE 'dbg%');
DELETE FROM public.orders
 WHERE order_number LIKE 'TI-%'
    OR idempotency_key LIKE 'ti%'
    OR idempotency_key LIKE 'dbg%';
DELETE FROM public.products WHERE slug LIKE 'ti-test-%';

INSERT INTO public.products
  (id, name, slug, price, stock_quantity, stock_status, is_active,
   requires_consultation, allow_delivery, allow_pickup)
VALUES
  ('11111111-0000-0000-0000-0000000000a1','TI Product A','ti-test-a',100.00,100,'in_stock',true,false,true,true),
  ('11111111-0000-0000-0000-0000000000b1','TI Product B','ti-test-b',50.00,100,'in_stock',true,false,true,true),
  ('11111111-0000-0000-0000-0000000000c1','TI Product C','ti-test-c',25.00,50,'in_stock',true,false,true,true),
  ('11111111-0000-0000-0000-0000000000d1','TI Consult Product','ti-test-consult',200.00,50,'in_stock',true,true,true,true),
  ('11111111-0000-0000-0000-0000000000e1','TI Zero Stock','ti-test-zero',10.00,0,'out_of_stock',true,false,true,true),
  ('11111111-0000-0000-0000-0000000000f1','TI Low Stock','ti-test-low',10.00,5,'low_stock',true,false,true,true),
  ('11111111-0000-0000-0000-0000000000a2','TI Inactive','ti-test-inactive',10.00,10,'in_stock',false,false,true,true),
  ('11111111-0000-0000-0000-0000000000a3','TI Hidden','ti-test-hidden',10.00,10,'hidden',true,false,true,true),
  ('11111111-0000-0000-0000-0000000000a4','TI Pickup Only','ti-test-pickuponly',10.00,10,'in_stock',true,false,false,true),
  ('11111111-0000-0000-0000-0000000000a5','TI One Unit','ti-test-one',10.00,1,'low_stock',true,false,true,true),
  ('11111111-0000-0000-0000-0000000000a6','TI Del A','ti-test-dela',10.00,10,'in_stock',true,false,true,true),
  ('11111111-0000-0000-0000-0000000000a7','TI Del B','ti-test-delb',10.00,10,'in_stock',true,false,true,true),
  ('11111111-0000-0000-0000-0000000000a8','TI HiddenZero','ti-test-hiddenzero',10.00,0,'out_of_stock',true,false,true,true),
  ('11111111-0000-0000-0000-0000000000a9','TI Legacy Prod','ti-test-legacy',10.00,10,'in_stock',true,false,true,true),
  ('11111111-0000-0000-0000-0000000000b2','TI Boom','ti-test-boom',10.00,10,'in_stock',true,false,true,true),
  ('11111111-0000-0000-0000-0000000000b3','TI Deadlock A','ti-test-da',10.00,20,'in_stock',true,false,true,true),
  ('11111111-0000-0000-0000-0000000000b4','TI Deadlock B','ti-test-db',10.00,20,'in_stock',true,false,true,true);

-- ── TI-1 Normal checkout (reserve, confirm, complete) ────────
DO $$
DECLARE
  v_p uuid := '11111111-0000-0000-0000-0000000000a1';
  v_res jsonb; v_oid uuid; v_stock int; v_stock0 int; v_ord record;
BEGIN
  SELECT stock_quantity INTO v_stock0 FROM products WHERE id = v_p;
  v_res := public.checkout_and_reserve('TI One','9800000001','ti1@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti1-key','ti1-hash',
    jsonb_build_array(jsonb_build_object('product_id',v_p,'quantity',2)));
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'checkout failed: '||v_res::text);
  v_oid := (v_res->>'order_id')::uuid;

  SELECT stock_quantity INTO v_stock FROM products WHERE id = v_p;
  PERFORM pg_temp.ti_check(v_stock = v_stock0 - 2,
    'stock after checkout expected '||(v_stock0-2)||', got '||v_stock);
  SELECT * INTO v_ord FROM orders WHERE id = v_oid;
  PERFORM pg_temp.ti_check(v_ord.stock_reserved AND v_ord.order_status::text = 'pending',
    'expected pending+reserved, got '||v_ord.order_status||'/'||v_ord.stock_reserved);

  v_res := public.admin_update_order(v_oid, '{"order_status":"confirmed"}');
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'confirm failed: '||v_res::text);
  SELECT stock_quantity INTO v_stock FROM products WHERE id = v_p;
  PERFORM pg_temp.ti_check(v_stock = v_stock0 - 2,
    'confirm must not double-deduct, got '||v_stock);

  v_res := public.admin_update_order(v_oid, '{"order_status":"completed","payment_status":"paid"}');
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'complete failed: '||v_res::text);
  SELECT * INTO v_ord FROM orders WHERE id = v_oid;
  PERFORM pg_temp.ti_check(v_ord.order_status::text = 'completed' AND NOT v_ord.stock_reserved,
    'expected completed+unreserved, got '||v_ord.order_status||'/'||v_ord.stock_reserved);
  SELECT stock_quantity INTO v_stock FROM products WHERE id = v_p;
  PERFORM pg_temp.ti_check(v_stock = v_stock0 - 2, 'complete changed stock to '||v_stock);

  INSERT INTO ti_results_025 VALUES ('TI-1','Normal checkout reserves stock, confirm is no-op, complete clears flag',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-1','Normal checkout reserves stock, confirm is no-op, complete clears flag',false,SQLERRM);
END $$;

-- ── TI-2 Zero-stock rejection ────────────────────────────────
DO $$
DECLARE
  v_p uuid := '11111111-0000-0000-0000-0000000000e1';
  v_res jsonb;
BEGIN
  v_res := public.checkout_and_reserve('TI Two','9800000002','ti2@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti2-key','ti2-hash',
    jsonb_build_array(jsonb_build_object('product_id',v_p,'quantity',1)));
  PERFORM pg_temp.ti_check(NOT (v_res->>'success')::boolean, 'expected failure, got success');
  PERFORM pg_temp.ti_check(v_res->>'error' LIKE 'Insufficient stock%', 'unexpected error: '||(v_res->>'error'));
  INSERT INTO ti_results_025 VALUES ('TI-2','Zero-stock product rejected with insufficient stock',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-2','Zero-stock product rejected with insufficient stock',false,SQLERRM);
END $$;

-- ── TI-3 Quantity ceiling enforcement ────────────────────────
DO $$
DECLARE
  v_p uuid := '11111111-0000-0000-0000-0000000000f1';
  v_res jsonb; v_stock int;
BEGIN
  v_res := public.checkout_and_reserve('TI Three','9800000003','ti3@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti3-key','ti3-hash',
    jsonb_build_array(jsonb_build_object('product_id',v_p,'quantity',6)));
  PERFORM pg_temp.ti_check(NOT (v_res->>'success')::boolean, 'expected failure, got success');
  PERFORM pg_temp.ti_check(v_res->>'error' LIKE 'Insufficient stock%', 'unexpected error: '||(v_res->>'error'));
  SELECT stock_quantity INTO v_stock FROM products WHERE id = v_p;
  PERFORM pg_temp.ti_check(v_stock = 5, 'stock changed to '||v_stock);
  INSERT INTO ti_results_025 VALUES ('TI-3','Quantity > stock_quantity rejected',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-3','Quantity > stock_quantity rejected',false,SQLERRM);
END $$;

-- ── TI-5 Idempotency replay ──────────────────────────────────
DO $$
DECLARE
  v_p uuid := '11111111-0000-0000-0000-0000000000b1';
  v_res1 jsonb; v_res2 jsonb; v_stock int; v_stock0 int; v_cnt int;
BEGIN
  SELECT stock_quantity INTO v_stock0 FROM products WHERE id = v_p;
  v_res1 := public.checkout_and_reserve('TI Five','9800000005','ti5@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti5-key','ti5-hash',
    jsonb_build_array(jsonb_build_object('product_id',v_p,'quantity',1)));
  PERFORM pg_temp.ti_check((v_res1->>'success')::boolean, 'first checkout failed: '||v_res1::text);

  v_res2 := public.checkout_and_reserve('TI Five','9800000005','ti5@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti5-key','ti5-hash',
    jsonb_build_array(jsonb_build_object('product_id',v_p,'quantity',1)));
  PERFORM pg_temp.ti_check((v_res2->>'success')::boolean AND (v_res2->>'idempotent')::boolean,
    'replay did not return idempotent result: '||v_res2::text);
  PERFORM pg_temp.ti_check(v_res2->>'order_id' = v_res1->>'order_id',
    'replay returned different order_id');

  SELECT count(*) INTO v_cnt FROM orders WHERE idempotency_key = 'ti5-key';
  PERFORM pg_temp.ti_check(v_cnt = 1, 'duplicate order rows created: '||v_cnt);
  SELECT stock_quantity INTO v_stock FROM products WHERE id = v_p;
  PERFORM pg_temp.ti_check(v_stock = v_stock0 - 1, 'stock deducted twice, now '||v_stock);

  INSERT INTO ti_results_025 VALUES ('TI-5','Same key+hash replay returns original order, no double deduction',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-5','Same key+hash replay returns original order, no double deduction',false,SQLERRM);
END $$;

-- ── TI-6 Idempotency conflict ────────────────────────────────
DO $$
DECLARE
  v_p uuid := '11111111-0000-0000-0000-0000000000b1';
  v_res1 jsonb; v_res2 jsonb; v_cnt int;
BEGIN
  v_res1 := public.checkout_and_reserve('TI Six','9800000006','ti6@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti6-key','ti6-hashA',
    jsonb_build_array(jsonb_build_object('product_id',v_p,'quantity',1)));
  PERFORM pg_temp.ti_check((v_res1->>'success')::boolean, 'first checkout failed: '||v_res1::text);

  v_res2 := public.checkout_and_reserve('TI Six','9800000006','ti6@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti6-key','ti6-hashB',
    jsonb_build_array(jsonb_build_object('product_id',v_p,'quantity',1)));
  PERFORM pg_temp.ti_check(NOT (v_res2->>'success')::boolean, 'expected conflict error, got success');
  PERFORM pg_temp.ti_check(v_res2->>'error' LIKE '%conflict%', 'unexpected error: '||(v_res2->>'error'));

  SELECT count(*) INTO v_cnt FROM orders WHERE idempotency_key = 'ti6-key';
  PERFORM pg_temp.ti_check(v_cnt = 1, 'conflict created a second order row: '||v_cnt);

  INSERT INTO ti_results_025 VALUES ('TI-6','Same key + different hash returns conflict, no new order',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-6','Same key + different hash returns conflict, no new order',false,SQLERRM);
END $$;

-- ── TI-7 Duplicate product_id aggregation ────────────────────
DO $$
DECLARE
  v_p uuid := '11111111-0000-0000-0000-0000000000f1';
  v_res jsonb; v_stock int; v_cnt int;
BEGIN
  -- Stock is 5; two rows of 3 each aggregate to 6 > 5.
  v_res := public.checkout_and_reserve('TI Seven','9800000007','ti7@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti7-key','ti7-hash',
    jsonb_build_array(
      jsonb_build_object('product_id',v_p,'quantity',3),
      jsonb_build_object('product_id',v_p,'quantity',3)));
  PERFORM pg_temp.ti_check(NOT (v_res->>'success')::boolean, 'expected failure, got success');
  PERFORM pg_temp.ti_check(v_res->>'error' LIKE 'Insufficient stock%', 'unexpected error: '||(v_res->>'error'));
  SELECT stock_quantity INTO v_stock FROM products WHERE id = v_p;
  PERFORM pg_temp.ti_check(v_stock = 5, 'stock changed to '||v_stock);
  SELECT count(*) INTO v_cnt FROM orders WHERE idempotency_key = 'ti7-key';
  PERFORM pg_temp.ti_check(v_cnt = 0, 'order row created despite rejection');

  INSERT INTO ti_results_025 VALUES ('TI-7','Duplicate product_id rows aggregated before stock check',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-7','Duplicate product_id rows aggregated before stock check',false,SQLERRM);
END $$;

-- ── TI-8 Missing product rejection ───────────────────────────
DO $$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.checkout_and_reserve('TI Eight','9800000008','ti8@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti8-key','ti8-hash',
    jsonb_build_array(jsonb_build_object('product_id','99999999-9999-9999-9999-999999999999','quantity',1)));
  PERFORM pg_temp.ti_check(NOT (v_res->>'success')::boolean, 'expected failure, got success');
  PERFORM pg_temp.ti_check(v_res->>'error' LIKE '%no longer available%', 'unexpected error: '||(v_res->>'error'));
  INSERT INTO ti_results_025 VALUES ('TI-8','Unknown product_id rejected',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-8','Unknown product_id rejected',false,SQLERRM);
END $$;

-- ── TI-9 Inactive product rejection ──────────────────────────
DO $$
DECLARE
  v_p uuid := '11111111-0000-0000-0000-0000000000a2';
  v_res jsonb;
BEGIN
  v_res := public.checkout_and_reserve('TI Nine','9800000009','ti9@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti9-key','ti9-hash',
    jsonb_build_array(jsonb_build_object('product_id',v_p,'quantity',1)));
  PERFORM pg_temp.ti_check(NOT (v_res->>'success')::boolean, 'expected failure, got success');
  PERFORM pg_temp.ti_check(v_res->>'error' LIKE '%no longer active%', 'unexpected error: '||(v_res->>'error'));
  INSERT INTO ti_results_025 VALUES ('TI-9','Inactive product rejected',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-9','Inactive product rejected',false,SQLERRM);
END $$;

-- ── TI-10 Hidden product rejection ───────────────────────────
DO $$
DECLARE
  v_p uuid := '11111111-0000-0000-0000-0000000000a3';
  v_res jsonb;
BEGIN
  v_res := public.checkout_and_reserve('TI Ten','9800000010','ti10@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti10-key','ti10-hash',
    jsonb_build_array(jsonb_build_object('product_id',v_p,'quantity',1)));
  PERFORM pg_temp.ti_check(NOT (v_res->>'success')::boolean, 'expected failure, got success');
  PERFORM pg_temp.ti_check(v_res->>'error' LIKE '%no longer available%', 'unexpected error: '||(v_res->>'error'));
  INSERT INTO ti_results_025 VALUES ('TI-10','Hidden product rejected',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-10','Hidden product rejected',false,SQLERRM);
END $$;

-- ── TI-11 Fulfillment constraint rejection ───────────────────
DO $$
DECLARE
  v_p uuid := '11111111-0000-0000-0000-0000000000a4';
  v_res jsonb;
BEGIN
  v_res := public.checkout_and_reserve('TI Eleven','9800000011','ti11@t.com','delivery','123 Test St',NULL,
    'pay_later',NULL,'ti11-key','ti11-hash',
    jsonb_build_array(jsonb_build_object('product_id',v_p,'quantity',1)));
  PERFORM pg_temp.ti_check(NOT (v_res->>'success')::boolean, 'expected failure, got success');
  PERFORM pg_temp.ti_check(v_res->>'error' LIKE '%not available for delivery%', 'unexpected error: '||(v_res->>'error'));
  INSERT INTO ti_results_025 VALUES ('TI-11','allow_delivery=false product rejected in delivery order',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-11','allow_delivery=false product rejected in delivery order',false,SQLERRM);
END $$;

-- ── TI-12 Cancellation from pending (stock restored) ─────────
DO $$
DECLARE
  v_p uuid := '11111111-0000-0000-0000-0000000000c1';
  v_res jsonb; v_oid uuid; v_stock int; v_stock0 int; v_ord record;
BEGIN
  SELECT stock_quantity INTO v_stock0 FROM products WHERE id = v_p;
  v_res := public.checkout_and_reserve('TI Twelve','9800000012','ti12@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti12-key','ti12-hash',
    jsonb_build_array(jsonb_build_object('product_id',v_p,'quantity',2)));
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'checkout failed: '||v_res::text);
  v_oid := (v_res->>'order_id')::uuid;

  v_res := public.admin_update_order(v_oid,
    jsonb_build_object('order_status','cancelled','cancel_reason','TI-12 test cancel'));
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'cancel failed: '||v_res::text);

  SELECT stock_quantity INTO v_stock FROM products WHERE id = v_p;
  PERFORM pg_temp.ti_check(v_stock = v_stock0, 'stock not restored: '||v_stock||' vs '||v_stock0);
  SELECT * INTO v_ord FROM orders WHERE id = v_oid;
  PERFORM pg_temp.ti_check(v_ord.order_status::text = 'cancelled' AND NOT v_ord.stock_reserved,
    'expected cancelled+unreserved');
  PERFORM pg_temp.ti_check(v_ord.notes LIKE '%[Cancelled] TI-12 test cancel%',
    'cancel reason not appended to notes: '||COALESCE(v_ord.notes,'<null>'));

  INSERT INTO ti_results_025 VALUES ('TI-12','Cancel pending order restores stock, clears flag, appends note',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-12','Cancel pending order restores stock, clears flag, appends note',false,SQLERRM);
END $$;

-- ── TI-13 Cancellation from confirmed (stock restored) ───────
DO $$
DECLARE
  v_p uuid := '11111111-0000-0000-0000-0000000000c1';
  v_res jsonb; v_oid uuid; v_stock int; v_stock0 int; v_ord record;
BEGIN
  SELECT stock_quantity INTO v_stock0 FROM products WHERE id = v_p;
  v_res := public.checkout_and_reserve('TI Thirteen','9800000013','ti13@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti13-key','ti13-hash',
    jsonb_build_array(jsonb_build_object('product_id',v_p,'quantity',3)));
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'checkout failed: '||v_res::text);
  v_oid := (v_res->>'order_id')::uuid;

  v_res := public.admin_update_order(v_oid, '{"order_status":"confirmed"}');
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'confirm failed: '||v_res::text);

  v_res := public.admin_update_order(v_oid,
    jsonb_build_object('order_status','cancelled','cancel_reason','TI-13 confirmed cancel'));
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'cancel failed: '||v_res::text);

  SELECT stock_quantity INTO v_stock FROM products WHERE id = v_p;
  PERFORM pg_temp.ti_check(v_stock = v_stock0, 'stock not restored: '||v_stock||' vs '||v_stock0);
  SELECT * INTO v_ord FROM orders WHERE id = v_oid;
  PERFORM pg_temp.ti_check(v_ord.order_status::text = 'cancelled' AND NOT v_ord.stock_reserved,
    'expected cancelled+unreserved');

  INSERT INTO ti_results_025 VALUES ('TI-13','Cancel confirmed order restores stock, clears flag',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-13','Cancel confirmed order restores stock, clears flag',false,SQLERRM);
END $$;

-- ── TI-14 Double-cancel → terminal state error ───────────────
DO $$
DECLARE
  v_p uuid := '11111111-0000-0000-0000-0000000000c1';
  v_res jsonb; v_oid uuid; v_ord record; v_note_count int;
BEGIN
  v_res := public.checkout_and_reserve('TI Fourteen','9800000014','ti14@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti14-key','ti14-hash',
    jsonb_build_array(jsonb_build_object('product_id',v_p,'quantity',1)));
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'checkout failed: '||v_res::text);
  v_oid := (v_res->>'order_id')::uuid;

  v_res := public.admin_update_order(v_oid,
    jsonb_build_object('order_status','cancelled','cancel_reason','first cancel'));
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'first cancel failed: '||v_res::text);

  -- Second cancel with a reason must fail AND must not append a second note.
  v_res := public.admin_update_order(v_oid,
    jsonb_build_object('order_status','cancelled','cancel_reason','second cancel'));
  PERFORM pg_temp.ti_check(NOT (v_res->>'success')::boolean,
    'double-cancel returned success instead of terminal-state error');
  PERFORM pg_temp.ti_check(v_res->>'error' = 'Cannot change status from "cancelled".',
    'unexpected error: '||(v_res->>'error'));

  SELECT * INTO v_ord FROM orders WHERE id = v_oid;
  v_note_count := length(v_ord.notes) - length(replace(v_ord.notes, '[Cancelled]', ''));
  PERFORM pg_temp.ti_check(v_note_count = length('[Cancelled]'),
    'duplicate [Cancelled] note appended: '||COALESCE(v_ord.notes,'<null>'));

  -- Also verify 'completed' is terminal the same way.
  v_res := public.admin_update_order(v_oid,
    jsonb_build_object('order_status','completed','payment_status','paid'));
  PERFORM pg_temp.ti_check(NOT (v_res->>'success')::boolean
    AND v_res->>'error' = 'Cannot change status from "cancelled".',
    'cancelled→completed did not error: '||v_res::text);

  INSERT INTO ti_results_025 VALUES ('TI-14','Double-cancel returns terminal-state error, notes not duplicated',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-14','Double-cancel returns terminal-state error, notes not duplicated',false,SQLERRM);
END $$;

-- ── TI-15 Completion leaves stock_quantity unchanged ─────────
DO $$
DECLARE
  v_p uuid := '11111111-0000-0000-0000-0000000000a1';
  v_res jsonb; v_oid uuid; v_stock int; v_stock0 int; v_ord record;
BEGIN
  v_res := public.checkout_and_reserve('TI Fifteen','9800000015','ti15@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti15-key','ti15-hash',
    jsonb_build_array(jsonb_build_object('product_id',v_p,'quantity',1)));
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'checkout failed: '||v_res::text);
  v_oid := (v_res->>'order_id')::uuid;

  v_res := public.admin_update_order(v_oid, '{"order_status":"confirmed"}');
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'confirm failed: '||v_res::text);
  SELECT stock_quantity INTO v_stock0 FROM products WHERE id = v_p;

  v_res := public.admin_update_order(v_oid, '{"order_status":"completed","payment_status":"paid"}');
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'complete failed: '||v_res::text);
  SELECT stock_quantity INTO v_stock FROM products WHERE id = v_p;
  PERFORM pg_temp.ti_check(v_stock = v_stock0, 'stock changed on complete: '||v_stock||' vs '||v_stock0);
  SELECT * INTO v_ord FROM orders WHERE id = v_oid;
  PERFORM pg_temp.ti_check(NOT v_ord.stock_reserved, 'stock_reserved not cleared');

  INSERT INTO ti_results_025 VALUES ('TI-15','Complete order: stock unchanged, stock_reserved cleared',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-15','Complete order: stock unchanged, stock_reserved cleared',false,SQLERRM);
END $$;

-- ── TI-16 Legacy pending order: deduct at confirm ────────────
DO $$
DECLARE
  v_p uuid := '11111111-0000-0000-0000-0000000000a9';
  v_res jsonb; v_oid uuid; v_stock int; v_stock0 int; v_ord record;
BEGIN
  SELECT stock_quantity INTO v_stock0 FROM products WHERE id = v_p;

  INSERT INTO public.orders
    (order_number, customer_name, customer_phone, fulfillment_method,
     order_status, payment_preference, payment_status,
     subtotal, total, receipt_token, stock_reserved)
  VALUES
    ('TI-16-001','TI Sixteen','9800000016','pickup',
     'pending','pay_later','unpaid',30,30,'ti16-token-abc',false)
  RETURNING id INTO v_oid;

  INSERT INTO public.order_items
    (order_id, product_id, product_name_snapshot, quantity, unit_price, subtotal)
  VALUES (v_oid, v_p, 'TI Legacy Prod', 3, 10, 30);

  -- Stock NOT deducted yet (legacy pending, stock_reserved=false).
  SELECT stock_quantity INTO v_stock FROM products WHERE id = v_p;
  PERFORM pg_temp.ti_check(v_stock = v_stock0, 'fixture mutated before test');

  v_res := public.admin_update_order(v_oid, '{"order_status":"confirmed"}');
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'confirm failed: '||v_res::text);

  SELECT stock_quantity INTO v_stock FROM products WHERE id = v_p;
  PERFORM pg_temp.ti_check(v_stock = v_stock0 - 3,
    'legacy confirm did not deduct: '||v_stock||' vs expected '||(v_stock0-3));
  SELECT * INTO v_ord FROM orders WHERE id = v_oid;
  PERFORM pg_temp.ti_check(v_ord.stock_reserved, 'stock_reserved not set after legacy confirm');

  INSERT INTO ti_results_025 VALUES ('TI-16','Legacy pending order: stock deducted atomically at confirm',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-16','Legacy pending order: stock deducted atomically at confirm',false,SQLERRM);
END $$;

-- ── TI-17 Deleted product: snapshot preserved ────────────────
DO $$
DECLARE
  v_p uuid := '11111111-0000-0000-0000-0000000000a6';
  v_res jsonb; v_oid uuid; v_item record;
BEGIN
  v_res := public.checkout_and_reserve('TI Seventeen','9800000017','ti17@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti17-key','ti17-hash',
    jsonb_build_array(jsonb_build_object('product_id',v_p,'quantity',1)));
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'checkout failed: '||v_res::text);
  v_oid := (v_res->>'order_id')::uuid;

  DELETE FROM public.products WHERE id = v_p;

  SELECT * INTO v_item FROM order_items WHERE order_id = v_oid;
  PERFORM pg_temp.ti_check(v_item.product_id IS NULL, 'product_id not set to NULL on delete');
  PERFORM pg_temp.ti_check(v_item.product_name_snapshot = 'TI Del A',
    'snapshot lost: '||COALESCE(v_item.product_name_snapshot,'<null>'));

  INSERT INTO ti_results_025 VALUES ('TI-17','Order items retain product_name_snapshot after product delete',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-17','Order items retain product_name_snapshot after product delete',false,SQLERRM);
END $$;

-- ── TI-18 Release skips NULL product_id ──────────────────────
DO $$
DECLARE
  v_p_del uuid := '11111111-0000-0000-0000-0000000000a7';
  v_p_keep uuid := '11111111-0000-0000-0000-0000000000c1';
  v_res jsonb; v_oid uuid; v_stock int; v_stock0 int; v_ord record;
BEGIN
  SELECT stock_quantity INTO v_stock0 FROM products WHERE id = v_p_keep;
  v_res := public.checkout_and_reserve('TI Eighteen','9800000018','ti18@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti18-key','ti18-hash',
    jsonb_build_array(
      jsonb_build_object('product_id',v_p_del,'quantity',2),
      jsonb_build_object('product_id',v_p_keep,'quantity',1)));
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'checkout failed: '||v_res::text);
  v_oid := (v_res->>'order_id')::uuid;

  DELETE FROM public.products WHERE id = v_p_del;

  v_res := public.admin_update_order(v_oid,
    jsonb_build_object('order_status','cancelled','cancel_reason','TI-18'));
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean,
    'cancel with deleted product errored: '||v_res::text);

  SELECT stock_quantity INTO v_stock FROM products WHERE id = v_p_keep;
  PERFORM pg_temp.ti_check(v_stock = v_stock0, 'surviving item stock not restored: '||v_stock);
  SELECT * INTO v_ord FROM orders WHERE id = v_oid;
  PERFORM pg_temp.ti_check(NOT v_ord.stock_reserved, 'stock_reserved not cleared');

  INSERT INTO ti_results_025 VALUES ('TI-18','Release skips NULL product_id, restores other items',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-18','Release skips NULL product_id, restores other items',false,SQLERRM);
END $$;

-- ── TI-19 Hidden status preserved after qty change ───────────
DO $$
DECLARE
  v_p uuid := '11111111-0000-0000-0000-0000000000a8';
  v_prod record;
BEGIN
  UPDATE products SET stock_status = 'hidden' WHERE id = v_p;
  SELECT * INTO v_prod FROM products WHERE id = v_p;
  PERFORM pg_temp.ti_check(v_prod.stock_status::text = 'hidden',
    'hidden not preserved at qty 0, got '||v_prod.stock_status);

  UPDATE products SET stock_quantity = 10 WHERE id = v_p;
  SELECT * INTO v_prod FROM products WHERE id = v_p;
  PERFORM pg_temp.ti_check(v_prod.stock_status::text = 'hidden',
    'hidden not preserved after qty change, got '||v_prod.stock_status);

  INSERT INTO ti_results_025 VALUES ('TI-19','stock_status=hidden preserved across qty changes',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-19','stock_status=hidden preserved across qty changes',false,SQLERRM);
END $$;

-- ── TI-20 Consultation gate ──────────────────────────────────
DO $$
DECLARE
  v_p uuid := '11111111-0000-0000-0000-0000000000d1';
  v_res jsonb; v_oid uuid; v_ord record;
BEGIN
  v_res := public.checkout_and_reserve('TI Twenty','9800000020','ti20@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti20-key','ti20-hash',
    jsonb_build_array(jsonb_build_object('product_id',v_p,'quantity',1)));
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'checkout failed: '||v_res::text);
  v_oid := (v_res->>'order_id')::uuid;
  SELECT * INTO v_ord FROM orders WHERE id = v_oid;
  PERFORM pg_temp.ti_check(v_ord.order_status::text = 'needs_review' AND v_ord.has_consultation_items,
    'expected needs_review + consultation flag, got '||v_ord.order_status);

  v_res := public.admin_update_order(v_oid, '{"order_status":"confirmed"}');
  PERFORM pg_temp.ti_check(NOT (v_res->>'success')::boolean
    AND v_res->>'error' LIKE 'Consultation must be reviewed%',
    'consultation gate did not block: '||v_res::text);

  SELECT * INTO v_ord FROM orders WHERE id = v_oid;
  PERFORM pg_temp.ti_check(v_ord.order_status::text = 'needs_review',
    'status mutated despite gate: '||v_ord.order_status);

  -- Positive path: mark reviewed then confirm.
  v_res := public.admin_update_order(v_oid,
    '{"order_status":"confirmed","consultation_reviewed":true}');
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean,
    'confirm after review failed: '||v_res::text);

  INSERT INTO ti_results_025 VALUES ('TI-20','Consultation gate blocks confirm until reviewed',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-20','Consultation gate blocks confirm until reviewed',false,SQLERRM);
END $$;

-- ── TI-21 Payment gate: out_for_delivery requires paid ───────
DO $$
DECLARE
  v_p uuid := '11111111-0000-0000-0000-0000000000a1';
  v_res jsonb; v_oid uuid; v_ord record;
BEGIN
  v_res := public.checkout_and_reserve('TI TwentyOne','9800000021','ti21@t.com','delivery','1 Test Way',NULL,
    'pay_later',NULL,'ti21-key','ti21-hash',
    jsonb_build_array(jsonb_build_object('product_id',v_p,'quantity',1)));
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'checkout failed: '||v_res::text);
  v_oid := (v_res->>'order_id')::uuid;

  v_res := public.admin_update_order(v_oid, '{"order_status":"confirmed"}');
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'confirm failed: '||v_res::text);

  v_res := public.admin_update_order(v_oid, '{"order_status":"out_for_delivery"}');
  PERFORM pg_temp.ti_check(NOT (v_res->>'success')::boolean
    AND v_res->>'error' LIKE 'Delivery orders must be paid%',
    'payment gate did not block: '||v_res::text);

  SELECT * INTO v_ord FROM orders WHERE id = v_oid;
  PERFORM pg_temp.ti_check(v_ord.order_status::text = 'confirmed',
    'status mutated despite gate: '||v_ord.order_status);

  INSERT INTO ti_results_025 VALUES ('TI-21','out_for_delivery blocked while payment_status != paid',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-21','out_for_delivery blocked while payment_status != paid',false,SQLERRM);
END $$;

-- ── TI-22 Payment gate: completed requires paid ──────────────
DO $$
DECLARE
  v_p uuid := '11111111-0000-0000-0000-0000000000a1';
  v_res jsonb; v_oid uuid; v_ord record; v_stock int; v_stock0 int;
BEGIN
  v_res := public.checkout_and_reserve('TI TwentyTwo','9800000022','ti22@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti22-key','ti22-hash',
    jsonb_build_array(jsonb_build_object('product_id',v_p,'quantity',1)));
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'checkout failed: '||v_res::text);
  v_oid := (v_res->>'order_id')::uuid;

  v_res := public.admin_update_order(v_oid, '{"order_status":"confirmed"}');
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'confirm failed: '||v_res::text);
  SELECT stock_quantity INTO v_stock0 FROM products WHERE id = v_p;

  v_res := public.admin_update_order(v_oid, '{"order_status":"completed"}');
  PERFORM pg_temp.ti_check(NOT (v_res->>'success')::boolean
    AND v_res->>'error' = 'Payment must be marked as paid before completing this order.',
    'payment gate did not block: '||v_res::text);

  SELECT * INTO v_ord FROM orders WHERE id = v_oid;
  PERFORM pg_temp.ti_check(v_ord.order_status::text = 'confirmed' AND v_ord.stock_reserved,
    'order mutated despite gate: '||v_ord.order_status);
  SELECT stock_quantity INTO v_stock FROM products WHERE id = v_p;
  PERFORM pg_temp.ti_check(v_stock = v_stock0, 'stock changed despite blocked complete');

  INSERT INTO ti_results_025 VALUES ('TI-22','completed blocked while payment_status != paid',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-22','completed blocked while payment_status != paid',false,SQLERRM);
END $$;

-- ── TI-23 Transaction rollback on mid-flight failure ─────────
-- A trigger raises AFTER the order insert but during stock
-- deduction; verify nothing persists.
CREATE OR REPLACE FUNCTION pg_temp.ti23_boom() RETURNS trigger
LANGUAGE plpgsql AS $f$
BEGIN
  IF NEW.id = '11111111-0000-0000-0000-0000000000b2' THEN
    RAISE EXCEPTION 'TI-23 simulated deduction failure';
  END IF;
  RETURN NEW;
END $f$;

DROP TRIGGER IF EXISTS ti23_boom_trg ON public.products;
CREATE TRIGGER ti23_boom_trg
  BEFORE UPDATE OF stock_quantity ON public.products
  FOR EACH ROW EXECUTE FUNCTION pg_temp.ti23_boom();

DO $$
DECLARE
  v_p uuid := '11111111-0000-0000-0000-0000000000b2';
  v_res jsonb; v_err text := NULL; v_cnt int; v_stock int;
BEGIN
  BEGIN
    v_res := public.checkout_and_reserve('TI TwentyThree','9800000023','ti23@t.com','pickup',NULL,NULL,
      'pay_later',NULL,'ti23-key','ti23-hash',
      jsonb_build_array(jsonb_build_object('product_id',v_p,'quantity',1)));
  EXCEPTION WHEN OTHERS THEN
    v_err := SQLERRM;
  END;

  PERFORM pg_temp.ti_check(v_err IS NOT NULL, 'expected exception, checkout returned: '||COALESCE(v_res::text,'<null>'));
  PERFORM pg_temp.ti_check(v_err LIKE '%simulated deduction failure%', 'unexpected error: '||v_err);
  PERFORM pg_temp.ti_check(NOT COALESCE((v_res->>'success')::boolean, false), 'checkout reported success');

  -- Whole transaction rolled back: no order, no items, stock intact.
  SELECT count(*) INTO v_cnt FROM orders WHERE idempotency_key = 'ti23-key';
  PERFORM pg_temp.ti_check(v_cnt = 0, 'order row persisted despite rollback: '||v_cnt);
  SELECT stock_quantity INTO v_stock FROM products WHERE id = v_p;
  PERFORM pg_temp.ti_check(v_stock = 10, 'stock changed despite rollback: '||v_stock);

  INSERT INTO ti_results_025 VALUES ('TI-23','Mid-checkout exception rolls back order + items + stock',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-23','Mid-checkout exception rolls back order + items + stock',false,SQLERRM);
END $$;

DROP TRIGGER IF EXISTS ti23_boom_trg ON public.products;

-- ── TI-24 Multi-item order: all deducted or none ─────────────
DO $$
DECLARE
  v_pa uuid := '11111111-0000-0000-0000-0000000000a1';
  v_pb uuid := '11111111-0000-0000-0000-0000000000b1';
  v_res jsonb; v_oid uuid; v_sa int; v_sb int; v_sa0 int; v_sb0 int;
BEGIN
  SELECT stock_quantity INTO v_sa0 FROM products WHERE id = v_pa;
  SELECT stock_quantity INTO v_sb0 FROM products WHERE id = v_pb;

  v_res := public.checkout_and_reserve('TI TwentyFour','9800000024','ti24@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti24-key','ti24-hash',
    jsonb_build_array(
      jsonb_build_object('product_id',v_pa,'quantity',2),
      jsonb_build_object('product_id',v_pb,'quantity',3)));
  PERFORM pg_temp.ti_check((v_res->>'success')::boolean, 'checkout failed: '||v_res::text);

  SELECT stock_quantity INTO v_sa FROM products WHERE id = v_pa;
  SELECT stock_quantity INTO v_sb FROM products WHERE id = v_pb;
  PERFORM pg_temp.ti_check(v_sa = v_sa0 - 2 AND v_sb = v_sb0 - 3,
    format('deduction mismatch: A %s→%s (exp %s), B %s→%s (exp %s)',
      v_sa0, v_sa, v_sa0-2, v_sb0, v_sb, v_sb0-3));

  -- And a failing multi-item checkout deducts nothing.
  v_res := public.checkout_and_reserve('TI TwentyFourB','9800000024','ti24b@t.com','pickup',NULL,NULL,
    'pay_later',NULL,'ti24b-key','ti24b-hash',
    jsonb_build_array(
      jsonb_build_object('product_id',v_pa,'quantity',1),
      jsonb_build_object('product_id','11111111-0000-0000-0000-0000000000e1','quantity',1)));
  PERFORM pg_temp.ti_check(NOT (v_res->>'success')::boolean, 'expected failure, got success');
  SELECT stock_quantity INTO v_sa FROM products WHERE id = v_pa;
  PERFORM pg_temp.ti_check(v_sa = v_sa0 - 2, 'partial deduction leaked: A now '||v_sa);

  INSERT INTO ti_results_025 VALUES ('TI-24','Multi-item order: all items deducted or none',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES ('TI-24','Multi-item order: all items deducted or none',false,SQLERRM);
END $$;

-- ── Results so far ───────────────────────────────────────────
SELECT id, descr, CASE WHEN pass THEN 'PASS' ELSE 'FAIL' END AS result, detail
FROM public.ti_results_025
ORDER BY id;
