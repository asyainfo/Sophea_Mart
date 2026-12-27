-- ============================================================================
-- SOPHEA MART + SOKLEANG DEPOT — ZERO-ANON SECURITY HARDENING (V2)
-- Protects BOTH systems against anonymous REST / RPC / Storage attacks even if
-- an attacker extracts VITE_SUPABASE_ANON_KEY from browser DevTools.
--
-- ZERO new tables created. 100% Free-Tier safe & idempotent (safe to re-run).
-- Run once in: Supabase Dashboard -> SQL Editor -> New Query -> Run.
-- ============================================================================

-- 1. Ensure fail-closed staff & admin helper functions exist (no RLS recursion)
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
  SELECT COALESCE(
    auth.role() = 'authenticated'
    AND public.current_user_role() IN ('admin', 'cashier'),
    false
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    auth.role() = 'authenticated'
    AND public.current_user_role() = 'admin',
    false
  );
$$;

-- 2. Completely revoke anonymous (unauthenticated) access across public schema
--    (Legitimate admin/cashier users authenticate via Supabase Auth -> role = 'authenticated')
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;

-- Re-grant clean execution of role helpers & operational RPCs ONLY to authenticated users
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_staff() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- 3. Drop ANY legacy permissive / anonymous policies on EVERY Mart & Depot table,
--    and guarantee Row-Level Security is ENABLED on all tables that exist!
DO $$
DECLARE
  v_table text;
  v_pol record;
  v_tables text[] := ARRAY[
    'profiles',
    'products',
    'Orders',
    'order_items',
    'customer_credits',
    'free_gifts',
    'store_settings',
    'store_expenses',
    'admin_audit_logs',
    'product_tombstones',
    'cashier_shifts',
    'depot_materials',
    'depot_customers',
    'depot_orders',
    'depot_deliveries',
    'depot_payments',
    'depot_stock_receipts',
    'depot_expenses'
  ];
BEGIN
  FOREACH v_table IN ARRAY v_tables
  LOOP
    IF to_regclass(format('public.%I', v_table)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);

      -- Remove any dangerous old policies that exposed tables to anon or USING (true)
      FOR v_pol IN
        SELECT policyname
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = v_table
          AND (
            'anon' = ANY(roles)
            OR COALESCE(qual, '') ~* '^\s*\(?true\)?\s*$'
            OR COALESCE(with_check, '') ~* '^\s*\(?true\)?\s*$'
          )
      LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_pol.policyname, v_table);
      END LOOP;
    END IF;
  END LOOP;
END;
$$;

-- 4. Re-assert strict staff-only & admin-only policies across ALL 18 Mart + Depot tables
--    (100% self-contained & explicitly scoped TO authenticated so anon NEVER matches,
--     and NO table can ever lose access after dropping legacy permissive policies!)

-- 4a. profiles: users can read own row; staff can read; ONLY admin can update/delete
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    DROP POLICY IF EXISTS "profiles_select_self_or_staff" ON public.profiles;
    CREATE POLICY "profiles_select_self_or_staff"
      ON public.profiles FOR SELECT TO authenticated
      USING (auth.uid() = id OR public.is_staff());

    DROP POLICY IF EXISTS "profiles_update_admin_only" ON public.profiles;
    CREATE POLICY "profiles_update_admin_only"
      ON public.profiles FOR UPDATE TO authenticated
      USING (public.is_admin())
      WITH CHECK (public.is_admin());

    DROP POLICY IF EXISTS "profiles_delete_admin_only" ON public.profiles;
    CREATE POLICY "profiles_delete_admin_only"
      ON public.profiles FOR DELETE TO authenticated
      USING (public.is_admin());
  END IF;
END;
$$;

