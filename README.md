# Sophea Mart & Sokleang Depot — Dual-System POS & Inventory PWA (`V1.0.0`)

A fast, mobile-first bilingual (**Khmer / English**) Progressive Web App running two independent Cambodian retail workspaces on a single **Supabase Free-Tier + Vercel** deployment:

1. **Sophea Mart** (`SOPHEA MART` • `+855 61 470 636`) — Retail grocery POS, barcode scanning, Bluetooth thermal receipts, expiry clearance badges, executive financial P&L, and customer credits with KHQR PNG receipts.
2. **Sokleang Depot** (`ដេប៉ូលក់គ្រឿងសំណង់ សុខលាង` • `012 239 140`, Prey Veng) — Construction & agricultural depot POS (`១ខាំ / 0.5kg / 1kg`, `0.5m–20m`, `m³`, `Ton`), 112-item starter catalog, Phone Booking workflow, unified customer history & saved directory, 1-tap reorder & personal delivery fee memory, real dual-currency ABA KHQR, 2-document Cambodian thumbprint Debt Agreement & Settlement certificates (with adjustable `S / M / L / XL` print font size), driver pick-lists & COD reconciliation, and supplier payables.

---

## Project Architecture

```text
mart-web/
├── api/                         # Vercel Serverless Functions (CommonJS, JWT & origin verified)
│   ├── _security.js             # Shared JWT staff verification, origin allowlist, rate-limiter & headers
│   ├── daily-report.js          # Scheduled & manual dual-store Khmer Telegram closing digest
│   ├── khqr-status.js           # Bakong Open API dynamic KHQR payment verification
│   └── send-telegram.js         # Hardened server-side Telegram Bot relay
├── public/                      # Static PWA assets, light/dark icons & Cambodia 25-province gazetteer
│   ├── data/kh-geo/             # Official Khmer Province / District / Commune / Village JSON
│   ├── icons/                   # Adaptive light & dark PWA icons (192 / 512 / apple-touch)
│   ├── manifest.json            # Light PWA manifest
│   ├── manifest-dark.json       # Dark PWA manifest
│   └── sw.js                    # Offline shell & geo-data Service Worker (`v10`)
├── supabase/                    # Idempotent PostgreSQL schemas, RLS & Free-Tier indexes
│   ├── security_v2.sql          # Mart RLS, staff roles, audit log, shifts & RPCs
│   ├── depot_v1.sql             # Standalone Sokleang Depot tables, RLS, indexes & atomic stock RPC
│   └── security_hardening_v2.sql# 18-table zero-anon RLS lockdown, Storage policies & composite indexes
├── scripts/
│   └── lint.mjs                 # Zero-dependency architecture, import & security linter (`npm run lint`)
├── tests/
│   └── core.test.mjs            # Native Node.js unit, workflow & security test suite (`npm test`)
└── src/
    ├── main.jsx                 # App entry & Service Worker registration
    ├── App.jsx                  # Router, ErrorBoundary, Auth/MFA & password-recovery guard
    ├── i18n.js                  # Bilingual i18next setup (EN / KM)
    ├── style.css                # Tailwind v4, iOS anti-zoom & isolated print rules
    ├── package.json             # `{ "type": "module" }` enabling native Node ESM tests alongside CJS `api/`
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
        │   ├── modals/          # Product form/inspector, Quick Photo, Bulk Price, Order details, Labels, Daily closing, Shift, Receive, Stocktake, Expiry
        │   ├── services/        # `adminApi`, `analyticsApi`, `syncEngine`
        │   ├── data/            # `categories.js` (31 bilingual retail categories)
        │   └── utils/           # `product.js`, `martCreditPrinter.js`
        └── depot/               # System 2 — Sokleang Depot (Construction & Agri Materials)
            ├── DepotWorkspace.jsx
            ├── tabs/            # Materials, POS, Phone Bookings, Sales & Quotes, Credit Book, Customers & Contractors, Reports, Settings
            ├── modals/          # Material form/inspector, Quick Photo, Starter Catalog, Debt Agreement & Settlement, Promote Custom Item, Stock-In, Stocktake, Bulk Price, Labels, Price List, Bundles, Write-Off, Return, KHQR, Driver Pick-List, COD, Monthly Pack, Shift Drawer, Command Palette
            ├── components/      # `CambodiaLocationPicker`, `DepotCustomerPicker`, `DepotFontSizePicker`, `DepotAnalyticsChart`, `DepotDeliveryZonesEditor`, `DepotSupplierPayablesSection`
            ├── services/        # `depotApi.js`
            ├── data/            # `depotCategories.js`, `depotStarterCatalog.js` (112 items)
            └── utils/           # `depot.js`, `depotSettings.js`, `depotPrinter.js` -> `printer/{common,posReceipts,invoices,bookings,creditBook,reportsAndCatalog}.js`
```

### Path Aliases (`jsconfig.json` & `vite.config.js`)
- `@/*` -> `src/*`
- `@shared/*` -> `src/shared/*`
- `@mart/*` -> `src/features/mart/*`
- `@depot/*` -> `src/features/depot/*`

---

## Supabase Free-Tier Storage & Performance Design

- **Adaptive WebP/JPEG Compression (`adminApi.compressImage`)**:
  - Catalog photos (Mart products & Depot materials): resized to `<= 560px`, target `<= 75 KB` (~`25–45 KB` typical -> **1,000 items = ~35 MB**, just 3.5% of the 1 GB Free Tier).
  - Credit proof documents (old paper book, ID cards, thumbprint papers): resized to `<= 920px`, target `<= 135 KB` for crisp Khmer handwriting.
  - Safari PNG fallback guard automatically re-encodes to compact JPEG if a browser cannot encode WebP.
- **Zero-Egress Caching**: Every uploaded image sets `cacheControl: "31536000"` (1-year browser/CDN cache), Mart uses IndexedDB delta sync, and Depot uses a 3-minute in-memory + `localStorage` snapshot cache.
- **Automatic Storage Cleanup**: Deleting or replacing photos on Mart products, Mart credits (shared-photo safe), Depot materials, Depot credit entries, and Depot static QR images automatically deletes unreferenced files from Supabase Storage.
- **Trash Cleaner & Archiver**: Built-in **System Maintenance** purges voided trash, archives settled orders >1 year, sweeps orphaned Storage images, and exports full 30-day JSON backups.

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

1. **Database**: Run `supabase/security_v2.sql`, `supabase/depot_v1.sql`, and `supabase/security_hardening_v2.sql` once in your Supabase SQL Editor (all idempotent & safe to re-run).
2. **Environment Variables on Vercel**:
   - Browser (`VITE_*`): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (never put secrets in `VITE_*`).
   - Server-only: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `CRON_SECRET`, and optional `BAKONG_API_TOKEN`.
