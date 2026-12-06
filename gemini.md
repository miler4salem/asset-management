# Roanoke GIS Asset Management Demo — Agent Context & Engineering Decisions

Full-stack, strictly **\$0/month** municipal GIS asset management web application built with **React + TypeScript + Vite + Tailwind CSS + MapLibre GL JS**, a **Python FastAPI** REST API on **Render**, and **PostgreSQL + PostGIS 3.6** on **Neon**.

- **Repository:** `https://github.com/miler4salem/asset-management`
- **Live Frontend (Firebase Hosting):** `https://asset-management-8de16.web.app` (alias: `https://asset-management-8de16.firebaseapp.com`)
- **Live FastAPI Service (Render):** `https://asset-management-api-u5ij.onrender.com`
  - Interactive Swagger Docs: Disabled publicly by default (`ENABLE_DOCS=false`); authenticated System Administrators (`ADMIN` role) launch Swagger UI directly from the Admin Console's **API Docs** button (`GET /api/admin/openapi.json`).
  - Service Health Check: `https://asset-management-api-u5ij.onrender.com/health`
  - Database & PostGIS Check: `https://asset-management-api-u5ij.onrender.com/health/db`

---

## Table of Contents

1. [Hard \$0 / Free-Tier Guardrails (No Credit Card)](#1-hard-0--free-tier-guardrails-no-credit-card)
2. [Authentication, RBAC & Public Demo Protection Stance](#2-authentication-rbac--public-demo-protection-stance)
3. [Live Environment Sync State](#3-live-environment-sync-state)
4. [Repository Structure & What Is Built](#4-repository-structure--what-is-built)
5. [Architectural Decisions & Things Explicitly Declined ("Said No To")](#5-architectural-decisions--things-explicitly-declined-said-no-to)
6. [Active Technical Constraints & Gotchas](#6-active-technical-constraints--gotchas)
7. [Database Schema & FastAPI Endpoints](#7-database-schema--fastapi-endpoints)
8. [Local Development & Verification Workflow](#8-local-development--verification-workflow)
9. [Remaining Roadmap](#9-remaining-roadmap)

---

## 1. Hard \$0 / Free-Tier Guardrails (No Credit Card)

Every hosting and mapping choice in this project must stay within **no-credit-card free tiers**. Do **not** introduce services, background jobs, or polling patterns that require paid plans or exhaust monthly free quotas:

* **Firebase (Spark Plan — No Card):**
  * *Allowed:* Static **Firebase Hosting** (`10 GB` storage, `360 MB/day` transfer) and optional basic **Firebase Auth** (Email/Password or Google, up to `50K` MAUs).
  * *Strictly Forbidden:* **Firebase App Hosting**, **Cloud Functions**, **Cloud Storage** (do not add photo/attachment uploads backed by Cloud Storage), and **Google Cloud Run**—all require upgrading to the pay-as-you-go Blaze plan.
* **Render (Free Web Service — No Card):**
  * *Limits:* `512 MB` RAM, ephemeral filesystem (never write persistent uploads or SQLite files to local disk), 15-minute idle spin-down (~30–50s cold start), and `750` free instance hours/month per workspace (hard-suspended if exhausted).
  * *Strictly Forbidden:* Render **Background Workers**, **Cron Jobs**, **Persistent Disks**, multi-worker Uvicorn (`--workers > 1` risks OOM on 512 MB), and **keep-alive pinging loops** (a 24/7 pinger burns ~744 hrs/month on one service). Only fire a single `GET /health` wake-up request on initial frontend mount or manual user retry.
* **Neon PostgreSQL (Free Plan — No Card):**
  * *Limits:* `100 CU-hours/month`, `1 GB` storage, and `5 GB` egress/month per project; compute auto-suspends after 5 minutes idle.
  * *Strictly Forbidden:* Frontend `setInterval` polling loops (e.g., repeatedly calling `/health/db`, `/api/metrics/summary`, or `/api/assets/geojson`), which prevent Neon from scaling to zero and burn CU-hours. Only fetch on mount, debounced map/filter interactions, and explicit user actions.
* **MapLibre GL JS Basemap, Fonts & Sprites (Zero API Keys) + Mapbox Geocoding (Address Autocomplete Only):**
  * Basemap vector tiles (`https://tiles.openstreetmap.us/vector/openmaptiles.json`) and font glyphs (`https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf`) remain **zero-API-key, free public endpoints** with linked attribution (`OpenStreetMap US · © OpenMapTiles · © OpenStreetMap contributors · OpenFreeMap` in [`basemapStyle.ts`](frontend/src/config/basemapStyle.ts)). Never bulk-prefetch tiles or swap the basemap to paid tile services.
  * **Address Geocoding Exception:** Permitting address autocomplete calls Mapbox's Geocoding REST API v6 directly from [`MapboxAddressGeocoder.tsx`](frontend/src/components/permitting/MapboxAddressGeocoder.tsx) using an optional URL-restricted `VITE_MAPBOX_ACCESS_TOKEN` (100k free temporary geocodes/month; manual X/Y entry remains available when unset).

---

## 2. Authentication, RBAC & Public Demo Protection Stance

* **v0 Stance — First-Party JWT Auth + Server-Side RBAC (Current):**
  * All `/api/*` endpoints (except `POST /api/auth/login`) require a signed **HS256 Bearer JWT** verified against `JWT_SECRET` and live `public.users` + `public.roles` permissions on every request.
  * Passwords are stored in `public.users.password_hash` as salted PBKDF2-HMAC-SHA256 (`pbkdf2_sha256$200000$<salt>$<dk>`) using Python stdlib (`hashlib.pbkdf2_hmac` + `hmac.compare_digest`), with zero external crypto dependencies.
  * The frontend stores the active Bearer JWT tab-scoped in `window.sessionStorage` (`roanoke_gis_auth_token_v1`) and clears it automatically on sign-out or HTTP `401`.
  * Interactive OpenAPI/Swagger (`/docs`, `/redoc`, `/openapi.json`) is **disabled by default** (`ENABLE_DOCS=false`) and only exposed publicly when `ENABLE_DOCS=true`. Authenticated **System Administrators** (`ADMIN` role, enforced by `require_admin_role` in [`backend/app/auth.py`](backend/app/auth.py)) can open Swagger UI directly from the Admin Console's **API Docs** button, which fetches `GET /api/admin/openapi.json` and pre-authorizes their active Bearer JWT.
  * Production Firebase Hosting builds enforce strict email/password sign-in (`VITE_ENABLE_DEMO_LOGIN=false` in both [`.github/workflows/deploy-frontend.yml`](.github/workflows/deploy-frontend.yml) and [`frontend/.env.example`](frontend/.env.example)). Optional quick-fill demo buttons in [`LoginScreen.tsx`](frontend/src/components/LoginScreen.tsx) (`Alex Morgan` Admin, `Jordan Lee` Supervisor, `Taylor Brooks` Inspector, `Casey Park` Viewer) only appear when `VITE_ENABLE_DEMO_LOGIN=true` is set explicitly in local development.
* **Optional v1 Path — External SSO / Firebase Auth (\$0 Spark Tier):**
  * If external SSO is added later, use **Firebase Auth** (Spark free tier) on the frontend and verify Firebase ID tokens in FastAPI, matching authenticated emails to `public.users.email`.
* **API Write Guardrails (Active):**
  * [`backend/app/schemas.py`](backend/app/schemas.py), [`backend/app/permitting_schemas.py`](backend/app/permitting_schemas.py), and [`backend/app/guardrails.py`](backend/app/guardrails.py) enforce string-length caps, serialized JSONB size limits (`8192` bytes for `field_schema` / `attributes`), and per-table row-count ceilings (`50` asset types/users/result codes/schedules/permit subtypes, `30` roles/permit types, `150` task templates/fee schedules, `300` people/licenses, `500` assets/person-licenses/permits, `1000` work orders, `2000` inspections/permit tasks/fees/payments) so Neon's `1 GB` storage cap cannot be exhausted.

---

## 3. Live Environment Sync State

Keep this checklist updated when running SQL in Neon or changing deployment variables so future sessions know what is live:

* **Neon SQL Scripts:**
  * `[x]` [`sql/01_schema.sql`](sql/01_schema.sql) — Executed on Neon (`extensions`, `gis`, and `public` schemas live; PostGIS `3.6` verified via `/health/db`).
  * `[x]` [`sql/02_triggers.sql`](sql/02_triggers.sql) — Executed on Neon (`updated_at` and condition-score sync triggers active).
  * `[x]` [`sql/03_seed.sql`](sql/03_seed.sql) — Executed on Neon (Roanoke asset types, 24 assets, 30 inspections, and 12 work orders seeded).
  * `[x]` [`sql/04_users_roles.sql`](sql/04_users_roles.sql) — Executed on Neon (`roles`, `users`, `user_roles`, and default RBAC records seeded).
  * `[x]` [`sql/05_auth.sql`](sql/05_auth.sql) — Executed on Neon (adds `public.users.password_hash`, seeds Viewer user `casey.park@roanoke-gis.demo`, and sets PBKDF2 hashes on the 4 demo accounts).
  * `[x]` [`sql/06_automation.sql`](sql/06_automation.sql) — Executed on Neon (creates `public.inspection_result_codes` and `public.maintenance_schedules`, extends `public.inspections` with `status`, `due_date`, `result_code_id`, `schedule_id`, and `triggered_by_inspection_id`, extends `public.work_orders` with `schedule_id`, updates `sync_asset_condition_score()` to use `'completed'` inspections only, and seeds 5 default result codes + 2 sample Roanoke schedules).
  * `[x]` [`sql/07_audit_layer.sql`](sql/07_audit_layer.sql) — Executed on Neon (creates `public.audit_log`, `public.log_table_changes()` trigger function, audit triggers on core GIS/operational tables, and 5 permitting/audit RBAC boolean columns on `public.roles`).
  * `[x]` [`sql/08_permitting_schema.sql`](sql/08_permitting_schema.sql) — Executed on Neon (creates `permitting` schema, lookup/workflow/fee tables, decoupled `people`/`licenses`/`person_licenses`, `permits` with optional `asset_id` and geocoded X/Y + `geom`, `permit_people`, `permit_tasks`, `permit_fees`, `permit_payments`, and `permitting.v_permit_balances` view).
  * `[x]` [`sql/09_permitting_triggers.sql`](sql/09_permitting_triggers.sql) — Executed on Neon (permit number & `x/y <-> geom` sync, submission workflow/fee auto-instantiation, task-to-permit rollup, license & fee issuance compliance gate, payment-to-fee reconciliation, and audit triggers across permitting tables).
  * `[x]` [`sql/10_permitting_seed.sql`](sql/10_permitting_seed.sql) — Executed on Neon (seeds sample Roanoke permit types, subtypes, task templates, fee schedules, parties/licenses, and 3 standalone geocoded permits).
  * `[x]` [`sql/11_domains_rls_and_operations.sql`](sql/11_domains_rls_and_operations.sql) — Executed on Neon as owner (creates `public.domains`, `public.user_domains`, `public.saved_searches`, `gis.asset_tag_seq`, `domain_id` across 14 domain-scoped tables, nullable `work_orders.asset_id` + location fields, `assigned_user_id` on work orders & inspections, `security_invoker = true` on `permitting.v_permit_balances`, self-pruning `public.audit_log` keeping newest 20,000 rows, `get_global_table_row_count(text)`, and `ENABLE` + `FORCE ROW LEVEL SECURITY` policies).
  * `[x]` [`sql/12_app_role_grants.sql`](sql/12_app_role_grants.sql) — Executed on Neon (creates non-owner `roanoke_app` `NOBYPASSRLS` role and grants runtime table/sequence/function privileges; `public.audit_log` is `SELECT`-only for `roanoke_app`).
  * `[x]` [`sql/13_rotate_app_role_password.sql`](sql/13_rotate_app_role_password.sql) — Executed on Neon (rotated `roanoke_app` password to a strong credential; placeholder kept in Git).
* **Render Environment Variables:**
  * `DATABASE_URL`: Configured (Neon pooled `-pooler` connection string connecting as `roanoke_app` with `sslmode=require`).
  * `JWT_SECRET`: Configured on Render.
  * `JWT_EXPIRE_MINUTES`: Optional (defaults to `480` minutes, clamped `5`–`10080`).
  * `ENABLE_DOCS`: Optional (defaults to `false`; Admin Console **API Docs** button works regardless via `GET /api/admin/openapi.json`).
  * `CORS_ORIGINS`: Configured on Render (`https://asset-management-8de16.web.app,https://asset-management-8de16.firebaseapp.com`); local Vite origins `http://localhost:5173` and `http://127.0.0.1:5173` are always included by [`backend/app/config.py`](backend/app/config.py).
* **Firebase Hosting (Spark) & GitHub Actions:**
  * Firebase Project ID: `asset-management-8de16` (`https://asset-management-8de16.web.app` / `https://asset-management-8de16.firebaseapp.com`).
  * [`firebase.json`](firebase.json) sets `public: "frontend/dist"`, `Cache-Control: public, max-age=31536000, immutable` on `/assets/**`, `no-cache` on `/index.html`, and an SPA fallback rewrite to `/index.html` to minimize Spark `360 MB/day` egress.
  * [`.github/workflows/deploy-frontend.yml`](.github/workflows/deploy-frontend.yml) builds `frontend/dist` with `VITE_ENABLE_DEMO_LOGIN=false` and deploys to the `live` channel on pushes to `main` using `secrets.FIREBASE_SERVICE_ACCOUNT_ASSET_MANAGEMENT_8DE16` (configured in GitHub Secrets).
* **Frontend Environment Files & Mapbox Token:**
  * `frontend/.env.local` exists locally (gitignored) with `VITE_API_BASE_URL=https://asset-management-api-u5ij.onrender.com` and `VITE_MAPBOX_ACCESS_TOKEN` (URL-restricted public token).
  * `VITE_MAPBOX_ACCESS_TOKEN` is configured in **GitHub Repository Settings → Secrets and variables → Actions → Variables** (URL-restricted to `https://asset-management-8de16.web.app/*`, `https://asset-management-8de16.firebaseapp.com/*`, `http://localhost:5173/*`, and `http://127.0.0.1:5173/*`); `VITE_API_BASE_URL` defaults to `https://asset-management-api-u5ij.onrender.com`.

---

## 4. Repository Structure & What Is Built

```text
asset-management/
├── .github/workflows/
│   └── deploy-frontend.yml          # GitHub Actions CI/CD deploying frontend/dist to Firebase
├── backend/
│   ├── requirements.txt             # FastAPI, Uvicorn, psycopg v3 + psycopg_pool, Pydantic v2
│   └── app/
│       ├── main.py                  # FastAPI entrypoint, pool lifespan, CORS, doc toggle, /api/admin/openapi.json, /health
│       ├── config.py                # DATABASE_URL, CORS_ORIGINS, JWT & ENABLE_DOCS config
│       ├── db.py                    # psycopg_pool (min_size=0, max_size=4, max_idle=45s) via Neon pooler
│       ├── auth.py                  # PBKDF2-SHA256 hashing, HS256 JWT, RBAC & X-Domain-Id RLS context
│       ├── guardrails.py            # JSONB byte caps & global table row-count ceilings under RLS
│       ├── schemas.py               # Core GIS, RBAC, Domain & automation Pydantic v2 models
│       ├── permitting_schemas.py    # Permitting, licensing & audit log Pydantic v2 models
│       ├── dashboard_schemas.py     # Saved searches & batch dashboard response models
│       ├── services/
│       │   └── saved_search_filters.py # Dynamic filter compiler for saved searches & list routes
│       └── routers/
│           ├── auth.py              # POST /api/auth/login & GET /api/auth/me
│           ├── domains.py           # GET /api/domains (user's accessible departments)
│           ├── saved_searches.py    # CRUD for shared/personal saved searches
│           ├── dashboard.py         # Batch GET /api/dashboard/operations & /api/dashboard/permits
│           ├── asset_types.py       # Full CRUD for Supervisor-defined asset types
│           ├── assets.py            # Spatial queries, /lookup, CSV/GeoJSON export & asset CRUD
│           ├── inspections.py       # Scheduled/completed inspections, PATCH, filters & auto follow-ups
│           ├── result_codes.py      # Full CRUD for inspection result codes & auto follow-up rules
│           ├── schedules.py         # Recurring asset-type schedules & /run-due / /{id}/run triggers
│           ├── work_orders.py       # Filterable work orders (nullable asset_id + location) & CRUD
│           ├── roles.py             # Full CRUD for flat permission roles (12 `can_*` flags)
│           ├── users.py             # Full CRUD for users, /lookup, role & domain assignments
│           ├── metrics.py           # KPI summary aggregations (GET)
│           ├── audit_logs.py        # GET /api/audit-logs (with current_domain_only option)
│           ├── permitting_config.py # Permit types, subtypes, workflow templates & fee schedules
│           ├── permitting_parties.py# Decoupled people, licenses & person_licenses endpoints
│           └── permits.py           # Permits CRUD, /geojson, parties, tasks, fees & payments
├── frontend/
│   ├── index.html                   # Pre-mount theme script (dark default) & root mount
│   ├── package.json                 # React 19, TypeScript, Vite 6, React Router, TanStack Query, Tailwind v4, MapLibre v6
│   ├── vite.config.ts               # Vite + Tailwind v4 plugin config
│   ├── .env.example                 # Template for VITE_API_BASE_URL, DEMO_LOGIN & MAPBOX_ACCESS_TOKEN
│   └── src/
│       ├── index.css                # 4-color design tokens, dark/light theme & unified UI primitives
│       ├── lib/queryClient.ts       # Shared TanStack QueryClient (zero polling / zero focus refetch)
│       ├── contexts/AuthDomainContext.tsx # Centralized auth session, theme, toasts & active X-Domain-Id state
│       ├── config/                  # Roanoke viewport, Mapbox token & Dark/Street/Light basemap styles
│       ├── types/                   # TypeScript interfaces for Auth, Admin, Dashboard, GIS & Permitting
│       ├── api/                     # Typed fetch wrapper, auth, admin, dashboard, GIS, permitting & Mapbox geocoder
│       ├── utils/
│       │   ├── format.ts            # Formatting helpers & borderless 4-color status badges
│       │   └── openApiDocs.ts       # Admin-only Swagger UI launcher pre-authorized with JWT
│       └── components/
│           ├── ApiHealthPill.tsx    # Minimal status-dot API wake/health indicator
│           ├── AppHeader.tsx        # SPA NavLinks (Map, Operations, Permits, Admin), Dept Switcher & Sign Out
│           ├── LoginScreen.tsx      # Email/password login, theme toggle & optional local demo fill
│           ├── ToastBanner.tsx      # Shared auto-dismissing success/error notification banner
│           ├── dashboard/           # Shared SavedSearchDashboard, FilterChipsBar & SaveSearchModal
│           ├── map/                 # MapView (Dark/Street/Light + temp permit layer), AssetDetailDrawer & AssetFormModal
│           ├── operations/          # OperationsDashboard, OperationsView & Assets/Inspections/WorkOrders panels
│           ├── permitting/          # PermitsDashboard, PermitsView, PermitFormModal, MapboxAddressGeocoder & PartiesLicensesPanel
│           └── admin/               # AssetTypesPanel, AutomationPanel, PermitConfigPanel, AuditLogPanel, UsersPanel & RolesPanel
├── sql/
│   ├── 01_schema.sql                # 3-schema PostGIS DDL (extensions, gis, public)
│   ├── 02_triggers.sql              # updated_at & inspection-to-asset condition sync triggers
│   ├── 03_seed.sql                  # Idempotent Roanoke, VA synthetic dataset
│   ├── 04_users_roles.sql           # Flat roles table, users, user_roles & RBAC seed
│   ├── 05_auth.sql                  # Adds password_hash & seeds Viewer + demo hashes
│   ├── 06_automation.sql            # Result codes, recurring schedules, scheduled inspections & trigger update
│   ├── 07_audit_layer.sql           # Shared public.audit_log, log_table_changes() & 5 permitting/audit RBAC flags
│   ├── 08_permitting_schema.sql     # Permitting schema tables, decoupled people/licenses & v_permit_balances view
│   ├── 09_permitting_triggers.sql   # Permit #/geom sync, workflow/fee instantiation, rollup, issuance gate & payments
│   ├── 10_permitting_seed.sql       # Idempotent Roanoke permit types, subtypes, parties, licenses & sample permits
│   ├── 11_domains_rls_and_operations.sql # Multi-department domains, FORCE RLS, saved_searches, nullable WO assets & log pruning
│   ├── 12_app_role_grants.sql       # Non-owner roanoke_app NOBYPASSRLS role & minimal runtime grants
│   └── 13_rotate_app_role_password.sql # SQL template for rotating the roanoke_app role password
├── .firebaserc                      # Default Firebase project (asset-management-8de16)
├── firebase.json                    # Firebase Hosting static config, caching headers & SPA rewrite
├── README.md                        # Concise public-facing repository overview
└── gemini.md                        # Agent context, guardrails & engineering log
```

### Summary of Completed Features
* **PostGIS Database & Multi-Department RLS:** 4-schema layout (`extensions`, `gis`, `public`, `permitting`), GIST/GIN/B-tree indexes, `gis.asset_tag_seq`, `trg_inspections_sync_condition` keeping `gis.assets.condition_score` synced strictly to the latest `completed` inspection, Roanoke GIS + permitting seed data, RBAC tables (`roles` with 12 `can_*` flags, `users`, `user_roles`, `password_hash`), automation schema (`06_automation.sql`), self-pruning `public.audit_log` (newest 20,000 rows) + `log_table_changes()`, full permitting schema/triggers (`08`–`09`), and department-scoped `ENABLE` + `FORCE ROW LEVEL SECURITY` across 14 domain tables enforced via non-owner `roanoke_app` (`NOBYPASSRLS`) and `WITH (security_invoker = true)` on `v_permit_balances`.
* **FastAPI REST API & Auth:** Deployed on Render (`uvicorn app.main:app --host 0.0.0.0 --port $PORT`, Root Directory `backend`, `v0.5.0`) using `psycopg_pool` (`min_size=0`, `max_idle=45s`), HS256 Bearer JWT auth (`POST /api/auth/login`, `GET /api/auth/me`), transaction-local `app.current_user_id` & `app.current_domain_id` (`X-Domain-Id`) binding, hardened server-side RBAC/DB error handling, `/docs` disabled by default (`ENABLE_DOCS`), Admin-only `GET /api/admin/openapi.json`, global write guardrails, spatial `bbox` GeoJSON, meter-radius `ST_DWithin` search, streaming CSV/GeoJSON export, batch Operations/Permits dashboards (`/api/dashboard/*`), saved searches (`/api/saved-searches`), lightweight `/lookup` endpoints, and full CRUD across all GIS, Operations, Permitting, User, Role, and Domain entities.
* **4-Color Dark-First UI, SPA Routing & Admin Console:** Default medium-dark gray theme (`#26292e` canvas, `#30343b` elevated surfaces, `#3b82f6` blue accent, `#f87171`/`#4ade80` status tones) with pre-mount anti-flash script, `localStorage` persistence, Sun/Moon Dark/Light toggle, `react-router-dom` SPA routes (`/map`, `/operations`, `/operations/list`, `/permits`, `/permits/list`, `/admin`), `@tanstack/react-query` zero-polling caching, header Department Switcher (`X-Domain-Id`), and RBAC-gated Admin Console (Asset Types, Automation, Permitting Config, Audit Log with department toggle, Users with department assignment, Roles with 12 permission checkboxes, and Admin-only Swagger **API Docs** launcher).
* **Operations Workspace & Saved-Search Dashboard (`React.lazy`):** Configurable `/operations` saved-search card dashboard + "Assigned to Me" inbox linked via URL params to `/operations/list` (searchable Assets, Inspections, and general/asset Work Orders panels, scheduled-inspection completion, result-code follow-up previews, and one-time mount `run-due` schedule evaluation).
* **Permits Workspace & Saved-Search Dashboard (`React.lazy`):** Configurable `/permits` saved-search card dashboard + "Assigned to Me" task inbox linked to `/permits/list` (server-side filtered permit directory & detail workspace, `PartiesLicensesPanel`, custom HTML Mapbox Geocoding v6 address autocomplete saving `site_address` + X/Y coordinates without requiring an `asset_id`, workflow task review, compliance-gated issuance, and dynamic fee/payment reconciliation).
* **MapLibre GL JS Roanoke Map View (`React.lazy`):** Zero-API-key OpenMapTiles vector basemap (`Dark` / `Street` / `Light` themes synced with app theme and full linked attribution), flat KPI summary bar, collapsible filter & PostGIS spatial tools (`bbox` viewport filter, `ST_DWithin` nearby meter-radius search, GeoJSON/CSV export), transient blue `"temp-permit-graphic"` overlay layer + floating info card (no `gis.assets` rows created), click-to-place asset creation, and streamlined `AssetDetailDrawer`.
* **Firebase Spark Hosting & GitHub Actions CI/CD:** Live static hosting on `https://asset-management-8de16.web.app` via `firebase.json` / `.firebaserc`, with `.github/workflows/deploy-frontend.yml` auto-deploying frontend changes pushed to `main`.

---

## 5. Architectural Decisions & Things Explicitly Declined ("Said No To")

| Topic | Decision Made | What Was Declined ("No") & Why |
| :--- | :--- | :--- |
| **Authentication & Token Signing** | First-party email/password auth backed by `public.users.password_hash` (stdlib PBKDF2-SHA256 + HS256 JWT) with live-DB RBAC checks. | **Said no to leaving write endpoints open or adding heavy external crypto packages (`passlib`/`python-jose`).** Stdlib `hashlib` + `hmac` keeps the 512 MB Render image lean while enforcing real server-side RBAC. |
| **Interactive Swagger Docs Exposure** | Disable public `/docs`, `/redoc`, `/openapi.json` by default (`ENABLE_DOCS=false`); serve `GET /api/admin/openapi.json` only to `ADMIN` users and pre-authorize Swagger UI in-memory. | **Said no to exposing public `/docs` or passing JWTs in URL query strings.** Keeps public reconnaissance surface minimal while giving admins one-click interactive API docs. |
| **Hosted Demo Login UX** | Strict username/password sign-in on Firebase Hosting (`VITE_ENABLE_DEMO_LOGIN=false`). | **Said no to showing one-click demo credential buttons on the public production site.** Prevents trivial automated abuse while still allowing local quick-fill when `VITE_ENABLE_DEMO_LOGIN=true`. |
| **Row-Level Security (RLS) & App Role** | **Enabled + `FORCE ROW LEVEL SECURITY`** on 14 domain-scoped tables enforced via non-owner `roanoke_app` (`NOBYPASSRLS`) role, transaction-local `set_config('app.current_domain_id', ..., true)` with `NULLIF(BTRIM(...), '')::uuid`, and `WITH (security_invoker = true)` on `permitting.v_permit_balances`. | **Said no to relying on table-owner `neondb_owner` at runtime or direct PostgREST queries.** Table owners bypass RLS in Postgres even with `FORCE`; using `roanoke_app` guarantees database-level department isolation across all FastAPI queries. |
| **Connection Pooling (`psycopg_pool`)** | Long-lived `psycopg_pool.ConnectionPool(min_size=0, max_size=4, max_idle=45.0, max_lifetime=300.0)` managed in FastAPI `lifespan`. | **Said no to opening fresh TLS connections per HTTP request or keeping `min_size >= 1`.** Eliminates handshake latency on active requests while scaling idle connections to zero so Neon auto-suspends cleanly. |
| **Audit Log Pruning & Global Guardrails** | Self-pruning `public.audit_log` keeping the newest 20,000 rows via `SECURITY DEFINER` `prune_audit_log()` + `get_global_table_row_count(text)` for table row caps. | **Said no to unbounded audit log growth or RLS-scoped guardrail counts.** Keeps Neon storage well under `1 GB` while enforcing true global ceiling checks across departments. |
| **Frontend Routing & Query Caching** | Real SPA URLs via `react-router-dom` (`/map`, `/operations`, `/operations/list`, `/permits`, `/permits/list`, `/admin`) + `@tanstack/react-query` (`refetchInterval: false`, `refetchOnWindowFocus: false`) + batch dashboard endpoints (`/api/dashboard/*`). | **Said no to `useState` view-switching, duplicate per-mount fetches, and polling timers.** URL state makes filters/deep links shareable while zero-polling caching protects Render and Neon free tiers. |
| **Neon CLI Agent Setup (`neon init` / `neon deploy`)** | Configured `DATABASE_URL` manually in Render and ran SQL via Neon's SQL Editor. | **Said no to Neon's auto-generated Node.js CLI onboarding prompt.** That flow targets Node/TypeScript servers (`neon.ts`) and pulls DB credentials into `.env.local`, which never belong in a static frontend. |
| **User-Created Asset Types Storage** | Single unified `gis.assets` table + `gis.asset_types` lookup table (`ON DELETE RESTRICT` + `is_active` archive flag). | **Said no to dynamically creating/dropping PostGIS tables per user-defined asset type.** Dynamic DDL from user input introduces SQL-injection risk, breaks single-query map `bbox` fetches, breaks foreign keys from `inspections`/`work_orders`, and makes mistakes hard to undo. |
| **Custom Attributes per Asset Type** | `jsonb` (`gis.asset_types.field_schema` array + `gis.assets.attributes` object with GIN index). | **Said no to generic numbered columns (`field_1`, `field_2`, …).** Numbered slots lose native data types, impose arbitrary field caps, make payloads cryptic, and break meaning if fields are reordered or removed. |
| **Permissions & Role Modeling** | **Flat `public.roles` table** with 12 boolean columns (`can_*`) + `public.user_roles` junction table. | **Said no to a separate `permissions` / `role_permissions` table.** With 12 bounded capabilities (7 GIS/Admin + 5 Permitting/Audit), boolean columns on `public.roles` keep SQL simple while `user_roles` still allows multiple roles per user. |
| **Initial Geometry Scope** | **Points-only (`Point`, EPSG:4326)** for v0. | **Said no to `LineString` and `Polygon` editing in v0.** Starting with points avoids multi-layer styling and vertex-drawing complexity upfront (`gis.assets.geom` can be widened later via `ALTER TABLE`). |
| **PostgreSQL Schema Layout** | **4 schemas:** `extensions` (PostGIS), `gis` (spatial features), `public` (operational, RBAC & shared `audit_log`), `permitting` (permits, parties, licenses & financials). | **Said no to placing everything in `public` or mixing PostGIS's 1,000+ functions into `gis`.** Isolating PostGIS in `extensions` and permitting in `permitting` keeps database browsers clean. |
| **Unified Audit Layer** | Single `public.audit_log` + `log_table_changes()` trigger reading transaction-local `set_config('app.current_user_id', ..., true)`. | **Said no to per-module audit tables or session-level GUCs.** Transaction-local settings never leak across Neon's `-pooler` connections, and skipping no-op `UPDATE`s keeps Neon storage lean. |
| **Permits vs. GIS Assets & Geocoding** | Optional `permitting.permits.asset_id`; custom HTML Mapbox Geocoding v6 component saving `x/y` + `geom`; transient `"temp-permit-graphic"` MapLibre layer. | **Said no to forcing every building/development permit to link to a `gis.assets` row or adding Mapbox GL SDK.** Permits plot on a temporary graphic layer without polluting tracked municipal assets. |
| **4-Color Dark-First Design System** | CSS variables (`:root` dark default `#26292e` + `:root[data-theme="light"]`) with unlayered Tailwind v4 remaps in [`index.css`](frontend/src/index.css) and matching `"dark"` OpenMapTiles basemap. | **Said no to multi-color rainbow badges/borders and mixed monospace/sans fonts.** Keeps UI high-contrast and consistent across all panels with a one-click Dark/Light toggle. |
| **Condition Score Synchronization** | **Kept SQL trigger** (`trg_inspections_sync_condition` in `02_triggers.sql`, updated in `06_automation.sql` to filter `status = 'completed'`). | **Said no to Python-only score updates or letting `scheduled`/`cancelled` rows alter scores.** Keeping the trigger in PostgreSQL prevents drift across SQL/seed/API writes while keeping pending scheduled inspections out of asset scores. |
| **Inspections vs. Work Orders Relationship** | **Independent tables** with an optional link from `work_orders.inspection_id` → `inspections.id`. | Inspections are **not** required to live inside a work order—routine inspections can stand alone, trigger a repair work order, or work orders can be created independently (`inspection_id = NULL`). |
| **Map View vs. Operations & Permits Dashboards** | Dedicated **Operations** and **Permits** saved-search dashboards + list/detail views linked via SPA URL params to/from **Map View**. | **Said no to crowding full inspection, work-order, and permit review workflows inside the map drawer.** Keeping the map drawer lightweight preserves map ergonomics while giving office staff configurable department queues. |
| **Recurring Scheduling & Auto Follow-Up Inspections (\$0 Compliant)** | Evaluate due schedules once on Operations View mount (`didAutoRunDueRef`) plus manual Run buttons with open-task deduplication; create result-code follow-ups synchronously in the inspection completion transaction. | **Said no to Render Cron Jobs, Background Workers, and `setInterval` polling loops.** On-demand evaluation keeps Neon scaling to zero and stays within free Render/Neon limits. |
| **Map Location & Basemap** | **Roanoke, VA** (`[-79.9414, 37.2710]`, zoom `12.5`) + **OSM US OpenMapTiles** (`openmaptiles.json`) + **OpenFreeMap** glyphs. | Chose zero-API-key community vector tiles and fonts over keyed commercial providers. |
| **Build Order & Frontend Language** | **Backend first → Admin Menu first → Map View next**, using strict **TypeScript** throughout `frontend/`. | **Said no to building everything at once.** Verifying Neon + Render first and completing Admin schemas/RBAC before the map kept each slice testable. |

---

## 6. Active Technical Constraints & Gotchas

1. **OSM US Vector URL Is a TileJSON, Not a Full MapLibre Style JSON:**
   * `https://tiles.openstreetmap.us/vector/openmaptiles.json` is a **TileJSON** data source manifest, not a complete MapLibre **Style JSON**. Passing it directly as MapLibre's `style` option will not render layers. Wrap it inside `"sources"` of [`buildRoanokeBasemapStyle`](frontend/src/config/basemapStyle.ts) paired with free public glyph URLs and full `BASEMAP_ATTRIBUTION`.
2. **MapLibre GL JS v6+ Worker URL in Vite:**
   * `maplibre-gl` v6+ resolves `./maplibre-gl-worker.mjs` relative to `import.meta.url`, which 404s when Vite pre-bundles `maplibre-gl` into `node_modules/.vite/deps/`. Import `maplibre-gl/dist/maplibre-gl-worker.mjs?url` and call `maplibregl.setWorkerUrl(...)` in [`MapView.tsx`](frontend/src/components/map/MapView.tsx).
3. **Admin Swagger Launcher Popup & CORS Constraints:**
   * In [`openApiDocs.ts`](frontend/src/utils/openApiDocs.ts), `window.open("", "_blank")` must run **synchronously** in the click handler (before `await fetchAdminOpenApiSpec()`) without `noopener` so popups aren't blocked and the generated tab inherits the app's CORS-allowed origin; injecting `servers: [{ url: API_BASE_URL }]` is required so "Try it out" targets Render rather than the Firebase origin.
4. **Firebase Manual Deploy Env & `.firebase/` Cache:**
   * Always keep `.firebase/` in [`.gitignore`](.gitignore) so CLI hosting caches are never committed. When deploying manually from PowerShell (`firebase-tools deploy`), set `$env:VITE_ENABLE_DEMO_LOGIN='false'` before `npm.cmd run build` so local `.env.local` overrides don't leak into `frontend/dist`.
5. **PostGIS Isolated in `extensions` Requires Schema-Qualified SQL:**
   * Because PostGIS is installed with `WITH SCHEMA extensions`, unqualified `ST_*` functions and `PostGIS_Version()` fail when `extensions` is not on `search_path`. Always schema-qualify spatial types, casts, and functions (`extensions.geometry(Point, 4326)`, `::extensions.geography`, `extensions.ST_AsGeoJSON`, `extensions.ST_DWithin`, `extensions.PostGIS_Version()`).
6. **`psycopg` v3 `jsonb` Adaptation & Case-Insensitive Email Uniqueness:**
   * Always wrap Python `dict`/`list` parameters bound to `jsonb` columns (`field_schema`, `attributes`) in `psycopg.types.json.Jsonb(...)`—raw dicts/lists raise `ProgrammingError` in `psycopg` v3.
   * `public.users` enforces case-insensitive uniqueness via `idx_users_email_lower ON public.users (LOWER(email))`; idempotent SQL seeds should use `WHERE NOT EXISTS (... LOWER(existing.email) = LOWER(s.email))` rather than single-paren `ON CONFLICT (LOWER(email))`.
7. **Windows PowerShell & Local Tooling Constraints:**
   * Bare `npm` / `npx` fails in Windows PowerShell (`npm.ps1` blocked by Execution Policy)—always invoke **`npm.cmd`** and **`npx.cmd`**.
   * Windows PowerShell 5.1 does not support `&&` statement chaining—use `;` instead.
   * Vite/Rollup on Windows occasionally throws a transient `EPERM: operation not permitted, mkdir '.../frontend/dist/assets'` during `npm.cmd run build`; re-running the exact build command resolves it.
8. **One-Time Due-Schedule Evaluation on Operations List Mount:**
   * [`OperationsView.tsx`](frontend/src/components/operations/OperationsView.tsx) triggers `POST /api/schedules/run-due` strictly once per mount (guarded by `didAutoRunDueRef`, never on a timer) inside a non-blocking `try/catch` so Neon still scales to zero and Operations remains usable even before [`sql/06_automation.sql`](sql/06_automation.sql) is applied.

---

## 7. Database Schema & FastAPI Endpoints

### Schemas & Tables
* **`extensions`:** PostGIS 3.6 extension and internal spatial catalog tables.
* **`gis`:** `gis.asset_tag_seq`, `gis.asset_types` (`domain_id`, `code`, `label`, `geometry_type`, `color`, `field_schema` `jsonb`, `is_active`), and `gis.assets` (`domain_id`, `asset_tag`, `asset_type_id`, `name`, `status`, `condition_score`, `install_date`, `attributes` `jsonb`, `geom` `Point 4326`).
* **`public`:** `public.domains`, `public.user_domains`, `public.saved_searches`, `public.audit_log` (self-pruned to newest 20,000 rows), `public.inspection_result_codes`, `public.maintenance_schedules`, `public.inspections` (`domain_id`, `status`, `due_date`, `assigned_user_id`, `result_code_id`, `schedule_id`, `triggered_by_inspection_id`), `public.work_orders` (`domain_id`, nullable `asset_id`, `site_address`, `longitude`/`latitude`/`geom`, `assigned_user_id`, `schedule_id`), `public.roles` (12 `can_*` boolean columns), `public.users` (with `password_hash`), and `public.user_roles`.
* **`permitting`:** `permit_types`, `permit_subtypes`, `workflow_task_templates`, `fee_schedules`, `people`, `licenses`, `person_licenses`, `permits` (`domain_id`, nullable `asset_id`, geocoded `longitude`/`latitude`/`geom`), `permit_people`, `permit_tasks`, `permit_fees`, `permit_payments`, and `v_permit_balances` view (`security_invoker = true`).

### FastAPI Endpoints
| Category | Method & Path | Auth / Permission | Description |
| :--- | :--- | :--- | :--- |
| **System** | `GET /`, `GET /health`, `GET /health/db` | Public | Service metadata, lightweight Render wake/health check, and Neon + PostGIS check |
| **Auth** | `POST /api/auth/login` · `GET /api/auth/me` | Public (`login`) · JWT (`me`) | Email/password login returning HS256 Bearer JWT and active user RBAC + domains profile |
| **Domains & Dashboards** | `GET /api/domains` · `GET /api/dashboard/operations`, `/permits` | JWT (`X-Domain-Id`) | Accessible departments, plus single-round-trip saved-search KPI counts & 'Assigned to Me' lists |
| **Saved Searches** | `GET`, `POST /api/saved-searches` · `GET`, `PATCH`, `DELETE /api/saved-searches/{id}` | JWT (`X-Domain-Id`) | Personal and supervisor-shared department filter queues |
| **Admin Docs** | `GET /api/admin/openapi.json` | `ADMIN` role | OpenAPI schema fetched by the Admin Console's **API Docs** button |
| **Audit Logs** | `GET /api/audit-logs` | `audit:view` | Filterable cross-module `public.audit_log` history (with `current_domain_only` option) |
| **Permitting Config** | `GET/POST /api/permitting/types`, `subtypes`, `task-templates`, `fee-schedules` + `PATCH`/`DELETE` | JWT (`GET`) · `permits:config` | Manage permit classifications, compliance flags, workflow steps, and fee schedules |
| **Parties & Licenses** | `GET/POST /api/permitting/people`, `licenses`, `person-licenses` + `PATCH`/`DELETE` | JWT (`GET`) · `permits:manage` | Manage decoupled applicants/contractors/organizations and multi-holder trade licenses |
| **Permits** | `GET /api/permits/geojson`, `GET/POST /api/permits`, `GET/PATCH/DELETE /api/permits/{id}`, `/people`, `/tasks/{id}`, `/fees`, `/payments` | JWT (`GET`) · `permits:manage` / `permits:review` / `permits:payments` | Full permit lifecycle, Mapbox-geocoded X/Y overlay GeoJSON, task review, compliance-gated issuance, and payment reconciliation |
| **Asset Types** | `GET`, `POST /api/asset-types` · `GET`, `PATCH`, `DELETE /api/asset-types/{id}` | JWT (`GET`) · `asset_types:manage` | List with live asset counts, create, update/archive, or delete unused types |
| **Assets (Spatial)** | `GET /api/assets/geojson` · `GET /api/assets/nearby` · `GET /api/assets/export` | JWT (`geojson`/`nearby`) · `data:export` | Viewport `bbox` GeoJSON, meter-radius search (`ST_DWithin`), and CSV/GeoJSON downloads |
| **Assets (CRUD)** | `GET /api/assets/lookup` · `GET`, `POST /api/assets` · `GET`, `PATCH`, `DELETE /api/assets/{id}` | JWT (`GET`) · `assets:write` | Lightweight selector lookup, paginated list, detail (with schema, inspections & work orders), create, update/move, delete |
| **Inspections** | `GET`, `POST /api/inspections` · `GET`, `POST /api/assets/{asset_id}/inspections` · `PATCH`, `DELETE /api/inspections/{id}` | JWT (`GET`) · `inspections:create` | Searchable/filterable (`status`, `overdue`, `assigned_to`, `saved_search_id`, `search`) inspections, scheduled completion & trigger-synced condition scores |
| **Result Codes** | `GET`, `POST /api/inspection-result-codes` · `PATCH`, `DELETE /api/inspection-result-codes/{id}` | JWT (`GET`) · `asset_types:manage` | Inspection result codes with configurable automatic follow-up inspection intervals |
| **Schedules** | `GET`, `POST /api/schedules` · `PATCH`, `DELETE /api/schedules/{id}` · `POST /api/schedules/run-due` · `POST /api/schedules/{id}/run` | JWT (`GET`) · `run-due` (`asset_types:manage` / `inspections:create` / `work_orders:manage`) · `asset_types:manage` | Set-based recurring per-asset-type maintenance schedules generating scheduled inspections/work orders without duplicating active tasks |
| **Work Orders** | `GET`, `POST /api/work-orders` · `GET`, `PATCH`, `DELETE /api/work-orders/{id}` | JWT (`GET`) · `work_orders:manage` | Filterable/searchable work orders (nullable `asset_id` + location fields, `assigned_user_id`, `saved_search_id`) and full lifecycle CRUD |
| **Roles** | `GET`, `POST /api/roles` · `GET`, `PATCH`, `DELETE /api/roles/{id}` | `roles:manage` or `users:manage` (`GET`) · `roles:manage` | Full CRUD for flat permission roles (protects system & assigned roles) |
| **Users** | `GET /api/users/lookup` · `GET`, `POST /api/users` · `GET`, `PATCH`, `DELETE /api/users/{id}` · `PUT /api/users/{id}/roles`, `/domains` | JWT (`lookup`) · `users:manage` | Assignee selector lookup, full user CRUD, atomic multi-role assignment, and department assignment |
| **Metrics** | `GET /api/metrics/summary` | JWT | Aggregate counts by status, condition score, asset type, and open work orders |

---

## 8. Local Development & Verification Workflow

### Frontend (`frontend/`) — Local Build, Dev Server & Manual Hosting Deploy
Always use `npm.cmd` and `npx.cmd` in Windows PowerShell:

```powershell
cd frontend
npm.cmd install
npm.cmd run build   # Runs strict `tsc -b && vite build`
npm.cmd run dev     # Starts Vite on http://localhost:5173
```

To deploy manually from the repository root (ensuring strict production login):

```powershell
Set-Location frontend; $env:VITE_ENABLE_DEMO_LOGIN='false'; npm.cmd run build; Set-Location ..
npx.cmd --yes firebase-tools deploy --only hosting --project asset-management-8de16
```

### Backend (`backend/`) — Verification Rule on Windows
* **Standing rule:** No local Python runtime or `.venv` is configured on this Windows machine (`python.exe` resolves to the Windows Store stub).
* Verify backend edits via **static inspection** (imports, Pydantic v2 models, SQL `%s` placeholder parity, `extensions.ST_*` qualification, and `Jsonb(...)` wrapping), then **commit and push to `main`** so Render builds and auto-deploys, verifying live behavior via `/health`, `/health/db`, and the Admin Console's **API Docs** button (or temporary `ENABLE_DOCS=true`).

---

## 9. Remaining Roadmap

1. **Neon & Render RLS Cutover + Live Verification:** Execute [`sql/11_domains_rls_and_operations.sql`](sql/11_domains_rls_and_operations.sql) as owner, set a strong password in [`sql/12_app_role_grants.sql`](sql/12_app_role_grants.sql) and execute it in Neon, update Render's `DATABASE_URL` to connect as `roanoke_app`, and smoke-test department isolation, Operations/Permits saved-search dashboards, and SPA routing on `https://asset-management-8de16.web.app`.
2. **Optional Enhancements:** Split MapLibre into finer Vite `manualChunks` if desired (`MapView`, `OperationsDashboard`, `OperationsView`, `PermitsDashboard`, and `PermitsView` already lazy-load via `React.lazy`), add a custom domain, or add `LineString` / `Polygon` geometry editing later.