-- 4b. products: staff read, admin write/delete (POS stock updates run via SECURITY DEFINER RPC)
DO $$
BEGIN
  IF to_regclass('public.products') IS NOT NULL THEN
    DROP POLICY IF EXISTS "products_staff_select" ON public.products;
    CREATE POLICY "products_staff_select"
      ON public.products FOR SELECT TO authenticated
      USING (public.is_staff());

    DROP POLICY IF EXISTS "products_admin_insert" ON public.products;
    CREATE POLICY "products_admin_insert"
      ON public.products FOR INSERT TO authenticated
      WITH CHECK (public.is_admin());

    DROP POLICY IF EXISTS "products_admin_update" ON public.products;
    CREATE POLICY "products_admin_update"
      ON public.products FOR UPDATE TO authenticated
      USING (public.is_admin()) WITH CHECK (public.is_admin());

    DROP POLICY IF EXISTS "products_admin_delete" ON public.products;
    CREATE POLICY "products_admin_delete"
      ON public.products FOR DELETE TO authenticated
      USING (public.is_admin());
  END IF;
END;
$$;

-- 4c. Orders, order_items, customer_credits: staff R/W, admin-only delete
DO $$
BEGIN
  IF to_regclass('public."Orders"') IS NOT NULL THEN
    DROP POLICY IF EXISTS "orders_staff_all" ON public."Orders";
    DROP POLICY IF EXISTS "orders_staff_select" ON public."Orders";
    DROP POLICY IF EXISTS "orders_staff_insert" ON public."Orders";
    DROP POLICY IF EXISTS "orders_staff_update" ON public."Orders";
    DROP POLICY IF EXISTS "orders_admin_delete" ON public."Orders";

    CREATE POLICY "orders_staff_select"
      ON public."Orders" FOR SELECT TO authenticated
      USING (public.is_staff());
    CREATE POLICY "orders_staff_insert"
      ON public."Orders" FOR INSERT TO authenticated
      WITH CHECK (public.is_staff());
    CREATE POLICY "orders_staff_update"
      ON public."Orders" FOR UPDATE TO authenticated
      USING (public.is_staff()) WITH CHECK (public.is_staff());
    CREATE POLICY "orders_admin_delete"
      ON public."Orders" FOR DELETE TO authenticated
      USING (public.is_admin());
  END IF;

  IF to_regclass('public.order_items') IS NOT NULL THEN
    DROP POLICY IF EXISTS "order_items_staff_all" ON public.order_items;
    DROP POLICY IF EXISTS "order_items_staff_select" ON public.order_items;
    DROP POLICY IF EXISTS "order_items_staff_insert" ON public.order_items;
    DROP POLICY IF EXISTS "order_items_staff_update" ON public.order_items;
    DROP POLICY IF EXISTS "order_items_admin_delete" ON public.order_items;

    CREATE POLICY "order_items_staff_select"
      ON public.order_items FOR SELECT TO authenticated
      USING (public.is_staff());
    CREATE POLICY "order_items_staff_insert"
      ON public.order_items FOR INSERT TO authenticated
      WITH CHECK (public.is_staff());
    CREATE POLICY "order_items_staff_update"
      ON public.order_items FOR UPDATE TO authenticated
      USING (public.is_staff()) WITH CHECK (public.is_staff());
    CREATE POLICY "order_items_admin_delete"
      ON public.order_items FOR DELETE TO authenticated
      USING (public.is_admin());
  END IF;

  IF to_regclass('public.customer_credits') IS NOT NULL THEN
    DROP POLICY IF EXISTS "credits_staff_all" ON public.customer_credits;
    DROP POLICY IF EXISTS "credits_staff_select" ON public.customer_credits;
    DROP POLICY IF EXISTS "credits_staff_insert" ON public.customer_credits;
    DROP POLICY IF EXISTS "credits_staff_update" ON public.customer_credits;
    DROP POLICY IF EXISTS "credits_admin_delete" ON public.customer_credits;

    CREATE POLICY "credits_staff_select"
      ON public.customer_credits FOR SELECT TO authenticated
      USING (public.is_staff());
    CREATE POLICY "credits_staff_insert"
      ON public.customer_credits FOR INSERT TO authenticated
      WITH CHECK (public.is_staff());
    CREATE POLICY "credits_staff_update"
      ON public.customer_credits FOR UPDATE TO authenticated
      USING (public.is_staff()) WITH CHECK (public.is_staff());
    CREATE POLICY "credits_admin_delete"
      ON public.customer_credits FOR DELETE TO authenticated
      USING (public.is_admin());
  END IF;
END;
$$;

