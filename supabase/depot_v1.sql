-- ============================================================================
-- SOKLEANG CONSTRUCTION MATERIALS DEPOT (ដេប៉ូលក់គ្រឿងសំណង់ សុខលាង) — V1.1 SCHEMA
-- Designed for Supabase Free Tier (compact tables, indexed, strict RLS)
-- Zero changes to existing Sophea Mart tables.
-- Run once in Supabase Dashboard -> SQL Editor (safe to re-run anytime).
-- ============================================================================

-- 0. Ensure helper functions exist (compatible with security_v2.sql)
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

-- 1. Construction Materials Catalog (Multi-Unit & 3-Tier Cambodian Pricing)
CREATE TABLE IF NOT EXISTS public.depot_materials (
  id bigserial PRIMARY KEY,
  name text NOT NULL,
  sku text,
  category text NOT NULL DEFAULT 'ឧបករណ៍ជាង & ទូទៅ',
  spec text,
  brand text,
  supplier text,
  image text,
  base_unit text NOT NULL DEFAULT 'បាវ',
  bulk_unit text,
  units_per_bulk numeric(12, 4) NOT NULL DEFAULT 1 CHECK (units_per_bulk > 0),
  stock_qty numeric(12, 2) NOT NULL DEFAULT 0,
  low_stock_threshold numeric(12, 2) NOT NULL DEFAULT 10,
  cost_usd numeric(12, 4) NOT NULL DEFAULT 0 CHECK (cost_usd >= 0),
  retail_price_usd numeric(12, 4) NOT NULL DEFAULT 0 CHECK (retail_price_usd >= 0),
  contractor_price_usd numeric(12, 4) NOT NULL DEFAULT 0 CHECK (contractor_price_usd >= 0),
  wholesale_price_usd numeric(12, 4) NOT NULL DEFAULT 0 CHECK (wholesale_price_usd >= 0),
  bulk_price_usd numeric(12, 4) CHECK (bulk_price_usd IS NULL OR bulk_price_usd >= 0),
  price_sections jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Safe idempotent upgrade if depot_materials already exists from V1.0.0
ALTER TABLE public.depot_materials
  ADD COLUMN IF NOT EXISTS price_sections jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 2. Contractors, Homeowners & Construction Sites
CREATE TABLE IF NOT EXISTS public.depot_customers (
  id bigserial PRIMARY KEY,
  name text NOT NULL,
  phone text,
  customer_type text NOT NULL DEFAULT 'contractor' CHECK (customer_type IN ('retail', 'contractor', 'wholesale')),
  site_location text,
  credit_limit_usd numeric(12, 2) NOT NULL DEFAULT 0 CHECK (credit_limit_usd >= 0),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Depot Quotations & Sales Orders (JSONB items keeps Free-Tier row count tiny)
CREATE TABLE IF NOT EXISTS public.depot_orders (
  id text PRIMARY KEY,
  doc_type text NOT NULL DEFAULT 'invoice' CHECK (doc_type IN ('quotation', 'invoice')),
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('draft', 'quoted', 'confirmed', 'completed', 'voided')),
  customer_id bigint REFERENCES public.depot_customers(id) ON DELETE SET NULL,
  customer_name text NOT NULL DEFAULT 'អតិថិជនទូទៅ',
  customer_phone text,
  site_location text,
  price_tier text NOT NULL DEFAULT 'retail' CHECK (price_tier IN ('retail', 'contractor', 'wholesale')),
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  subtotal_usd numeric(12, 2) NOT NULL DEFAULT 0,
  discount_usd numeric(12, 2) NOT NULL DEFAULT 0,
  delivery_fee_usd numeric(12, 2) NOT NULL DEFAULT 0,
  total_usd numeric(12, 2) NOT NULL DEFAULT 0,
  paid_usd numeric(12, 2) NOT NULL DEFAULT 0,
  payment_method text NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'bank', 'credit')),
  delivery_status text NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pickup', 'pending', 'partial', 'delivered')),
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Multi-Trip Delivery Notes (ប័ណ្ណដឹកជញ្ជូន ជើងទី ១, ២, ៣)
CREATE TABLE IF NOT EXISTS public.depot_deliveries (
  id bigserial PRIMARY KEY,
  delivery_code text NOT NULL,
  order_id text NOT NULL REFERENCES public.depot_orders(id) ON DELETE CASCADE,
  trip_number integer NOT NULL DEFAULT 1,
  driver_name text,
  vehicle_info text,
  site_location text,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  delivery_fee_usd numeric(12, 2) NOT NULL DEFAULT 0,
  cod_amount_usd numeric(12, 2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'dispatched' CHECK (status IN ('dispatched', 'delivered', 'cancelled')),
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Deposits & Installment Payments Ledger
CREATE TABLE IF NOT EXISTS public.depot_payments (
  id bigserial PRIMARY KEY,
  order_id text REFERENCES public.depot_orders(id) ON DELETE CASCADE,
  customer_id bigint REFERENCES public.depot_customers(id) ON DELETE SET NULL,
  customer_name text,
  amount_usd numeric(12, 2) NOT NULL CHECK (amount_usd > 0),
  payment_method text NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'bank')),
  reference_note text,
  recorded_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 5b. Wholesale Truckload Stock-In & Supplier Payables (ទទួលស្តុកចូលដេប៉ូ & បំណុលអ្នកផ្គត់ផ្គង់)
CREATE TABLE IF NOT EXISTS public.depot_stock_receipts (
  id bigserial PRIMARY KEY,
  receipt_code text NOT NULL,
  material_id bigint REFERENCES public.depot_materials(id) ON DELETE SET NULL,
  material_name text NOT NULL,
  supplier_name text,
  unit_label text NOT NULL,
  qty_received numeric(12, 2) NOT NULL CHECK (qty_received > 0),
  base_qty_added numeric(12, 2) NOT NULL CHECK (base_qty_added > 0),
  unit_cost_usd numeric(12, 4) NOT NULL DEFAULT 0,
  total_cost_usd numeric(12, 2) NOT NULL DEFAULT 0,
  paid_usd numeric(12, 2) NOT NULL DEFAULT 0,
  payment_status text NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'partial', 'unpaid')),
  due_date date,
  notes text,
  recorded_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_depot_stock_receipts_created ON public.depot_stock_receipts (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_depot_stock_receipts_status ON public.depot_stock_receipts (payment_status);

ALTER TABLE public.depot_stock_receipts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "depot_stock_receipts_staff_select" ON public.depot_stock_receipts;
CREATE POLICY "depot_stock_receipts_staff_select"
  ON public.depot_stock_receipts FOR SELECT USING (public.is_staff());

DROP POLICY IF EXISTS "depot_stock_receipts_staff_insert" ON public.depot_stock_receipts;
CREATE POLICY "depot_stock_receipts_staff_insert"
  ON public.depot_stock_receipts FOR INSERT WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS "depot_stock_receipts_staff_update" ON public.depot_stock_receipts;
CREATE POLICY "depot_stock_receipts_staff_update"
  ON public.depot_stock_receipts FOR UPDATE
  USING (public.is_staff()) WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS "depot_stock_receipts_admin_delete" ON public.depot_stock_receipts;
CREATE POLICY "depot_stock_receipts_admin_delete"
  ON public.depot_stock_receipts FOR DELETE USING (public.is_admin());

-- 5c. Depot Daily Operating Expenses (សាំងឡាន កម្មករលើកដាក់ ជួសជុលឡាន)
CREATE TABLE IF NOT EXISTS public.depot_expenses (
  id bigserial PRIMARY KEY,
  category text NOT NULL DEFAULT 'សាំងឡាន / ប្រេងម៉ាស៊ូត',
  amount_usd numeric(12, 2) NOT NULL CHECK (amount_usd > 0),
  description text,
  expense_date date NOT NULL DEFAULT CURRENT_DATE,
  recorded_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_depot_expenses_created ON public.depot_expenses (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_depot_expenses_date ON public.depot_expenses (expense_date DESC);

ALTER TABLE public.depot_expenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "depot_expenses_staff_select" ON public.depot_expenses;
CREATE POLICY "depot_expenses_staff_select"
  ON public.depot_expenses FOR SELECT USING (public.is_staff());

DROP POLICY IF EXISTS "depot_expenses_staff_insert" ON public.depot_expenses;
CREATE POLICY "depot_expenses_staff_insert"
  ON public.depot_expenses FOR INSERT WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS "depot_expenses_staff_update" ON public.depot_expenses;
CREATE POLICY "depot_expenses_staff_update"
  ON public.depot_expenses FOR UPDATE
  USING (public.is_staff()) WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS "depot_expenses_admin_delete" ON public.depot_expenses;
CREATE POLICY "depot_expenses_admin_delete"
  ON public.depot_expenses FOR DELETE USING (public.is_admin());

-- 6. Fast Indexes (Free-Tier Performance)
CREATE INDEX IF NOT EXISTS idx_depot_materials_category ON public.depot_materials (category);
CREATE INDEX IF NOT EXISTS idx_depot_materials_sku ON public.depot_materials (sku);
CREATE INDEX IF NOT EXISTS idx_depot_materials_stock ON public.depot_materials (stock_qty);
CREATE INDEX IF NOT EXISTS idx_depot_customers_name ON public.depot_customers (name);
CREATE INDEX IF NOT EXISTS idx_depot_orders_created ON public.depot_orders (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_depot_orders_status_created ON public.depot_orders (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_depot_orders_customer ON public.depot_orders (customer_id);
CREATE INDEX IF NOT EXISTS idx_depot_orders_delivery_status ON public.depot_orders (delivery_status);
CREATE INDEX IF NOT EXISTS idx_depot_deliveries_order ON public.depot_deliveries (order_id, trip_number);
CREATE INDEX IF NOT EXISTS idx_depot_deliveries_created ON public.depot_deliveries (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_depot_payments_order ON public.depot_payments (order_id);
CREATE INDEX IF NOT EXISTS idx_depot_payments_customer ON public.depot_payments (customer_id);
CREATE INDEX IF NOT EXISTS idx_depot_payments_created ON public.depot_payments (created_at DESC);

-- 7. Automatic updated_at trigger
CREATE OR REPLACE FUNCTION public.depot_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_depot_materials_updated ON public.depot_materials;
CREATE TRIGGER trg_depot_materials_updated
  BEFORE UPDATE ON public.depot_materials
  FOR EACH ROW EXECUTE FUNCTION public.depot_set_updated_at();

DROP TRIGGER IF EXISTS trg_depot_customers_updated ON public.depot_customers;
CREATE TRIGGER trg_depot_customers_updated
  BEFORE UPDATE ON public.depot_customers
  FOR EACH ROW EXECUTE FUNCTION public.depot_set_updated_at();

DROP TRIGGER IF EXISTS trg_depot_orders_updated ON public.depot_orders;
CREATE TRIGGER trg_depot_orders_updated
  BEFORE UPDATE ON public.depot_orders
  FOR EACH ROW EXECUTE FUNCTION public.depot_set_updated_at();

-- 8. Atomic Stock Delta RPC (prevents race conditions across devices)
CREATE OR REPLACE FUNCTION public.depot_adjust_material_stock(
  p_material_id bigint,
  p_delta numeric
)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_next numeric;
BEGIN
  IF NOT public.is_staff() THEN
    RAISE EXCEPTION 'Unauthorized: staff role required';
  END IF;

  UPDATE public.depot_materials
  SET stock_qty = GREATEST(0, ROUND((COALESCE(stock_qty, 0) + COALESCE(p_delta, 0))::numeric, 2)),
      updated_at = now()
  WHERE id = p_material_id
  RETURNING stock_qty INTO v_next;

  RETURN v_next;
END;
$$;

GRANT EXECUTE ON FUNCTION public.depot_adjust_material_stock(bigint, numeric) TO authenticated;

-- 9. Strict Row-Level Security (Staff R/W, Admin-Only DELETE)
ALTER TABLE public.depot_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.depot_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.depot_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.depot_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.depot_payments ENABLE ROW LEVEL SECURITY;

-- depot_materials policies
DROP POLICY IF EXISTS "depot_materials_staff_select" ON public.depot_materials;
CREATE POLICY "depot_materials_staff_select"
  ON public.depot_materials FOR SELECT USING (public.is_staff());

DROP POLICY IF EXISTS "depot_materials_admin_insert" ON public.depot_materials;
CREATE POLICY "depot_materials_admin_insert"
  ON public.depot_materials FOR INSERT WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "depot_materials_staff_update" ON public.depot_materials;
CREATE POLICY "depot_materials_staff_update"
  ON public.depot_materials FOR UPDATE
  USING (public.is_staff()) WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS "depot_materials_admin_delete" ON public.depot_materials;
CREATE POLICY "depot_materials_admin_delete"
  ON public.depot_materials FOR DELETE USING (public.is_admin());

-- depot_customers policies
DROP POLICY IF EXISTS "depot_customers_staff_select" ON public.depot_customers;
CREATE POLICY "depot_customers_staff_select"
  ON public.depot_customers FOR SELECT USING (public.is_staff());

DROP POLICY IF EXISTS "depot_customers_staff_insert" ON public.depot_customers;
CREATE POLICY "depot_customers_staff_insert"
  ON public.depot_customers FOR INSERT WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS "depot_customers_staff_update" ON public.depot_customers;
CREATE POLICY "depot_customers_staff_update"
  ON public.depot_customers FOR UPDATE
  USING (public.is_staff()) WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS "depot_customers_admin_delete" ON public.depot_customers;
CREATE POLICY "depot_customers_admin_delete"
  ON public.depot_customers FOR DELETE USING (public.is_admin());

-- depot_orders policies
DROP POLICY IF EXISTS "depot_orders_staff_select" ON public.depot_orders;
CREATE POLICY "depot_orders_staff_select"
  ON public.depot_orders FOR SELECT USING (public.is_staff());

DROP POLICY IF EXISTS "depot_orders_staff_insert" ON public.depot_orders;
CREATE POLICY "depot_orders_staff_insert"
  ON public.depot_orders FOR INSERT WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS "depot_orders_staff_update" ON public.depot_orders;
CREATE POLICY "depot_orders_staff_update"
  ON public.depot_orders FOR UPDATE
  USING (public.is_staff()) WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS "depot_orders_admin_delete" ON public.depot_orders;
CREATE POLICY "depot_orders_admin_delete"
  ON public.depot_orders FOR DELETE USING (public.is_admin());

-- depot_deliveries policies
DROP POLICY IF EXISTS "depot_deliveries_staff_select" ON public.depot_deliveries;
CREATE POLICY "depot_deliveries_staff_select"
  ON public.depot_deliveries FOR SELECT USING (public.is_staff());

DROP POLICY IF EXISTS "depot_deliveries_staff_insert" ON public.depot_deliveries;
CREATE POLICY "depot_deliveries_staff_insert"
  ON public.depot_deliveries FOR INSERT WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS "depot_deliveries_staff_update" ON public.depot_deliveries;
CREATE POLICY "depot_deliveries_staff_update"
  ON public.depot_deliveries FOR UPDATE
  USING (public.is_staff()) WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS "depot_deliveries_admin_delete" ON public.depot_deliveries;
CREATE POLICY "depot_deliveries_admin_delete"
  ON public.depot_deliveries FOR DELETE USING (public.is_admin());

-- depot_payments policies
DROP POLICY IF EXISTS "depot_payments_staff_select" ON public.depot_payments;
CREATE POLICY "depot_payments_staff_select"
  ON public.depot_payments FOR SELECT USING (public.is_staff());

DROP POLICY IF EXISTS "depot_payments_staff_insert" ON public.depot_payments;
CREATE POLICY "depot_payments_staff_insert"
  ON public.depot_payments FOR INSERT WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS "depot_payments_admin_delete" ON public.depot_payments;
CREATE POLICY "depot_payments_admin_delete"
  ON public.depot_payments FOR DELETE USING (public.is_admin());

NOTIFY pgrst, 'reload schema';
