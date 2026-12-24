# Sophea Mart & Sokleang Depot — Dual-System POS & Inventory PWA (`V1.0.0`)

A fast, mobile-first bilingual (**Khmer / English**) Progressive Web App running two independent Cambodian retail workspaces on a single Supabase Free-Tier + Vercel deployment:

1. **Sophea Mart** (`SOPHEA MART` • `+855 61 470 636`) — Retail grocery POS, barcode scanning, Bluetooth thermal receipts, expiry clearance, financial P&L, and customer credits.
2. **Sokleang Depot** (`ដេប៉ូលក់គ្រឿងសំណង់ សុខលាង` • `012 239 140`, Prey Veng) — Construction materials multi-unit POS (`១ខាំ / 0.5kg / 1kg`, `0.5m–20m`, `m³`, `Ton`), contractor pricing & rate memory, multi-year Credit & Debt Book, driver pick-lists & COD reconciliation, supplier payables, and pure-Khmer A4/A5/PNG invoices.

---

## Project Architecture

```text
mart-web/
├── api/                         # Vercel Serverless Functions (CommonJS, JWT-verified)
│   ├── daily-report.js          # Scheduled & manual dual-store Khmer Telegram closing brief
│   ├── khqr-status.js           # Bakong Open API dynamic KHQR verification
│   └── send-telegram.js         # Hardened server-side Telegram Bot relay
├── public/                      # Static PWA assets, light/dark icons, Cambodia 25-province gazetteer
│   ├── data/kh-geo/             # Official Khmer Province / District / Commune / Village JSON
│   ├── icons/                   # Adaptive light & dark PWA icons (192/512/apple-touch)
│   ├── manifest.json            # Light PWA manifest
│   ├── manifest-dark.json       # Dark PWA manifest
│   └── sw.js                    # Lightweight offline service worker
├── supabase/                    # Idempotent PostgreSQL schemas & RLS security scripts
│   ├── security_v2.sql          # Mart RLS, staff roles, audit log, shifts & RPCs
│   └── depot_v1.sql             # Standalone Sokleang Depot tables, RLS & atomic stock RPC
├── scripts/
│   └── lint.mjs                 # Zero-dependency architecture, import & security linter (`npm run lint`)
├── tests/
│   └── core.test.mjs            # Native Node.js unit & architecture test suite (`npm test`)
└── src/
    ├── main.jsx                 # App entry & Service Worker registration
    ├── App.jsx                  # Router, ErrorBoundary, Auth/MFA & password-recovery guard
    ├── i18n.js                  # Bilingual i18next setup (EN / KM)
    ├── style.css                # Tailwind v4, iOS anti-zoom & isolated print rules
    ├── package.json             # `{ "type": "module" }` for native Node ESM tests
    ├── locales/                 # `en.json` & `km.json` (key-parity verified by tests)
    ├── pages/                   # Top-level views: `AdminLogin`, `AdminDashboard`, `ResetPassword`
    ├── shared/                  # Shared Core used by BOTH Sophea Mart & Sokleang Depot
    │   ├── components/
    │   │   ├── auth/            # `ForgotPasswordModal`, `MfaChallengeScreen`
    │   │   ├── layout/          # `AdminLayout` (workspace switcher, sidebar, mobile bottom nav)
    │   │   ├── scanner/         # `BarcodeScanner` (lazy-loaded html5-qrcode)
    │   │   ├── system/          # `OwnerCombinedDashboardModal`, `SystemMaintenanceModal`, MFA, Staff, Audit, Storage
    │   │   └── ui/              # `BrandLogo`, `Button`, `Modal`, `ConfirmModal`, `Toast`, `ErrorBoundary`
    │   ├── context/             # `AuthContext`, `StoreContext`, `ThemeContext`
    │   ├── hooks/               # `useAuth`, `useStore`, `useTheme`
    │   ├── lib/                 # `indexedDb.js` (offline delta-sync catalog cache)
    │   ├── services/            # `supabase.js`, `telegram.js`
    │   └── utils/               # `currency`, `khqr`, `thermalPrinter`, `security`, `storePrefs`, `backupPrefs`, `storageAudit`, `lazyWithRetry`
    └── features/
        ├── mart/                # System 1 — Sophea Mart (Retail & POS)
        │   ├── MartWorkspace.jsx
        │   ├── tabs/            # Overview, Products, POS Cashier, Orders, Reports, Credits, Settings
        │   ├── modals/          # Product form/inspector, Order details, Labels, Daily closing, Shift, Receive, Stocktake, Expiry
        │   ├── services/        # `adminApi`, `analyticsApi`, `syncEngine`
        │   ├── data/            # `categories.js` (31 bilingual retail categories)
        │   └── utils/           # `product.js`
        └── depot/               # System 2 — Sokleang Depot (Construction Materials)
            ├── DepotWorkspace.jsx
            ├── tabs/            # Materials, POS, Sales & Quotes, Credit Book, Contractors, Reports, Settings
            ├── modals/          # Material form/inspector, Quick Photo, Starter Catalog, Stock-In, Stocktake, Bulk Price, Labels, Price List, Bundles, Write-Off, Return, KHQR, Zones, Driver Pick-List, COD, Monthly Pack, Shift Drawer, Command Palette
            ├── components/      # `CambodiaLocationPicker`, `DepotAnalyticsChart`, `DepotDeliveryZonesEditor`, `DepotSupplierPayablesSection`
            ├── services/        # `depotApi.js`
            ├── data/            # `depotCategories.js`, `depotStarterCatalog.js` (84 items)
            └── utils/           # `depot.js`, `depotSettings.js`, `depotPrinter.js` -> `printer/{common,posReceipts,invoices,creditBook,reportsAndCatalog}.js`
```

### Path Aliases (`jsconfig.json` & `vite.config.js`)
- `@/*` → `src/*`
- `@shared/*` → `src/shared/*`
- `@mart/*` → `src/features/mart/*`
- `@depot/*` → `src/features/depot/*`

---

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Configure local environment (see .env.example)
cp .env.example .env

# 3. Run local development server (use VITE_HTTPS=1 for mobile camera/Bluetooth testing)
npm run dev

# 4. Run static linter & full automated test suite
npm run lint
npm test

# 5. Build production bundle
npm run build
```

---

## Supabase & Vercel Setup

1. **Database**: Run `supabase/security_v2.sql` and `supabase/depot_v1.sql` once in your Supabase SQL Editor.
2. **Environment Variables on Vercel**:
   - Browser (`VITE_*`): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (never put secrets in `VITE_*`).
   - Server-only: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `CRON_SECRET`, and optional `BAKONG_API_TOKEN`.