-- 4d. free_gifts, store_settings, store_expenses, admin_audit_logs, product_tombstones, cashier_shifts
DO $$
BEGIN
  IF to_regclass('public.free_gifts') IS NOT NULL THEN
    DROP POLICY IF EXISTS "gifts_staff_select" ON public.free_gifts;
    CREATE POLICY "gifts_staff_select"
      ON public.free_gifts FOR SELECT TO authenticated
      USING (public.is_staff());

    DROP POLICY IF EXISTS "gifts_admin_write" ON public.free_gifts;
    CREATE POLICY "gifts_admin_write"
      ON public.free_gifts FOR ALL TO authenticated
      USING (public.is_admin()) WITH CHECK (public.is_admin());
  END IF;

  IF to_regclass('public.store_settings') IS NOT NULL THEN
    DROP POLICY IF EXISTS "settings_staff_select" ON public.store_settings;
    CREATE POLICY "settings_staff_select"
      ON public.store_settings FOR SELECT TO authenticated
      USING (public.is_staff());

    DROP POLICY IF EXISTS "settings_admin_write" ON public.store_settings;
    CREATE POLICY "settings_admin_write"
      ON public.store_settings FOR ALL TO authenticated
      USING (public.is_admin()) WITH CHECK (public.is_admin());
  END IF;

  IF to_regclass('public.store_expenses') IS NOT NULL THEN
    DROP POLICY IF EXISTS "expenses_staff_select" ON public.store_expenses;
    CREATE POLICY "expenses_staff_select"
      ON public.store_expenses FOR SELECT TO authenticated
      USING (public.is_staff());

    DROP POLICY IF EXISTS "expenses_staff_insert" ON public.store_expenses;
    CREATE POLICY "expenses_staff_insert"
      ON public.store_expenses FOR INSERT TO authenticated
      WITH CHECK (public.is_staff());

    DROP POLICY IF EXISTS "expenses_admin_update" ON public.store_expenses;
    CREATE POLICY "expenses_admin_update"
      ON public.store_expenses FOR UPDATE TO authenticated
      USING (public.is_admin()) WITH CHECK (public.is_admin());

    DROP POLICY IF EXISTS "expenses_admin_delete" ON public.store_expenses;
    CREATE POLICY "expenses_admin_delete"
      ON public.store_expenses FOR DELETE TO authenticated
      USING (public.is_admin());
  END IF;

  IF to_regclass('public.admin_audit_logs') IS NOT NULL THEN
    DROP POLICY IF EXISTS "audit_admin_select" ON public.admin_audit_logs;
    CREATE POLICY "audit_admin_select"
      ON public.admin_audit_logs FOR SELECT TO authenticated
      USING (public.is_admin());

    DROP POLICY IF EXISTS "audit_admin_delete" ON public.admin_audit_logs;
    CREATE POLICY "audit_admin_delete"
      ON public.admin_audit_logs FOR DELETE TO authenticated
      USING (public.is_admin());
  END IF;

  IF to_regclass('public.product_tombstones') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Staff can read product tombstones" ON public.product_tombstones;
    DROP POLICY IF EXISTS "tombstones_staff_select" ON public.product_tombstones;
    CREATE POLICY "tombstones_staff_select"
      ON public.product_tombstones FOR SELECT TO authenticated
      USING (public.is_staff());
  END IF;

  IF to_regclass('public.cashier_shifts') IS NOT NULL THEN
    DROP POLICY IF EXISTS "shifts_staff_select" ON public.cashier_shifts;
    CREATE POLICY "shifts_staff_select"
      ON public.cashier_shifts FOR SELECT TO authenticated
      USING (public.is_staff());

    DROP POLICY IF EXISTS "shifts_staff_insert" ON public.cashier_shifts;
    CREATE POLICY "shifts_staff_insert"
      ON public.cashier_shifts FOR INSERT TO authenticated
      WITH CHECK (public.is_staff() AND (cashier_id = auth.uid() OR public.is_admin()));

    DROP POLICY IF EXISTS "shifts_staff_update" ON public.cashier_shifts;
    CREATE POLICY "shifts_staff_update"
      ON public.cashier_shifts FOR UPDATE TO authenticated
      USING (public.is_admin() OR (public.is_staff() AND cashier_id = auth.uid()))
      WITH CHECK (public.is_admin() OR (public.is_staff() AND cashier_id = auth.uid()));

    DROP POLICY IF EXISTS "shifts_admin_delete" ON public.cashier_shifts;
    CREATE POLICY "shifts_admin_delete"
      ON public.cashier_shifts FOR DELETE TO authenticated
      USING (public.is_admin());
  END IF;
