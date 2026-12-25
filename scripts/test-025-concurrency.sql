-- ============================================================
-- Verification half of the concurrency tests TI-4 and TI-25.
-- Run AFTER the two parallel checkout sessions complete.
-- Session SQL (run two of these concurrently via docker exec):
--
--   TI-4 session A/B:
--     SELECT pg_advisory_lock(777777); SELECT pg_advisory_unlock(777777);
--     SELECT public.checkout_and_reserve('TI4-A','9800000401','ti4a@t.com',
--       'pickup',NULL,NULL,'pay_later',NULL,'ti4a-key','ti4a-hash',
--       jsonb_build_array(jsonb_build_object('product_id',
--         '11111111-0000-0000-0000-0000000000a5','quantity',1)));
--     (session B identical but ti4b-key/ti4b-hash)
--
--   TI-25 session A: items [da(1), db(1)] key ti25a-key
--   TI-25 session B: items [db(1), da(1)] key ti25b-key  (reversed order)
-- ============================================================

\set ON_ERROR_STOP on

CREATE OR REPLACE FUNCTION pg_temp.ti_check(cond boolean, msg text)
RETURNS void LANGUAGE plpgsql AS $h$
BEGIN
  IF NOT COALESCE(cond, false) THEN RAISE EXCEPTION '%', msg; END IF;
END $h$;

-- ── TI-4: concurrent checkout for the last unit ──────────────
DO $$
DECLARE
  v_cnt int; v_stock int;
BEGIN
  SELECT count(*) INTO v_cnt
  FROM   orders
  WHERE  idempotency_key IN ('ti4a-key','ti4b-key');
  SELECT stock_quantity INTO v_stock
  FROM   products WHERE id = '11111111-0000-0000-0000-0000000000a5';

  PERFORM pg_temp.ti_check(v_cnt = 1,
    'expected exactly 1 successful checkout, got '||v_cnt);
  PERFORM pg_temp.ti_check(v_stock = 0,
    'expected stock 0 (no oversell), got '||v_stock);

  INSERT INTO ti_results_025 VALUES
    ('TI-4','Concurrent checkout for last unit: exactly one succeeds, no oversell',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES
    ('TI-4','Concurrent checkout for last unit: exactly one succeeds, no oversell',false,SQLERRM);
END $$;

-- ── TI-25: deadlock test, reversed product order ─────────────
DO $$
DECLARE
  v_cnt int; v_sa int; v_sb int;
BEGIN
  SELECT count(*) INTO v_cnt
  FROM   orders
  WHERE  idempotency_key IN ('ti25a-key','ti25b-key');
  SELECT stock_quantity INTO v_sa FROM products WHERE id = '11111111-0000-0000-0000-0000000000b3';
  SELECT stock_quantity INTO v_sb FROM products WHERE id = '11111111-0000-0000-0000-0000000000b4';

  PERFORM pg_temp.ti_check(v_cnt = 2,
    'expected both checkouts to succeed, got '||v_cnt||' (possible deadlock)');
  PERFORM pg_temp.ti_check(v_sa = 18 AND v_sb = 18,
    format('expected stock 18/18 (2 sessions x 1 unit each), got %s/%s', v_sa, v_sb));

  INSERT INTO ti_results_025 VALUES
    ('TI-25','Reversed-order concurrent checkouts resolve without deadlock',true,'');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO ti_results_025 VALUES
    ('TI-25','Reversed-order concurrent checkouts resolve without deadlock',false,SQLERRM);
END $$;

-- ── Final results ────────────────────────────────────────────
SELECT id, descr, CASE WHEN pass THEN 'PASS' ELSE 'FAIL' END AS result, detail
FROM public.ti_results_025
ORDER BY id;
