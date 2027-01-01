-- Counts online orders as sales and stops overselling. Run after 004_shop_orders.sql and before the app version that uses it.
-- It adds functions and triggers only: no table or existing row is changed. To undo it:
--   DROP TRIGGER shop_orders_stock ON public.shop_orders;
--   DROP TRIGGER dashboard_shared_state_stock ON public.dashboard_shared_state;
--   DROP FUNCTION public.shop_check_order(), public.shop_check_saved(), public.shop_stock(jsonb, jsonb), public.shop_online_sales();
BEGIN;

-- Every order that is not cancelled is a sale, at the order's own price, in the month it was created in India.
CREATE FUNCTION public.shop_online_sales() RETURNS jsonb
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT COALESCE(jsonb_agg(to_jsonb(line) ORDER BY line.code, line.month), '[]'::jsonb) FROM (
    SELECT item->>'code' AS code, to_char(created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS month,
      sum((item->>'quantity')::integer) AS sold, sum((item->>'quantity')::integer * (item->>'priceInr')::numeric) AS "amountInr",
      max(created_at) AS "lastOrderedAt"
    FROM public.shop_orders, jsonb_array_elements(items) AS item
    WHERE status <> 'cancelled' GROUP BY 1, 2
  ) AS line
$$;

-- Units left = product count - manual sales - retailer sales - online orders. The triggers pass the list being saved; otherwise the saved one is used.
-- The code must match productCode() in lib/commerce/listing.ts.
CREATE FUNCTION public.shop_stock(p_products jsonb DEFAULT NULL, p_sales jsonb DEFAULT NULL)
RETURNS TABLE (product_id text, code text, units_left numeric, sold numeric)
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH product AS (
    SELECT item->>'id' AS id, max(CASE WHEN jsonb_typeof(item->'productCount') = 'number' THEN (item->>'productCount')::numeric ELSE 0 END) AS total,
      CASE WHEN item->>'id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-' THEN 'P' || upper(left(item->>'id', 8)) END AS code
    FROM jsonb_array_elements(COALESCE(p_products, (SELECT payload FROM public.dashboard_shared_state WHERE storage_key = 'ellextstore:v1:currency-rows'))) AS item
    WHERE item->>'id' IS NOT NULL GROUP BY item->>'id'
  ), saved AS (
    SELECT item->>'sourceId' AS id, sum(CASE WHEN jsonb_typeof(item->'soldCount') = 'number' THEN (item->>'soldCount')::numeric ELSE 0 END
      + CASE WHEN jsonb_typeof(item->'retailerSoldCount') = 'number' THEN (item->>'retailerSoldCount')::numeric ELSE 0 END) AS sold
    FROM jsonb_array_elements(COALESCE(p_sales, (SELECT payload FROM public.dashboard_shared_state WHERE storage_key = 'ellextstore:v1:selling-entries'))) AS item
    GROUP BY 1
  ), online AS (
    SELECT line->>'code' AS code, sum((line->>'sold')::numeric) AS sold FROM jsonb_array_elements(public.shop_online_sales()) AS line GROUP BY 1
  )
  SELECT product.id, product.code, product.total - COALESCE(saved.sold, 0) - COALESCE(online.sold, 0), COALESCE(saved.sold, 0) + COALESCE(online.sold, 0)
  FROM product LEFT JOIN saved ON saved.id = product.id LEFT JOIN online ON online.code = product.code
$$;

-- Both triggers take the same lock, so every check sees all earlier orders and saves. It ends with the transaction.
CREATE FUNCTION public.shop_check_order() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE short jsonb;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.items IS DISTINCT FROM OLD.items OR (OLD.status = 'cancelled' AND NEW.status <> 'cancelled') THEN
      RAISE EXCEPTION 'The products of an order cannot change, and a cancelled order cannot be reopened.' USING ERRCODE = 'EX002';
    END IF;
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('ellextstore:stock'));
  -- The same message again: the unique index reports it, and the app returns the first order.
  IF EXISTS (SELECT 1 FROM public.shop_orders WHERE message_id = NEW.message_id AND status <> 'cancelled') THEN RETURN NEW; END IF;
  SELECT jsonb_agg(jsonb_build_object('code', wanted.code, 'left', GREATEST(COALESCE(stock.units_left, 0), 0))) INTO short
  FROM (SELECT item->>'code' AS code, sum((item->>'quantity')::integer) AS quantity FROM jsonb_array_elements(NEW.items) AS item GROUP BY 1) AS wanted
  LEFT JOIN public.shop_stock() AS stock ON stock.code = wanted.code
  WHERE (stock.units_left >= wanted.quantity) IS NOT TRUE;
  IF short IS NOT NULL THEN RAISE EXCEPTION 'Not enough stock.' USING ERRCODE = 'EX001', DETAIL = short::text; END IF;
  RETURN NEW;
END $$;

-- Only a change that makes a shortage, or makes it worse, is refused. An oversold product can still be corrected.
CREATE FUNCTION public.shop_check_saved() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  before_save jsonb := '[]';
  is_products boolean := NEW.storage_key = 'ellextstore:v1:currency-rows';
  problem record;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ellextstore:stock'));
  IF TG_OP = 'UPDATE' THEN before_save := OLD.payload; END IF;
  SELECT will_be.product_id IS NULL AS deleted, -will_be.units_left AS missing INTO problem
  FROM public.shop_stock(CASE WHEN is_products THEN before_save END, CASE WHEN NOT is_products THEN before_save END) AS was
  LEFT JOIN public.shop_stock(CASE WHEN is_products THEN NEW.payload END, CASE WHEN NOT is_products THEN NEW.payload END) AS will_be ON will_be.product_id = was.product_id
  WHERE (will_be.product_id IS NULL AND was.sold > 0) OR (will_be.units_left < 0 AND will_be.units_left < was.units_left)
  LIMIT 1;
  IF problem.deleted THEN RAISE EXCEPTION 'The product has sales.' USING ERRCODE = 'EX003'; END IF;
  IF problem.missing > 0 THEN RAISE EXCEPTION 'Not enough stock.' USING ERRCODE = 'EX001', DETAIL = problem.missing::text; END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.shop_online_sales(), public.shop_stock(jsonb, jsonb), public.shop_check_order(), public.shop_check_saved() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_online_sales(), public.shop_stock(jsonb, jsonb) TO service_role;

CREATE TRIGGER shop_orders_stock BEFORE INSERT OR UPDATE ON public.shop_orders
  FOR EACH ROW EXECUTE FUNCTION public.shop_check_order();
CREATE TRIGGER dashboard_shared_state_stock BEFORE INSERT OR UPDATE ON public.dashboard_shared_state
  FOR EACH ROW WHEN (NEW.storage_key IN ('ellextstore:v1:currency-rows', 'ellextstore:v1:selling-entries'))
  EXECUTE FUNCTION public.shop_check_saved();

NOTIFY pgrst, 'reload schema';
COMMIT;