END;
$$;

-- 4e. All 7 Sokleang Depot tables: authenticated staff R/W, admin-only delete
DO $$
BEGIN
  IF to_regclass('public.depot_materials') IS NOT NULL THEN
    DROP POLICY IF EXISTS "depot_materials_staff_select" ON public.depot_materials;
    CREATE POLICY "depot_materials_staff_select"
      ON public.depot_materials FOR SELECT TO authenticated
      USING (public.is_staff());

    DROP POLICY IF EXISTS "depot_materials_admin_insert" ON public.depot_materials;
    CREATE POLICY "depot_materials_admin_insert"
      ON public.depot_materials FOR INSERT TO authenticated
      WITH CHECK (public.is_admin());

    DROP POLICY IF EXISTS "depot_materials_staff_update" ON public.depot_materials;
    CREATE POLICY "depot_materials_staff_update"
      ON public.depot_materials FOR UPDATE TO authenticated
      USING (public.is_staff()) WITH CHECK (public.is_staff());

    DROP POLICY IF EXISTS "depot_materials_admin_delete" ON public.depot_materials;
    CREATE POLICY "depot_materials_admin_delete"
      ON public.depot_materials FOR DELETE TO authenticated
      USING (public.is_admin());
  END IF;

  IF to_regclass('public.depot_customers') IS NOT NULL THEN
    DROP POLICY IF EXISTS "depot_customers_staff_select" ON public.depot_customers;
    CREATE POLICY "depot_customers_staff_select"
      ON public.depot_customers FOR SELECT TO authenticated
      USING (public.is_staff());

    DROP POLICY IF EXISTS "depot_customers_staff_insert" ON public.depot_customers;
    CREATE POLICY "depot_customers_staff_insert"
      ON public.depot_customers FOR INSERT TO authenticated
      WITH CHECK (public.is_staff());

    DROP POLICY IF EXISTS "depot_customers_staff_update" ON public.depot_customers;
    CREATE POLICY "depot_customers_staff_update"
      ON public.depot_customers FOR UPDATE TO authenticated
      USING (public.is_staff()) WITH CHECK (public.is_staff());

    DROP POLICY IF EXISTS "depot_customers_admin_delete" ON public.depot_customers;
    CREATE POLICY "depot_customers_admin_delete"
      ON public.depot_customers FOR DELETE TO authenticated
      USING (public.is_admin());
  END IF;

  IF to_regclass('public.depot_orders') IS NOT NULL THEN
    DROP POLICY IF EXISTS "depot_orders_staff_select" ON public.depot_orders;
    CREATE POLICY "depot_orders_staff_select"
      ON public.depot_orders FOR SELECT TO authenticated
      USING (public.is_staff());

    DROP POLICY IF EXISTS "depot_orders_staff_insert" ON public.depot_orders;
    CREATE POLICY "depot_orders_staff_insert"
      ON public.depot_orders FOR INSERT TO authenticated
      WITH CHECK (public.is_staff());

    DROP POLICY IF EXISTS "depot_orders_staff_update" ON public.depot_orders;
    CREATE POLICY "depot_orders_staff_update"
      ON public.depot_orders FOR UPDATE TO authenticated
      USING (public.is_staff()) WITH CHECK (public.is_staff());

    DROP POLICY IF EXISTS "depot_orders_admin_delete" ON public.depot_orders;
    CREATE POLICY "depot_orders_admin_delete"
      ON public.depot_orders FOR DELETE TO authenticated
      USING (public.is_admin());
  END IF;

  IF to_regclass('public.depot_deliveries') IS NOT NULL THEN
    DROP POLICY IF EXISTS "depot_deliveries_staff_select" ON public.depot_deliveries;
    CREATE POLICY "depot_deliveries_staff_select"
      ON public.depot_deliveries FOR SELECT TO authenticated
      USING (public.is_staff());

    DROP POLICY IF EXISTS "depot_deliveries_staff_insert" ON public.depot_deliveries;
    CREATE POLICY "depot_deliveries_staff_insert"
      ON public.depot_deliveries FOR INSERT TO authenticated
      WITH CHECK (public.is_staff());

    DROP POLICY IF EXISTS "depot_deliveries_staff_update" ON public.depot_deliveries;
    CREATE POLICY "depot_deliveries_staff_update"
      ON public.depot_deliveries FOR UPDATE TO authenticated
      USING (public.is_staff()) WITH CHECK (public.is_staff());

    DROP POLICY IF EXISTS "depot_deliveries_admin_delete" ON public.depot_deliveries;
    CREATE POLICY "depot_deliveries_admin_delete"
      ON public.depot_deliveries FOR DELETE TO authenticated
      USING (public.is_admin());
  END IF;

  IF to_regclass('public.depot_payments') IS NOT NULL THEN
    DROP POLICY IF EXISTS "depot_payments_staff_select" ON public.depot_payments;
    CREATE POLICY "depot_payments_staff_select"
      ON public.depot_payments FOR SELECT TO authenticated
      USING (public.is_staff());

    DROP POLICY IF EXISTS "depot_payments_staff_insert" ON public.depot_payments;
    CREATE POLICY "depot_payments_staff_insert"
      ON public.depot_payments FOR INSERT TO authenticated
      WITH CHECK (public.is_staff());

    DROP POLICY IF EXISTS "depot_payments_admin_delete" ON public.depot_payments;
    CREATE POLICY "depot_payments_admin_delete"
      ON public.depot_payments FOR DELETE TO authenticated
      USING (public.is_admin());
  END IF;

  IF to_regclass('public.depot_stock_receipts') IS NOT NULL THEN
    DROP POLICY IF EXISTS "depot_stock_receipts_staff_select" ON public.depot_stock_receipts;
    CREATE POLICY "depot_stock_receipts_staff_select"
      ON public.depot_stock_receipts FOR SELECT TO authenticated
      USING (public.is_staff());

    DROP POLICY IF EXISTS "depot_stock_receipts_staff_insert" ON public.depot_stock_receipts;
    CREATE POLICY "depot_stock_receipts_staff_insert"
      ON public.depot_stock_receipts FOR INSERT TO authenticated
      WITH CHECK (public.is_staff());

    DROP POLICY IF EXISTS "depot_stock_receipts_staff_update" ON public.depot_stock_receipts;
    CREATE POLICY "depot_stock_receipts_staff_update"
      ON public.depot_stock_receipts FOR UPDATE TO authenticated
      USING (public.is_staff()) WITH CHECK (public.is_staff());

    DROP POLICY IF EXISTS "depot_stock_receipts_admin_delete" ON public.depot_stock_receipts;
    CREATE POLICY "depot_stock_receipts_admin_delete"
      ON public.depot_stock_receipts FOR DELETE TO authenticated
      USING (public.is_admin());
  END IF;

  IF to_regclass('public.depot_expenses') IS NOT NULL THEN
    DROP POLICY IF EXISTS "depot_expenses_staff_select" ON public.depot_expenses;
    CREATE POLICY "depot_expenses_staff_select"
      ON public.depot_expenses FOR SELECT TO authenticated
      USING (public.is_staff());

    DROP POLICY IF EXISTS "depot_expenses_staff_insert" ON public.depot_expenses;
    CREATE POLICY "depot_expenses_staff_insert"
      ON public.depot_expenses FOR INSERT TO authenticated
      WITH CHECK (public.is_staff());

    DROP POLICY IF EXISTS "depot_expenses_staff_update" ON public.depot_expenses;
    CREATE POLICY "depot_expenses_staff_update"
      ON public.depot_expenses FOR UPDATE TO authenticated
      USING (public.is_staff()) WITH CHECK (public.is_staff());

    DROP POLICY IF EXISTS "depot_expenses_admin_delete" ON public.depot_expenses;
    CREATE POLICY "depot_expenses_admin_delete"
      ON public.depot_expenses FOR DELETE TO authenticated
      USING (public.is_admin());
  END IF;
