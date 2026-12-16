-- ============================================================================
-- SOPHEA MART ADMIN v2 — SUPABASE HIGH-SECURITY & PERFORMANCE MIGRATION
-- Run this in your Supabase Dashboard -> SQL Editor
-- ============================================================================

-- 1. Helper Functions (SECURITY DEFINER avoids RLS recursion on profiles)
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() IN ('admin', 'cashier'), false);
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() = 'admin', false);
$$;

-- 2. Performance Indexes for Fast Admin Lookup (Barcode, Category, Orders)
CREATE INDEX IF NOT EXISTS idx_products_barcode ON public.products (barcode);
CREATE INDEX IF NOT EXISTS idx_products_category ON public.products (category);
CREATE INDEX IF NOT EXISTS idx_products_stock ON public.products (stock);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON public."Orders" (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON public.order_items (order_id);

-- 3. Enable Strict Row-Level Security (RLS) Across All Tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_credits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.free_gifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_settings ENABLE ROW LEVEL SECURITY;

-- 4. Profiles Policies (Prevent Self Role/Points Privilege Escalation!)
DROP POLICY IF EXISTS "profiles_select_self_or_staff" ON public.profiles;
CREATE POLICY "profiles_select_self_or_staff"
  ON public.profiles FOR SELECT
  USING (auth.uid() = id OR public.is_staff());

DROP POLICY IF EXISTS "profiles_update_admin_only" ON public.profiles;
CREATE POLICY "profiles_update_admin_only"
  ON public.profiles FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Prevent any non-admin from altering role or points via trigger
CREATE OR REPLACE FUNCTION public.protect_profile_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    IF NEW.role IS DISTINCT FROM OLD.role OR NEW.points IS DISTINCT FROM OLD.points THEN
      RAISE EXCEPTION 'Only admins may modify role or points';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_privileged ON public.profiles;
CREATE TRIGGER trg_protect_profile_privileged
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_privileged_columns();

-- 5. Products Policies (Staff Read, Admin Write, Cashier can toggle stock via RPC)
DROP POLICY IF EXISTS "products_staff_select" ON public.products;
CREATE POLICY "products_staff_select"
  ON public.products FOR SELECT
  USING (public.is_staff());

DROP POLICY IF EXISTS "products_admin_insert" ON public.products;
CREATE POLICY "products_admin_insert"
  ON public.products FOR INSERT
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "products_admin_update" ON public.products;
CREATE POLICY "products_admin_update"
  ON public.products FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "products_admin_delete" ON public.products;
CREATE POLICY "products_admin_delete"
  ON public.products FOR DELETE
  USING (public.is_admin());

-- 6. Orders, Order Items & Customer Credits (Staff Read/Create/Update, Admin-Only Delete)
DROP POLICY IF EXISTS "orders_staff_all" ON public."Orders";
DROP POLICY IF EXISTS "orders_staff_select" ON public."Orders";
DROP POLICY IF EXISTS "orders_staff_insert" ON public."Orders";
DROP POLICY IF EXISTS "orders_staff_update" ON public."Orders";
DROP POLICY IF EXISTS "orders_admin_delete" ON public."Orders";
CREATE POLICY "orders_staff_select"
  ON public."Orders" FOR SELECT
  USING (public.is_staff());
CREATE POLICY "orders_staff_insert"
  ON public."Orders" FOR INSERT
  WITH CHECK (public.is_staff());
CREATE POLICY "orders_staff_update"
  ON public."Orders" FOR UPDATE
  USING (public.is_staff())
  WITH CHECK (public.is_staff());
CREATE POLICY "orders_admin_delete"
  ON public."Orders" FOR DELETE
  USING (public.is_admin());

DROP POLICY IF EXISTS "order_items_staff_all" ON public.order_items;
DROP POLICY IF EXISTS "order_items_staff_select" ON public.order_items;
DROP POLICY IF EXISTS "order_items_staff_insert" ON public.order_items;
DROP POLICY IF EXISTS "order_items_staff_update" ON public.order_items;
DROP POLICY IF EXISTS "order_items_admin_delete" ON public.order_items;
CREATE POLICY "order_items_staff_select"
  ON public.order_items FOR SELECT
  USING (public.is_staff());
CREATE POLICY "order_items_staff_insert"
  ON public.order_items FOR INSERT
  WITH CHECK (public.is_staff());
CREATE POLICY "order_items_staff_update"
  ON public.order_items FOR UPDATE
  USING (public.is_staff())
  WITH CHECK (public.is_staff());
CREATE POLICY "order_items_admin_delete"
  ON public.order_items FOR DELETE
  USING (public.is_admin());

DROP POLICY IF EXISTS "credits_staff_all" ON public.customer_credits;
DROP POLICY IF EXISTS "credits_staff_select" ON public.customer_credits;
DROP POLICY IF EXISTS "credits_staff_insert" ON public.customer_credits;
DROP POLICY IF EXISTS "credits_staff_update" ON public.customer_credits;
DROP POLICY IF EXISTS "credits_admin_delete" ON public.customer_credits;
CREATE POLICY "credits_staff_select"
  ON public.customer_credits FOR SELECT
  USING (public.is_staff());
CREATE POLICY "credits_staff_insert"
  ON public.customer_credits FOR INSERT
  WITH CHECK (public.is_staff());
CREATE POLICY "credits_staff_update"
  ON public.customer_credits FOR UPDATE
  USING (public.is_staff())
  WITH CHECK (public.is_staff());
CREATE POLICY "credits_admin_delete"
  ON public.customer_credits FOR DELETE
  USING (public.is_admin());

-- 7. Free Gifts & Store Settings (Staff Read, Admin Write)
DROP POLICY IF EXISTS "gifts_staff_select" ON public.free_gifts;
CREATE POLICY "gifts_staff_select"
  ON public.free_gifts FOR SELECT
  USING (public.is_staff());

DROP POLICY IF EXISTS "gifts_admin_write" ON public.free_gifts;
CREATE POLICY "gifts_admin_write"
  ON public.free_gifts FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "settings_staff_select" ON public.store_settings;
CREATE POLICY "settings_staff_select"
  ON public.store_settings FOR SELECT
  USING (public.is_staff());

DROP POLICY IF EXISTS "settings_admin_write" ON public.store_settings;
CREATE POLICY "settings_admin_write"
  ON public.store_settings FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 8. Admin Audit Log Table (Immutable Activity History)
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id bigserial PRIMARY KEY,
  actor_id uuid DEFAULT auth.uid(),
  action text NOT NULL,
  table_name text NOT NULL,
  record_id text,
  details jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "audit_admin_select" ON public.admin_audit_logs;
CREATE POLICY "audit_admin_select"
  ON public.admin_audit_logs FOR SELECT
  USING (public.is_admin());

CREATE OR REPLACE FUNCTION public.log_product_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.admin_audit_logs (action, table_name, record_id, details)
    VALUES ('INSERT', 'products', NEW.id::text, jsonb_build_object('name', NEW.name, 'price', NEW.price, 'stock', NEW.stock));
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.price IS DISTINCT FROM OLD.price OR NEW.stock IS DISTINCT FROM OLD.stock OR NEW.in_stock IS DISTINCT FROM OLD.in_stock OR NEW.category IS DISTINCT FROM OLD.category THEN
      INSERT INTO public.admin_audit_logs (action, table_name, record_id, details)
      VALUES (
        'UPDATE',
        'products',
        NEW.id::text,
        jsonb_build_object(
          'name', NEW.name,
          'old_price', OLD.price, 'new_price', NEW.price,
          'old_stock', OLD.stock, 'new_stock', NEW.stock,
          'old_in_stock', OLD.in_stock, 'new_in_stock', NEW.in_stock
        )
      );
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    INSERT INTO public.admin_audit_logs (action, table_name, record_id, details)
    VALUES ('DELETE', 'products', OLD.id::text, jsonb_build_object('name', OLD.name, 'barcode', OLD.barcode));
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_product_audit ON public.products;
CREATE TRIGGER trg_product_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.log_product_audit();

-- 9. Atomic POS Sale RPC (Prevents negative stock & race conditions)
CREATE OR REPLACE FUNCTION public.complete_pos_sale(
  p_order_id text,
  p_payment_method text,
  p_total_usd numeric,
  p_total_items integer,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item jsonb;
  v_pid bigint;
  v_qty integer;
  v_price numeric;
  v_name text;
  v_computed_total numeric := 0;
  v_computed_items integer := 0;
BEGIN
  IF NOT public.is_staff() THEN
    RAISE EXCEPTION 'Unauthorized: staff role required';
  END IF;

  IF p_payment_method NOT IN ('cash', 'bank') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;

  -- Compute verified totals from live product prices in DB
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_pid := (v_item->>'product_id')::bigint;
    v_qty := GREATEST(1, COALESCE((v_item->>'quantity')::integer, 1));

    SELECT price, name INTO v_price, v_name
    FROM public.products
    WHERE id = v_pid
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product % not found', v_pid;
    END IF;

    v_computed_total := v_computed_total + (COALESCE(v_price, 0) * v_qty);
    v_computed_items := v_computed_items + v_qty;

    UPDATE public.products
    SET stock = GREATEST(0, COALESCE(stock, 0) - v_qty)
    WHERE id = v_pid;
  END LOOP;

  INSERT INTO public."Orders" (id, user_id, payment_method, total_items, total_usd, status)
  VALUES (
    p_order_id,
    auth.uid(),
    p_payment_method,
    v_computed_items,
    ROUND(v_computed_total, 2),
    'completed'
  );

  INSERT INTO public.order_items (order_id, product_id, product_name, quantity, price)
  SELECT
    p_order_id,
    (elem->>'product_id')::bigint,
    COALESCE(p.name, elem->>'product_name'),
    GREATEST(1, COALESCE((elem->>'quantity')::integer, 1)),
    COALESCE(p.price, 0)
  FROM jsonb_array_elements(p_items) AS elem
  LEFT JOIN public.products p ON p.id = (elem->>'product_id')::bigint;

  RETURN jsonb_build_object(
    'id', p_order_id,
    'total_usd', ROUND(v_computed_total, 2),
    'total_items', v_computed_items,
    'status', 'completed'
  );
END;
$$;

-- ==============================================================================
-- v2.5 FREE-TIER PERFORMANCE, COST/EXPIRY & DELTA SYNC UPGRADES (Idempotent)
-- ==============================================================================

-- 10. Product Margin Cost, Expiry Date, Supplier & Auto-Updated Timestamp
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS cost_price numeric(10, 2),
  ADD COLUMN IF NOT EXISTS expiry_date date,
  ADD COLUMN IF NOT EXISTS supplier_name text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION public.set_products_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_products_updated_at ON public.products;
CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.set_products_updated_at();

-- 11. Deleted-Product Tombstones (allows IndexedDB Delta Sync to mirror deletes)
CREATE TABLE IF NOT EXISTS public.product_tombstones (
  id bigint PRIMARY KEY,
  deleted_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.product_tombstones ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff can read product tombstones" ON public.product_tombstones;
CREATE POLICY "Staff can read product tombstones" ON public.product_tombstones
  FOR SELECT USING (public.is_staff());

CREATE OR REPLACE FUNCTION public.record_product_tombstone()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.product_tombstones (id, deleted_at)
  VALUES (OLD.id, now())
  ON CONFLICT (id) DO UPDATE SET deleted_at = EXCLUDED.deleted_at;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_product_tombstone ON public.products;
CREATE TRIGGER trg_product_tombstone
  AFTER DELETE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.record_product_tombstone();

-- 12. Performance Indexes for Search, Expiry Alerts & Server-Paginated Orders
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS idx_products_updated_at ON public.products (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_products_expiry_date ON public.products (expiry_date) WHERE expiry_date IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_products_name_trgm ON public.products USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_orders_status_created ON public."Orders" (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_payment_created ON public."Orders" (payment_method, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON public.order_items (order_id);
CREATE INDEX IF NOT EXISTS idx_tombstones_deleted_at ON public.product_tombstones (deleted_at DESC);

-- 13. Incremental Delta Sync RPC (transfers only rows changed since p_since)
CREATE OR REPLACE FUNCTION public.get_products_delta(p_since timestamptz)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := now();
  v_cutoff timestamptz := COALESCE(p_since, to_timestamp(0)) - interval '2 seconds';
  v_upserted jsonb;
  v_deleted jsonb;
BEGIN
  IF NOT public.is_staff() THEN
    RAISE EXCEPTION 'Unauthorized: staff role required';
  END IF;

  SELECT COALESCE(jsonb_agg(p ORDER BY p.id DESC), '[]'::jsonb)
  INTO v_upserted
  FROM public.products p
  WHERE p.updated_at >= v_cutoff;

  SELECT COALESCE(jsonb_agg(t.id), '[]'::jsonb)
  INTO v_deleted
  FROM public.product_tombstones t
  WHERE t.deleted_at >= v_cutoff;

  RETURN jsonb_build_object(
    'server_time', v_now,
    'upserted', v_upserted,
    'deleted_ids', v_deleted
  );
END;
$$;

-- 14. Lightweight Dashboard Summary RPC (replaces fetching 500 orders + 2000 items)
CREATE OR REPLACE FUNCTION public.get_dashboard_summary()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Phnom_Penh')::date;
  v_total_orders integer;
  v_pending_orders integer;
  v_total_revenue numeric;
  v_today_orders integer;
  v_today_revenue numeric;
  v_total_users integer;
  v_last_7 jsonb;
  v_top_items jsonb;
BEGIN
  IF NOT public.is_staff() THEN
    RAISE EXCEPTION 'Unauthorized: staff role required';
  END IF;

  SELECT
    COUNT(*) FILTER (WHERE COALESCE(status, '') <> 'voided')::integer,
    COUNT(*) FILTER (WHERE status = 'pending')::integer,
    COALESCE(SUM(total_usd) FILTER (WHERE status = 'completed'), 0),
    COUNT(*) FILTER (
      WHERE COALESCE(status, '') <> 'voided'
        AND (created_at AT TIME ZONE 'Asia/Phnom_Penh')::date = v_today
    )::integer,
    COALESCE(
      SUM(total_usd) FILTER (
        WHERE status = 'completed'
          AND (created_at AT TIME ZONE 'Asia/Phnom_Penh')::date = v_today
      ),
      0
    )
  INTO
    v_total_orders,
    v_pending_orders,
    v_total_revenue,
    v_today_orders,
    v_today_revenue
  FROM public."Orders";

  SELECT COUNT(*)::integer INTO v_total_users FROM public.profiles;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('day', d.day_key, 'revenue', d.rev) ORDER BY d.day_key), '[]'::jsonb)
  INTO v_last_7
  FROM (
    SELECT
      to_char((created_at AT TIME ZONE 'Asia/Phnom_Penh')::date, 'YYYY-MM-DD') AS day_key,
      ROUND(COALESCE(SUM(total_usd), 0), 2) AS rev
    FROM public."Orders"
    WHERE status = 'completed'
      AND (created_at AT TIME ZONE 'Asia/Phnom_Penh')::date >= (v_today - 6)
    GROUP BY 1
  ) d;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'name', s.product_name,
        'qty', s.total_qty,
        'revenue', s.total_rev
      )
    ),
    '[]'::jsonb
  )
  INTO v_top_items
  FROM (
    SELECT
      COALESCE(oi.product_name, 'Unknown') AS product_name,
      SUM(COALESCE(oi.quantity, 0))::integer AS total_qty,
      ROUND(SUM(COALESCE(oi.quantity, 0) * COALESCE(oi.price, 0)), 2) AS total_rev
    FROM public.order_items oi
    INNER JOIN public."Orders" o ON o.id = oi.order_id
    WHERE o.status = 'completed'
    GROUP BY 1
    ORDER BY 3 DESC
    LIMIT 5
  ) s;

  RETURN jsonb_build_object(
    'total_orders', COALESCE(v_total_orders, 0),
    'pending_orders', COALESCE(v_pending_orders, 0),
    'total_revenue', ROUND(COALESCE(v_total_revenue, 0), 2),
    'today_orders', COALESCE(v_today_orders, 0),
    'today_revenue', ROUND(COALESCE(v_today_revenue, 0), 2),
    'total_users', COALESCE(v_total_users, 0),
    'last_7_days', v_last_7,
    'top_items', v_top_items
  );
END;
$$;

-- 15. Daily Closing Report RPC (Cash / Bank Split, Credits & Tracked Profit)
ALTER TABLE public."Orders"
  ADD COLUMN IF NOT EXISTS discount_usd numeric(10, 2) NOT NULL DEFAULT 0;

ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS pack_qty integer NOT NULL DEFAULT 1;

CREATE OR REPLACE FUNCTION public.get_daily_closing_report(p_date date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_date date := COALESCE(p_date, (now() AT TIME ZONE 'Asia/Phnom_Penh')::date);
  v_cash numeric := 0;
  v_bank numeric := 0;
  v_completed integer := 0;
  v_pending integer := 0;
  v_items_sold integer := 0;
  v_unpaid_credits numeric := 0;
  v_tracked_cost numeric := 0;
  v_tracked_sales numeric := 0;
  v_tracked_discounts numeric := 0;
BEGIN
  IF NOT public.is_staff() THEN
    RAISE EXCEPTION 'Unauthorized: staff role required';
  END IF;

  SELECT
    COALESCE(SUM(total_usd) FILTER (WHERE status = 'completed' AND LOWER(COALESCE(payment_method, 'cash')) <> 'bank'), 0),
    COALESCE(SUM(total_usd) FILTER (WHERE status = 'completed' AND LOWER(COALESCE(payment_method, 'cash')) = 'bank'), 0),
    COUNT(*) FILTER (WHERE status = 'completed')::integer,
    COUNT(*) FILTER (WHERE status = 'pending')::integer,
    COALESCE(SUM(total_items) FILTER (WHERE status = 'completed'), 0)::integer
  INTO v_cash, v_bank, v_completed, v_pending, v_items_sold
  FROM public."Orders"
  WHERE (created_at AT TIME ZONE 'Asia/Phnom_Penh')::date = v_date;

  SELECT COALESCE(SUM(total_usd), 0)
  INTO v_unpaid_credits
  FROM public.customer_credits
  WHERE status = 'Unpaid';

  SELECT
    COALESCE(SUM(oi.quantity * COALESCE(oi.pack_qty, 1) * p.cost_price), 0),
    COALESCE(SUM(oi.quantity * oi.price), 0)
  INTO v_tracked_cost, v_tracked_sales
  FROM public.order_items oi
  INNER JOIN public."Orders" o ON o.id = oi.order_id
  INNER JOIN public.products p ON p.id = oi.product_id
  WHERE o.status = 'completed'
    AND (o.created_at AT TIME ZONE 'Asia/Phnom_Penh')::date = v_date
    AND p.cost_price IS NOT NULL
    AND p.cost_price > 0;

  SELECT COALESCE(SUM(COALESCE(o.discount_usd, 0)), 0)
  INTO v_tracked_discounts
  FROM public."Orders" o
  WHERE o.status = 'completed'
    AND (o.created_at AT TIME ZONE 'Asia/Phnom_Penh')::date = v_date
    AND EXISTS (
      SELECT 1
      FROM public.order_items oi2
      INNER JOIN public.products p2 ON p2.id = oi2.product_id
      WHERE oi2.order_id = o.id
        AND p2.cost_price IS NOT NULL
        AND p2.cost_price > 0
    );

  RETURN jsonb_build_object(
    'date', to_char(v_date, 'YYYY-MM-DD'),
    'total_revenue', ROUND(v_cash + v_bank, 2),
    'cash_revenue', ROUND(v_cash, 2),
    'bank_revenue', ROUND(v_bank, 2),
    'completed_orders', COALESCE(v_completed, 0),
    'pending_orders', COALESCE(v_pending, 0),
    'items_sold', COALESCE(v_items_sold, 0),
    'unpaid_credits_total', ROUND(COALESCE(v_unpaid_credits, 0), 2),
    'estimated_cost', ROUND(COALESCE(v_tracked_cost, 0), 2),
    'estimated_profit', ROUND(COALESCE((v_tracked_sales - v_tracked_discounts) - v_tracked_cost, 0), 2)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.complete_pos_sale(text, text, numeric, integer, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_products_delta(timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_dashboard_summary() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_daily_closing_report(date) TO authenticated;

-- ==============================================================================
-- v3.0 FINANCIAL REPORTS, STORE EXPENSES, SAFE ORDER CLEANUP & VOID RESTOCK
-- ==============================================================================

-- 16. Store Expenses Ledger (Admin-Only via RLS)
CREATE TABLE IF NOT EXISTS public.store_expenses (
  id bigserial PRIMARY KEY,
  title text NOT NULL,
  category text NOT NULL DEFAULT 'other',
  amount_usd numeric(10, 2) NOT NULL CHECK (amount_usd >= 0),
  expense_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Phnom_Penh')::date),
  notes text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.store_expenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "expenses_admin_all" ON public.store_expenses;
CREATE POLICY "expenses_admin_all" ON public.store_expenses
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE INDEX IF NOT EXISTS idx_store_expenses_date ON public.store_expenses (expense_date DESC);

-- 17. POS Discount Column + Updated Atomic POS Sale RPC (supports 5 or 6 args via DEFAULT 0)
ALTER TABLE public."Orders"
  ADD COLUMN IF NOT EXISTS discount_usd numeric(10, 2) NOT NULL DEFAULT 0;

DROP FUNCTION IF EXISTS public.complete_pos_sale(text, text, numeric, integer, jsonb);
DROP FUNCTION IF EXISTS public.complete_pos_sale(text, text, numeric, integer, jsonb, numeric);

CREATE OR REPLACE FUNCTION public.complete_pos_sale(
  p_order_id text,
  p_payment_method text,
  p_total_usd numeric,
  p_total_items integer,
  p_items jsonb,
  p_discount_usd numeric DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item jsonb;
  v_pid bigint;
  v_qty integer;
  v_price numeric;
  v_name text;
  v_computed_subtotal numeric := 0;
  v_safe_discount numeric := 0;
  v_final_total numeric := 0;
  v_computed_items integer := 0;
BEGIN
  IF NOT public.is_staff() THEN
    RAISE EXCEPTION 'Unauthorized: staff role required';
  END IF;

  IF p_payment_method NOT IN ('cash', 'bank') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_pid := (v_item->>'product_id')::bigint;
    v_qty := GREATEST(1, COALESCE((v_item->>'quantity')::integer, 1));

    SELECT price, name INTO v_price, v_name
    FROM public.products
    WHERE id = v_pid
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product % not found', v_pid;
    END IF;

    v_computed_subtotal := v_computed_subtotal + (COALESCE(v_price, 0) * v_qty);
    v_computed_items := v_computed_items + v_qty;

    UPDATE public.products
    SET stock = GREATEST(0, COALESCE(stock, 0) - v_qty)
    WHERE id = v_pid;
  END LOOP;

  v_safe_discount := LEAST(
    ROUND(v_computed_subtotal, 2),
    GREATEST(0, ROUND(COALESCE(p_discount_usd, 0), 2))
  );
  v_final_total := GREATEST(0, ROUND(v_computed_subtotal - v_safe_discount, 2));

  INSERT INTO public."Orders" (id, user_id, payment_method, total_items, total_usd, discount_usd, status)
  VALUES (
    p_order_id,
    auth.uid(),
    p_payment_method,
    v_computed_items,
    v_final_total,
    v_safe_discount,
    'completed'
  );

  INSERT INTO public.order_items (order_id, product_id, product_name, quantity, price)
  SELECT
    p_order_id,
    (elem->>'product_id')::bigint,
    COALESCE(p.name, elem->>'product_name'),
    GREATEST(1, COALESCE((elem->>'quantity')::integer, 1)),
    COALESCE(p.price, 0)
  FROM jsonb_array_elements(p_items) AS elem
  LEFT JOIN public.products p ON p.id = (elem->>'product_id')::bigint;

  RETURN jsonb_build_object(
    'id', p_order_id,
    'total_usd', v_final_total,
    'discount_usd', v_safe_discount,
    'total_items', v_computed_items,
    'status', 'completed'
  );
END;
$$;

-- 18. Admin-Only Atomic Order Delete / Clear History RPC
CREATE OR REPLACE FUNCTION public.admin_delete_orders(
  p_order_ids text[] DEFAULT ARRAY[]::text[],
  p_delete_all boolean DEFAULT false,
  p_older_than_days integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target_ids text[];
  v_deleted integer := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  IF p_delete_all THEN
    SELECT COALESCE(array_agg(id), ARRAY[]::text[]) INTO v_target_ids FROM public."Orders";
  ELSIF p_older_than_days IS NOT NULL AND p_older_than_days >= 1 THEN
    SELECT COALESCE(array_agg(id), ARRAY[]::text[]) INTO v_target_ids
    FROM public."Orders"
    WHERE created_at < (now() - make_interval(days => p_older_than_days));
  ELSE
    SELECT COALESCE(array_agg(id), ARRAY[]::text[]) INTO v_target_ids
    FROM public."Orders"
    WHERE id = ANY(p_order_ids);
  END IF;

  v_deleted := COALESCE(array_length(v_target_ids, 1), 0);
  IF v_deleted > 0 THEN
    DELETE FROM public.order_items WHERE order_id = ANY(v_target_ids);
    DELETE FROM public."Orders" WHERE id = ANY(v_target_ids);

    INSERT INTO public.admin_audit_logs (action, table_name, record_id, details)
    VALUES (
      'DELETE',
      'Orders',
      CASE WHEN p_delete_all THEN 'ALL' ELSE v_target_ids[1] END,
      jsonb_build_object(
        'name', CASE WHEN p_delete_all THEN 'Cleared All Orders' ELSE 'Deleted Orders Batch' END,
        'deleted_count', v_deleted,
        'older_than_days', p_older_than_days
      )
    );
  END IF;

  RETURN jsonb_build_object('deleted_count', v_deleted);
END;
$$;

-- 19. Admin-Only Order Void & Auto-Restock RPC
CREATE OR REPLACE FUNCTION public.admin_void_order(
  p_order_id text,
  p_restock boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status text;
  v_total numeric;
  v_item record;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  SELECT status, total_usd INTO v_status, v_total
  FROM public."Orders"
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order % not found', p_order_id;
  END IF;

  IF v_status = 'voided' THEN
    RETURN jsonb_build_object('id', p_order_id, 'status', 'voided', 'already_voided', true);
  END IF;

  IF p_restock AND v_status IN ('completed', 'pending') THEN
    FOR v_item IN
      SELECT product_id, SUM(COALESCE(quantity, 0) * COALESCE(pack_qty, 1))::integer AS qty
      FROM public.order_items
      WHERE order_id = p_order_id AND product_id IS NOT NULL
      GROUP BY product_id
    LOOP
      UPDATE public.products
      SET stock = COALESCE(stock, 0) + v_item.qty,
          in_stock = true
      WHERE id = v_item.product_id;
    END LOOP;
  END IF;

  UPDATE public."Orders"
  SET status = 'voided'
  WHERE id = p_order_id;

  DELETE FROM public.customer_credits
  WHERE LOWER(TRIM(COALESCE(status, ''))) = 'unpaid'
    AND items_desc ILIKE '%[' || p_order_id || ']%';

  INSERT INTO public.admin_audit_logs (action, table_name, record_id, details)
  VALUES (
    'UPDATE',
    'Orders',
    p_order_id,
    jsonb_build_object('name', 'Void Order ' || p_order_id, 'total_usd', v_total, 'restocked', p_restock)
  );

  RETURN jsonb_build_object('id', p_order_id, 'status', 'voided', 'restocked', p_restock);
END;
$$;

-- 20. Financial Reports RPC (Gross Sales, Collected, COGS, Expenses, Net Profit, Categories, Monthly, Aging Credits)
CREATE OR REPLACE FUNCTION public.get_financial_report(
  p_start_date date DEFAULT NULL,
  p_end_date date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Phnom_Penh')::date;
  v_gross_billed numeric := 0;
  v_collected numeric := 0;
  v_pending_amt numeric := 0;
  v_total_orders integer := 0;
  v_completed_orders integer := 0;
  v_cash_rev numeric := 0;
  v_bank_rev numeric := 0;
  v_cash_cnt integer := 0;
  v_bank_cnt integer := 0;
  v_cogs numeric := 0;
  v_expenses numeric := 0;
  v_categories jsonb := '[]'::jsonb;
  v_monthly jsonb := '[]'::jsonb;
  v_exp_breakdown jsonb := '[]'::jsonb;
  v_aging jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  SELECT
    COALESCE(SUM(total_usd) FILTER (WHERE status <> 'voided'), 0),
    COALESCE(SUM(total_usd) FILTER (WHERE status = 'completed'), 0),
    COALESCE(SUM(total_usd) FILTER (WHERE status = 'pending'), 0),
    COUNT(*) FILTER (WHERE status <> 'voided')::integer,
    COUNT(*) FILTER (WHERE status = 'completed')::integer,
    COALESCE(SUM(total_usd) FILTER (WHERE status = 'completed' AND LOWER(COALESCE(payment_method, 'cash')) <> 'bank'), 0),
    COALESCE(SUM(total_usd) FILTER (WHERE status = 'completed' AND LOWER(COALESCE(payment_method, 'cash')) = 'bank'), 0),
    COUNT(*) FILTER (WHERE status = 'completed' AND LOWER(COALESCE(payment_method, 'cash')) <> 'bank')::integer,
    COUNT(*) FILTER (WHERE status = 'completed' AND LOWER(COALESCE(payment_method, 'cash')) = 'bank')::integer
  INTO
    v_gross_billed, v_collected, v_pending_amt, v_total_orders, v_completed_orders,
    v_cash_rev, v_bank_rev, v_cash_cnt, v_bank_cnt
  FROM public."Orders"
  WHERE (p_start_date IS NULL OR (created_at AT TIME ZONE 'Asia/Phnom_Penh')::date >= p_start_date)
    AND (p_end_date IS NULL OR (created_at AT TIME ZONE 'Asia/Phnom_Penh')::date <= p_end_date);

  SELECT COALESCE(SUM(COALESCE(oi.quantity, 0) * COALESCE(oi.pack_qty, 1) * COALESCE(p.cost_price, 0)), 0)
  INTO v_cogs
  FROM public.order_items oi
  INNER JOIN public."Orders" o ON o.id = oi.order_id
  LEFT JOIN public.products p ON p.id = oi.product_id
  WHERE o.status = 'completed'
    AND (p_start_date IS NULL OR (o.created_at AT TIME ZONE 'Asia/Phnom_Penh')::date >= p_start_date)
    AND (p_end_date IS NULL OR (o.created_at AT TIME ZONE 'Asia/Phnom_Penh')::date <= p_end_date);

  SELECT COALESCE(SUM(amount_usd), 0)
  INTO v_expenses
  FROM public.store_expenses
  WHERE (p_start_date IS NULL OR expense_date >= p_start_date)
    AND (p_end_date IS NULL OR expense_date <= p_end_date);

  SELECT COALESCE(
    jsonb_agg(jsonb_build_object('category', e.category, 'total', e.total_amt) ORDER BY e.total_amt DESC),
    '[]'::jsonb
  )
  INTO v_exp_breakdown
  FROM (
    SELECT category, ROUND((COALESCE(SUM(amount_usd), 0))::numeric, 2) AS total_amt
    FROM public.store_expenses
    WHERE (p_start_date IS NULL OR expense_date >= p_start_date)
      AND (p_end_date IS NULL OR expense_date <= p_end_date)
    GROUP BY category
  ) e;

  SELECT COALESCE(
    jsonb_agg(jsonb_build_object('category', c.cat, 'revenue', c.rev, 'qty', c.qty)),
    '[]'::jsonb
  )
  INTO v_categories
  FROM (
    SELECT
      COALESCE(NULLIF(TRIM(p.category::text), ''), 'Uncategorized') AS cat,
      ROUND((COALESCE(SUM(COALESCE(oi.quantity, 0) * COALESCE(oi.price, 0)), 0))::numeric, 2) AS rev,
      SUM(COALESCE(oi.quantity, 0))::integer AS qty
    FROM public.order_items oi
    INNER JOIN public."Orders" o ON o.id = oi.order_id
    LEFT JOIN public.products p ON p.id = oi.product_id
    WHERE o.status = 'completed'
      AND (p_start_date IS NULL OR (o.created_at AT TIME ZONE 'Asia/Phnom_Penh')::date >= p_start_date)
      AND (p_end_date IS NULL OR (o.created_at AT TIME ZONE 'Asia/Phnom_Penh')::date <= p_end_date)
    GROUP BY 1
    ORDER BY 2 DESC
    LIMIT 8
  ) c;

  WITH order_months AS (
    SELECT
      to_char((created_at AT TIME ZONE 'Asia/Phnom_Penh')::date, 'YYYY-MM') AS period,
      COUNT(*) FILTER (WHERE COALESCE(status, '') <> 'voided')::integer AS orders,
      COALESCE(SUM(total_usd) FILTER (WHERE COALESCE(status, '') <> 'voided'), 0)::numeric AS billed,
      COALESCE(SUM(total_usd) FILTER (WHERE status = 'completed'), 0)::numeric AS collected,
      COALESCE(SUM(total_usd) FILTER (WHERE status = 'pending'), 0)::numeric AS pending
    FROM public."Orders"
    GROUP BY 1
  ),
  cogs_months AS (
    SELECT
      to_char((o.created_at AT TIME ZONE 'Asia/Phnom_Penh')::date, 'YYYY-MM') AS period,
      COALESCE(SUM(COALESCE(oi.quantity, 0) * COALESCE(oi.pack_qty, 1) * COALESCE(p.cost_price, 0)), 0)::numeric AS cogs
    FROM public.order_items oi
    INNER JOIN public."Orders" o ON o.id = oi.order_id
    LEFT JOIN public.products p ON p.id = oi.product_id
    WHERE o.status = 'completed'
    GROUP BY 1
  ),
  expense_months AS (
    SELECT
      to_char(expense_date, 'YYYY-MM') AS period,
      COALESCE(SUM(amount_usd), 0)::numeric AS expenses
    FROM public.store_expenses
    GROUP BY 1
  ),
  all_periods AS (
    SELECT period FROM order_months
    UNION
    SELECT period FROM expense_months
  ),
  top_periods AS (
    SELECT period FROM all_periods WHERE period IS NOT NULL ORDER BY period DESC LIMIT 24
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'period', ap.period,
        'orders', COALESCE(om.orders, 0),
        'billed', ROUND(COALESCE(om.billed, 0)::numeric, 2),
        'collected', ROUND(COALESCE(om.collected, 0)::numeric, 2),
        'pending', ROUND(COALESCE(om.pending, 0)::numeric, 2),
        'cogs', ROUND(COALESCE(cm.cogs, 0)::numeric, 2),
        'expenses', ROUND(COALESCE(em.expenses, 0)::numeric, 2),
        'net_profit', ROUND((COALESCE(om.collected, 0) - COALESCE(cm.cogs, 0) - COALESCE(em.expenses, 0))::numeric, 2)
      )
      ORDER BY ap.period DESC
    ),
    '[]'::jsonb
  )
  INTO v_monthly
  FROM top_periods ap
  LEFT JOIN order_months om ON om.period = ap.period
  LEFT JOIN cogs_months cm ON cm.period = ap.period
  LEFT JOIN expense_months em ON em.period = ap.period;

  WITH safe_credits AS (
    SELECT
      COALESCE(total_usd, 0)::numeric AS amount_usd,
      CASE
        WHEN NULLIF(TRIM(COALESCE(due_date::text, '')), '') ~ '^\d{4}-\d{2}-\d{2}'
        THEN SUBSTRING(TRIM(due_date::text) FROM 1 FOR 10)::date
        ELSE NULL
      END AS parsed_due_date
    FROM public.customer_credits
    WHERE LOWER(TRIM(COALESCE(status, ''))) = 'unpaid'
  )
  SELECT jsonb_build_object(
    'current_total', ROUND(COALESCE(SUM(amount_usd) FILTER (WHERE parsed_due_date IS NULL OR parsed_due_date >= v_today), 0)::numeric, 2),
    'overdue_1_30_total', ROUND(COALESCE(SUM(amount_usd) FILTER (WHERE parsed_due_date IS NOT NULL AND parsed_due_date < v_today AND parsed_due_date >= (v_today - 30)), 0)::numeric, 2),
    'overdue_over_30_total', ROUND(COALESCE(SUM(amount_usd) FILTER (WHERE parsed_due_date IS NOT NULL AND parsed_due_date < (v_today - 30)), 0)::numeric, 2),
    'total_unpaid', ROUND(COALESCE(SUM(amount_usd), 0)::numeric, 2),
    'count', COUNT(*)::integer
  )
  INTO v_aging
  FROM safe_credits;

  RETURN jsonb_build_object(
    'summary', jsonb_build_object(
      'gross_billed', ROUND(COALESCE(v_gross_billed, 0)::numeric, 2),
      'collected', ROUND(COALESCE(v_collected, 0)::numeric, 2),
      'pending_amount', ROUND(COALESCE(v_pending_amt, 0)::numeric, 2),
      'total_orders', COALESCE(v_total_orders, 0),
      'completed_orders', COALESCE(v_completed_orders, 0),
      'cash_revenue', ROUND(COALESCE(v_cash_rev, 0)::numeric, 2),
      'bank_revenue', ROUND(COALESCE(v_bank_rev, 0)::numeric, 2),
      'cash_count', COALESCE(v_cash_cnt, 0),
      'bank_count', COALESCE(v_bank_cnt, 0),
      'cogs', ROUND(COALESCE(v_cogs, 0)::numeric, 2),
      'expenses', ROUND(COALESCE(v_expenses, 0)::numeric, 2),
      'net_profit', ROUND((COALESCE(v_collected, 0) - COALESCE(v_cogs, 0) - COALESCE(v_expenses, 0))::numeric, 2)
    ),
    'expense_breakdown', v_exp_breakdown,
    'category_breakdown', v_categories,
    'monthly_series', v_monthly,
    'aging_receivables', COALESCE(v_aging, '{}'::jsonb)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.complete_pos_sale(text, text, numeric, integer, jsonb, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_products_delta(timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_dashboard_summary() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_daily_closing_report(date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_orders(text[], boolean, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_void_order(text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_financial_report(date, date) TO authenticated;

-- ==============================================================================
-- v4.0 WHOLESALE CASE PRICING, CASHIER SHIFTS, CREDIT POS & STOCKTAKE AUDIT
-- ==============================================================================

-- 21. Wholesale / Case Barcode Columns on Products (100% optional & backwards compatible)
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS case_barcode text,
  ADD COLUMN IF NOT EXISTS case_pack_qty integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS case_price numeric(10, 2);

CREATE INDEX IF NOT EXISTS idx_products_case_barcode
  ON public.products (case_barcode)
  WHERE case_barcode IS NOT NULL AND case_barcode <> '';

-- 22. Cashier Shifts Handover Table (Staff Insert/Update Own, Admin Read/Manage All)
CREATE TABLE IF NOT EXISTS public.cashier_shifts (
  id bigserial PRIMARY KEY,
  cashier_id uuid DEFAULT auth.uid(),
  cashier_email text,
  cashier_name text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  opening_float numeric(10, 2) NOT NULL DEFAULT 0,
  cash_sales numeric(10, 2) NOT NULL DEFAULT 0,
  bank_sales numeric(10, 2) NOT NULL DEFAULT 0,
  credit_sales numeric(10, 2) NOT NULL DEFAULT 0,
  orders_count integer NOT NULL DEFAULT 0,
  expected_cash numeric(10, 2) NOT NULL DEFAULT 0,
  counted_cash numeric(10, 2),
  notes text,
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);

ALTER TABLE public.cashier_shifts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "shifts_staff_select" ON public.cashier_shifts;
CREATE POLICY "shifts_staff_select" ON public.cashier_shifts
  FOR SELECT USING (public.is_staff());

DROP POLICY IF EXISTS "shifts_staff_insert" ON public.cashier_shifts;
CREATE POLICY "shifts_staff_insert" ON public.cashier_shifts
  FOR INSERT WITH CHECK (public.is_staff() AND (cashier_id = auth.uid() OR public.is_admin()));

DROP POLICY IF EXISTS "shifts_staff_update" ON public.cashier_shifts;
CREATE POLICY "shifts_staff_update" ON public.cashier_shifts
  FOR UPDATE
  USING (public.is_admin() OR (public.is_staff() AND cashier_id = auth.uid()))
  WITH CHECK (public.is_admin() OR (public.is_staff() AND cashier_id = auth.uid()));

CREATE INDEX IF NOT EXISTS idx_cashier_shifts_open ON public.cashier_shifts (status, opened_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_credits_status ON public.customer_credits (status);
CREATE INDEX IF NOT EXISTS idx_customer_credits_created_at ON public.customer_credits (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.admin_audit_logs (created_at DESC);

-- 23. Upgraded Atomic POS Sale RPC (supports Cash/KHQR/Credit + Wholesale Case Pack Verification)
DROP FUNCTION IF EXISTS public.complete_pos_sale(text, text, numeric, integer, jsonb);
DROP FUNCTION IF EXISTS public.complete_pos_sale(text, text, numeric, integer, jsonb, numeric);
DROP FUNCTION IF EXISTS public.complete_pos_sale(text, text, numeric, integer, jsonb, numeric, text);

CREATE OR REPLACE FUNCTION public.complete_pos_sale(
  p_order_id text,
  p_payment_method text,
  p_total_usd numeric,
  p_total_items integer,
  p_items jsonb,
  p_discount_usd numeric DEFAULT 0,
  p_status text DEFAULT 'completed'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item jsonb;
  v_pid bigint;
  v_qty integer;
  v_pack_qty integer;
  v_db_pack integer;
  v_retail_price numeric;
  v_case_price numeric;
  v_line_price numeric;
  v_stock_deduct integer;
  v_name text;
  v_computed_subtotal numeric := 0;
  v_safe_discount numeric := 0;
  v_final_total numeric := 0;
  v_computed_items integer := 0;
  v_safe_status text := CASE WHEN p_status = 'pending' OR p_payment_method = 'credit' THEN 'pending' ELSE 'completed' END;
  v_existing record;
BEGIN
  IF NOT public.is_staff() THEN
    RAISE EXCEPTION 'Unauthorized: staff role required';
  END IF;

  IF p_payment_method NOT IN ('cash', 'bank', 'credit') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Order must contain at least one item';
  END IF;

  -- Idempotency guard for offline POS sync retries (prevents double stock deduction!)
  SELECT id, total_usd, discount_usd, total_items, status
  INTO v_existing
  FROM public."Orders"
  WHERE id = p_order_id
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'id', v_existing.id,
      'total_usd', COALESCE(v_existing.total_usd, 0),
      'discount_usd', COALESCE(v_existing.discount_usd, 0),
      'total_items', COALESCE(v_existing.total_items, 0),
      'status', COALESCE(v_existing.status, v_safe_status),
      'already_exists', true
    );
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_pid := (v_item->>'product_id')::bigint;
    v_qty := GREATEST(1, COALESCE((v_item->>'quantity')::integer, 1));
    v_pack_qty := GREATEST(1, COALESCE((v_item->>'pack_qty')::integer, 1));

    SELECT price, COALESCE(case_pack_qty, 1), case_price, name
    INTO v_retail_price, v_db_pack, v_case_price, v_name
    FROM public.products
    WHERE id = v_pid
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product % not found', v_pid;
    END IF;

    IF v_pack_qty > 1 AND v_db_pack > 1 AND v_pack_qty = v_db_pack AND v_case_price IS NOT NULL THEN
      v_line_price := v_case_price;
      v_stock_deduct := v_qty * v_db_pack;
    ELSE
      v_line_price := COALESCE(v_retail_price, 0);
      v_stock_deduct := v_qty;
    END IF;

    v_computed_subtotal := v_computed_subtotal + (COALESCE(v_line_price, 0) * v_qty);
    v_computed_items := v_computed_items + v_qty;

    UPDATE public.products
    SET stock = GREATEST(0, COALESCE(stock, 0) - v_stock_deduct)
    WHERE id = v_pid;
  END LOOP;

  v_safe_discount := LEAST(
    ROUND(v_computed_subtotal::numeric, 2),
    GREATEST(0, ROUND(COALESCE(p_discount_usd, 0)::numeric, 2))
  );
  v_final_total := GREATEST(0, ROUND((v_computed_subtotal - v_safe_discount)::numeric, 2));

  INSERT INTO public."Orders" (id, user_id, payment_method, total_items, total_usd, discount_usd, status)
  VALUES (
    p_order_id,
    auth.uid(),
    p_payment_method,
    v_computed_items,
    v_final_total,
    v_safe_discount,
    v_safe_status
  );

  INSERT INTO public.order_items (order_id, product_id, product_name, quantity, price, pack_qty)
  SELECT
    p_order_id,
    (elem->>'product_id')::bigint,
    CASE
      WHEN GREATEST(1, COALESCE((elem->>'pack_qty')::integer, 1)) > 1
        AND COALESCE(p.case_pack_qty, 1) > 1
        AND GREATEST(1, COALESCE((elem->>'pack_qty')::integer, 1)) = p.case_pack_qty
        AND p.case_price IS NOT NULL
      THEN COALESCE(p.name, elem->>'product_name') || ' (Case ×' || p.case_pack_qty || ')'
      ELSE COALESCE(p.name, elem->>'product_name')
    END,
    GREATEST(1, COALESCE((elem->>'quantity')::integer, 1)),
    CASE
      WHEN GREATEST(1, COALESCE((elem->>'pack_qty')::integer, 1)) > 1
        AND COALESCE(p.case_pack_qty, 1) > 1
        AND GREATEST(1, COALESCE((elem->>'pack_qty')::integer, 1)) = p.case_pack_qty
        AND p.case_price IS NOT NULL
      THEN p.case_price
      ELSE COALESCE(p.price, 0)
    END,
    CASE
      WHEN GREATEST(1, COALESCE((elem->>'pack_qty')::integer, 1)) > 1
        AND COALESCE(p.case_pack_qty, 1) > 1
        AND GREATEST(1, COALESCE((elem->>'pack_qty')::integer, 1)) = p.case_pack_qty
        AND p.case_price IS NOT NULL
      THEN p.case_pack_qty
      ELSE 1
    END
  FROM jsonb_array_elements(p_items) AS elem
  LEFT JOIN public.products p ON p.id = (elem->>'product_id')::bigint;

  RETURN jsonb_build_object(
    'id', p_order_id,
    'total_usd', v_final_total,
    'discount_usd', v_safe_discount,
    'total_items', v_computed_items,
    'status', v_safe_status
  );
END;
$$;

-- 24. Admin-Only Batch Physical Stocktake & Shrinkage Audit RPC
CREATE OR REPLACE FUNCTION public.record_stocktake_batch(
  p_adjustments jsonb,
  p_log_shrinkage boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row jsonb;
  v_pid bigint;
  v_counted integer;
  v_reason text;
  v_old_stock integer;
  v_cost numeric;
  v_name text;
  v_diff integer;
  v_updated integer := 0;
  v_loss_usd numeric := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  FOR v_row IN SELECT * FROM jsonb_array_elements(COALESCE(p_adjustments, '[]'::jsonb))
  LOOP
    v_pid := (v_row->>'product_id')::bigint;
    v_counted := GREATEST(0, COALESCE((v_row->>'counted_stock')::integer, 0));
    v_reason := COALESCE(NULLIF(TRIM(v_row->>'reason'), ''), 'adjustment');

    SELECT COALESCE(stock, 0), COALESCE(cost_price, 0), name
    INTO v_old_stock, v_cost, v_name
    FROM public.products
    WHERE id = v_pid
    FOR UPDATE;

    IF FOUND AND v_old_stock <> v_counted THEN
      v_diff := v_counted - v_old_stock;
      UPDATE public.products
      SET stock = v_counted,
          in_stock = CASE WHEN v_counted > 0 THEN true ELSE false END
      WHERE id = v_pid;

      v_updated := v_updated + 1;
      IF v_diff < 0 AND v_cost > 0 THEN
        v_loss_usd := v_loss_usd + (ABS(v_diff) * v_cost);
      END IF;

      INSERT INTO public.admin_audit_logs (action, table_name, record_id, details)
      VALUES (
        'UPDATE',
        'products',
        v_pid::text,
        jsonb_build_object(
          'name', COALESCE(v_name, 'Product') || ' (' || v_reason || ')',
          'old_stock', v_old_stock,
          'new_stock', v_counted
        )
      );
    END IF;
  END LOOP;

  IF p_log_shrinkage AND v_loss_usd > 0 THEN
    INSERT INTO public.store_expenses (title, category, amount_usd, notes)
    VALUES (
      'Inventory Stocktake Shrinkage',
      'other',
      ROUND(v_loss_usd::numeric, 2),
      'Auto-logged from physical stocktake (' || v_updated || ' SKU adjustments)'
    );
  END IF;

  RETURN jsonb_build_object(
    'updated_count', v_updated,
    'shrinkage_loss_usd', ROUND(v_loss_usd::numeric, 2)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.complete_pos_sale(text, text, numeric, integer, jsonb, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_stocktake_batch(jsonb, boolean) TO authenticated;

-- ============================================================
-- 25. Store JSON Preferences Column (Exchange Rate & KHQR Config)
-- ============================================================
ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS setting_json jsonb;

-- ============================================================
-- 26. Free-Tier Database Storage Health & Safe Log Pruning RPCs
-- ============================================================
CREATE OR REPLACE FUNCTION public.get_storage_health()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_db_bytes bigint := 0;
  v_products bigint := 0;
  v_orders bigint := 0;
  v_order_items bigint := 0;
  v_audit_logs bigint := 0;
  v_tombstones bigint := 0;
  v_credits bigint := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  SELECT pg_database_size(current_database()) INTO v_db_bytes;
  SELECT COUNT(*) INTO v_products FROM public.products;
  SELECT COUNT(*) INTO v_orders FROM public."Orders";
  SELECT COUNT(*) INTO v_order_items FROM public.order_items;
  SELECT COUNT(*) INTO v_audit_logs FROM public.admin_audit_logs;
  SELECT COUNT(*) INTO v_tombstones FROM public.product_tombstones;
  SELECT COUNT(*) INTO v_credits FROM public.customer_credits;

  RETURN jsonb_build_object(
    'db_bytes', COALESCE(v_db_bytes, 0),
    'db_limit_bytes', 524288000,
    'products_count', COALESCE(v_products, 0),
    'orders_count', COALESCE(v_orders, 0),
    'order_items_count', COALESCE(v_order_items, 0),
    'audit_logs_count', COALESCE(v_audit_logs, 0),
    'tombstones_count', COALESCE(v_tombstones, 0),
    'credits_count', COALESCE(v_credits, 0)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_prune_old_logs(p_keep_days integer DEFAULT 90)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_days integer := GREATEST(7, COALESCE(p_keep_days, 90));
  v_cutoff timestamptz := now() - make_interval(days => v_days);
  v_deleted_logs integer := 0;
  v_deleted_tombstones integer := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  DELETE FROM public.admin_audit_logs WHERE created_at < v_cutoff;
  GET DIAGNOSTICS v_deleted_logs = ROW_COUNT;

  DELETE FROM public.product_tombstones WHERE deleted_at < v_cutoff;
  GET DIAGNOSTICS v_deleted_tombstones = ROW_COUNT;

  RETURN jsonb_build_object(
    'deleted_logs', COALESCE(v_deleted_logs, 0),
    'deleted_tombstones', COALESCE(v_deleted_tombstones, 0),
    'kept_days', v_days
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_storage_health() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_prune_old_logs(integer) TO authenticated;

NOTIFY pgrst, 'reload schema';