END;
$$;

-- 5. Lock down Storage Buckets against anonymous uploads / overwrites / deletions
--    (Public image URLs stay viewable inside receipts & cards; ONLY staff can upload; ONLY admin can delete)
DO $$
BEGIN
  DROP POLICY IF EXISTS "Public Upload" ON storage.objects;
  DROP POLICY IF EXISTS "Anyone can upload" ON storage.objects;
  DROP POLICY IF EXISTS "anon_upload_product_images" ON storage.objects;
  DROP POLICY IF EXISTS "staff_upload_store_buckets" ON storage.objects;
  DROP POLICY IF EXISTS "staff_update_store_buckets" ON storage.objects;
  DROP POLICY IF EXISTS "admin_delete_store_buckets" ON storage.objects;

  CREATE POLICY "staff_upload_store_buckets"
    ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (
      bucket_id IN ('product-images', 'credit_images', 'gifts')
      AND public.is_staff()
    );

  CREATE POLICY "staff_update_store_buckets"
    ON storage.objects FOR UPDATE TO authenticated
    USING (
      bucket_id IN ('product-images', 'credit_images', 'gifts')
      AND public.is_staff()
    )
    WITH CHECK (
      bucket_id IN ('product-images', 'credit_images', 'gifts')
      AND public.is_staff()
    );

  CREATE POLICY "admin_delete_store_buckets"
    ON storage.objects FOR DELETE TO authenticated
    USING (
      bucket_id IN ('product-images', 'credit_images', 'gifts')
      AND public.is_admin()
    );
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipped storage.objects policy change (insufficient privilege — configure in Storage > Policies UI).';
END;
$$;

-- 6. Re-grant authenticated execution on installed RPCs (keeps anon strictly blocked)
DO $$
DECLARE
  v_sig text;
  v_rpcs text[] := ARRAY[
    'public.complete_pos_sale(text, text, numeric, integer, jsonb, numeric, text)',
    'public.get_products_delta(timestamptz)',
    'public.get_dashboard_summary()',
    'public.get_daily_closing_report(date)',
    'public.admin_delete_orders(text[], boolean, integer)',
    'public.admin_void_order(text, boolean)',
    'public.get_financial_report(date, date)',
    'public.record_stocktake_batch(jsonb, boolean)',
    'public.get_storage_health()',
    'public.admin_prune_old_logs(integer)',
    'public.depot_adjust_material_stock(bigint, numeric)'
  ];
BEGIN
  FOREACH v_sig IN ARRAY v_rpcs
  LOOP
    IF to_regprocedure(v_sig) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', v_sig);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', v_sig);
    END IF;
  END LOOP;
END;
$$;

-- 7. Protect profiles from self-promotion even if an authenticated user tries to hijack role
CREATE OR REPLACE FUNCTION public.protect_profile_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    IF NEW.role IS DISTINCT FROM OLD.role OR NEW.points IS DISTINCT FROM OLD.points THEN
      RAISE EXCEPTION 'Forbidden: only admins may modify role or points';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_protect_profile_privileged ON public.profiles;
    CREATE TRIGGER trg_protect_profile_privileged
      BEFORE UPDATE ON public.profiles
      FOR EACH ROW
      EXECUTE FUNCTION public.protect_profile_privileged_columns();
  END IF;
END;
$$;

-- 8. Free-Tier Composite Performance Indexes (instant lookups across 1-5yr debts, orders & credits; ZERO new tables)
DO $$
BEGIN
  IF to_regclass('public.depot_orders') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_depot_orders_status_created
      ON public.depot_orders (status, created_at DESC);
  END IF;
  IF to_regclass('public.depot_payments') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_depot_payments_created
      ON public.depot_payments (created_at DESC);
  END IF;
  IF to_regclass('public.depot_deliveries') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_depot_deliveries_created
      ON public.depot_deliveries (created_at DESC);
  END IF;
  IF to_regclass('public.customer_credits') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_customer_credits_status_created
      ON public.customer_credits (status, created_at DESC);
  END IF;
  IF to_regclass('public."Orders"') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_orders_status_created
      ON public."Orders" (status, created_at DESC);
  END IF;
END;
$$;

-- 9. Default future tables/functions in public to zero anon access too
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon;

NOTIFY pgrst, 'reload schema';
