# Roanoke GIS Asset Management Demo — Agent Context & Engineering Decisions

Full-stack, strictly **\$0/month** municipal GIS asset management web application built with **React + TypeScript + Vite + Tailwind CSS + MapLibre GL JS**, a **Python FastAPI** REST API on **Render**, and **PostgreSQL + PostGIS 3.6** on **Neon**.

- **Repository:** `https://github.com/miler4salem/asset-management`
- **Live FastAPI Service (Render):** `https://asset-management-api-u5ij.onrender.com`
  - Interactive Swagger Docs: `https://asset-management-api-u5ij.onrender.com/docs`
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
* **MapLibre GL JS Basemap, Fonts & Sprites (Zero API Keys):**
  * Must use **zero-API-key, free public endpoints** for vector tiles (`https://tiles.openstreetmap.us/vector/openmaptiles.json`), font glyphs, and sprites (e.g., OpenFreeMap or MapLibre public demo assets). Do not introduce Mapbox or paid commercial tile keys, keep `© OpenStreetMap contributors` attribution visible, and never bulk-prefetch tiles.

---

## 2. Authentication, RBAC & Public Demo Protection Stance

* **v0 Stance — First-Party JWT Auth + Server-Side RBAC (Current):**
  * All `/api/*` endpoints (except `POST /api/auth/login`) require a signed **HS256 Bearer JWT** verified against `JWT_SECRET` and live `public.users` + `public.roles` permissions on every request.
  * Passwords are stored in `public.users.password_hash` as salted PBKDF2-HMAC-SHA256 (`pbkdf2_sha256$200000$<salt>$<dk>`) using Python stdlib (`hashlib.pbkdf2_hmac` + `hmac.compare_digest`), with zero external crypto dependencies.
  * Interactive OpenAPI/Swagger (`/docs`, `/redoc`, `/openapi.json`) is **disabled by default** (`ENABLE_DOCS=false`) and only exposed publicly when `ENABLE_DOCS=true`. Authenticated **System Administrators** (`ADMIN` role) can also open Swagger UI directly from the Admin Console's **API Docs** button, which fetches `GET /api/admin/openapi.json` and pre-authorizes their active Bearer JWT.
  * Frontend sign-in (`LoginScreen.tsx`) supports optional quick-fill demo account buttons toggled via `VITE_ENABLE_DEMO_LOGIN=true` (`Alex Morgan` Admin, `Jordan Lee` Supervisor, `Taylor Brooks` Inspector, `Casey Park` Viewer).
* **Optional v1 Path — External SSO / Firebase Auth (\$0 Spark Tier):**
  * If external SSO is added later, use **Firebase Auth** (Spark free tier) on the frontend and verify Firebase ID tokens in FastAPI, matching authenticated emails to `public.users.email`.
* **API Write Guardrails (Active):**
  * [`backend/app/schemas.py`](backend/app/schemas.py) and [`backend/app/guardrails.py`](backend/app/guardrails.py) enforce string-length caps, serialized JSONB size limits (`8192` bytes for `field_schema` / `attributes`), and per-table row-count ceilings (`50` asset types/users, `30` roles, `500` assets, `2000` inspections, `1000` work orders) so Neon's `1 GB` storage cap cannot be exhausted.

---

## 3. Live Environment Sync State

Keep this checklist updated when running SQL in Neon or changing deployment variables so future sessions know what is live:

* **Neon SQL Scripts:**
  * `[x]` [`sql/01_schema.sql`](sql/01_schema.sql) — Executed on Neon (`extensions`, `gis`, and `public` schemas live; PostGIS `3.6` verified via `/health/db`).
  * `[x]` [`sql/02_triggers.sql`](sql/02_triggers.sql) — Executed on Neon (`updated_at` and condition-score sync triggers active).
  * `[x]` [`sql/03_seed.sql`](sql/03_seed.sql) — Executed on Neon (Roanoke asset types, 24 assets, 30 inspections, and 12 work orders seeded).
  * `[x]` [`sql/04_users_roles.sql`](sql/04_users_roles.sql) — Executed on Neon (`roles`, `users`, `user_roles`, and default RBAC records seeded).
  * `[x]` [`sql/05_auth.sql`](sql/05_auth.sql) — Executed on Neon (adds `public.users.password_hash`, seeds Viewer user `casey.park@roanoke-gis.demo`, and sets PBKDF2 hashes on the 4 demo accounts).
* **Render Environment Variables:**
  * `DATABASE_URL`: Configured (Neon pooled `-pooler` connection string).
  * `JWT_SECRET`: Configured on Render.
  * `JWT_EXPIRE_MINUTES`: Optional (defaults to `480` minutes, clamped `5`–`10080`).
  * `ENABLE_DOCS`: Optional (defaults to `false`; Admin Console **API Docs** button works regardless via `GET /api/admin/openapi.json`).
  * `CORS_ORIGINS`: Set on Render to `https://asset-management-8de16.web.app,https://asset-management-8de16.firebaseapp.com` (local Vite origins `http://localhost:5173` and `http://127.0.0.1:5173` are always included by [`backend/app/config.py`](backend/app/config.py)).
* **Firebase Hosting (Spark) & GitHub Actions:**
  * Firebase Project ID: `asset-management-8de16` (`https://asset-management-8de16.web.app` / `https://asset-management-8de16.firebaseapp.com`).
  * `.github/workflows/deploy-frontend.yml` builds `frontend/dist` with `VITE_ENABLE_DEMO_LOGIN=false` and deploys using `secrets.FIREBASE_SERVICE_ACCOUNT_ASSET_MANAGEMENT_8DE16`.
* **Frontend Environment Files:**
  * `frontend/.env.local` exists locally (gitignored) with `VITE_API_BASE_URL=https://asset-management-api-u5ij.onrender.com`.
  * Optionally set `VITE_API_BASE_URL` in **GitHub Repository Settings → Secrets and variables → Actions → Variables** (defaults to `https://asset-management-api-u5ij.onrender.com`).

---

## 4. Repository Structure & What Is Built

```text
asset-management/
├── backend/
│   ├── requirements.txt             # FastAPI, Uvicorn, psycopg v3, Pydantic v2
│   └── app/
│       ├── main.py                  # FastAPI entrypoint, CORS, doc toggle, /health & /health/db
│       ├── config.py                # DATABASE_URL, CORS_ORIGINS, JWT & ENABLE_DOCS config
│       ├── db.py                    # Per-request psycopg connection via Neon pooler
│       ├── auth.py                  # PBKDF2-SHA256 hashing, HS256 JWT & RBAC dependencies
│       ├── guardrails.py            # JSONB byte caps & table row-count ceilings
│       ├── schemas.py               # Pydantic v2 models & payload length bounds
│       └── routers/
│           ├── auth.py              # POST /api/auth/login & GET /api/auth/me
│           ├── asset_types.py       # Full CRUD for Supervisor-defined asset types
│           ├── assets.py            # Spatial queries, CSV/GeoJSON export & asset CRUD
│           ├── inspections.py       # Inspection log, per-asset history & POST/DELETE
│           ├── work_orders.py       # Filterable work orders & POST/PATCH/DELETE
│           ├── roles.py             # Full CRUD for flat permission roles
│           ├── users.py             # Full CRUD for users, password updates & role assignment
│           └── metrics.py           # KPI summary aggregations (GET)
├── frontend/
│   ├── package.json                 # React 19, TypeScript, Vite 6, Tailwind v4, MapLibre, Lucide
│   ├── vite.config.ts               # Vite + Tailwind v4 plugin config
│   ├── .env.example                 # Template for VITE_API_BASE_URL & VITE_ENABLE_DEMO_LOGIN
│   └── src/
│       ├── config/                  # Roanoke viewport/OSM US TileJSON & OpenMapTiles Style JSON
│       ├── types/                   # TypeScript interfaces for Auth, Admin & GIS entities
│       ├── api/                     # Typed fetch wrapper (Bearer JWT), auth, admin & GIS APIs
│       └── components/
│           ├── AppHeader.tsx        # Navigation, signed-in user badge, Sign Out & /health pill
│           ├── LoginScreen.tsx      # Email/password login + optional demo account quick-fill
│           ├── map/                 # MapView (MapLibre GL JS), AssetDetailDrawer & AssetFormModal
│           └── admin/               # RBAC-gated AssetTypesPanel, UsersPanel, RolesPanel
├── sql/
│   ├── 01_schema.sql                # 3-schema PostGIS DDL (extensions, gis, public)
│   ├── 02_triggers.sql              # updated_at & inspection-to-asset condition sync triggers
│   ├── 03_seed.sql                  # Idempotent Roanoke, VA synthetic dataset
│   ├── 04_users_roles.sql           # Flat roles table, users, user_roles & RBAC seed
│   └── 05_auth.sql                  # Adds password_hash & seeds Viewer + demo hashes
├── README.md                        # Concise public-facing repository overview
└── gemini.md                        # Agent context, guardrails & engineering log
```

### Summary of Completed Features
* **PostGIS Database & Triggers:** 3-schema layout (`extensions`, `gis`, `public`), GIST/GIN/B-tree indexes, `trg_inspections_sync_condition` keeping `gis.assets.condition_score` synced to the latest inspection, Roanoke sample seed data (4 asset types, 24 point assets, 30 inspections, 12 work orders), and RBAC tables (`roles`, `users`, `user_roles`, `password_hash`).
* **FastAPI REST API & Auth:** Deployed on Render (`uvicorn app.main:app --host 0.0.0.0 --port $PORT`, Root Directory `backend`) with HS256 Bearer JWT auth (`POST /api/auth/login`, `GET /api/auth/me`), server-side RBAC on all `/api/*` routes, `/docs` disabled by default (`ENABLE_DOCS`), write guardrails (size/row caps), spatial `bbox` GeoJSON, meter-radius `ST_DWithin` search, streaming CSV/GeoJSON export, KPI summary metrics, and full CRUD across Asset Types, Assets, Inspections, Work Orders, Roles, and Users.
* **React + TypeScript Auth & Admin Console:** Email/password login screen (with optional `VITE_ENABLE_DEMO_LOGIN` quick-fill), Bearer token session handling, RBAC-gated Admin Console supporting Asset Types, Users (with optional password management & multi-role assignment), Roles with 7 permission checkboxes, and an Admin-only Swagger API Docs launcher.
* **MapLibre GL JS Roanoke Map View:** Zero-API-key OpenMapTiles vector basemap (`Street` / `Light` themes), KPI summary strip, collapsible filter & PostGIS spatial tools (`bbox` viewport filter, `ST_DWithin` nearby meter-radius search, GeoJSON/CSV export), click-to-place asset creation with dynamic `field_schema` forms, and an Asset Detail Drawer for editing assets, logging/deleting inspections, and managing work orders.

---

## 5. Architectural Decisions & Things Explicitly Declined ("Said No To")

| Topic | Decision Made | What Was Declined ("No") & Why |
| :--- | :--- | :--- |
| **Row-Level Security (RLS) & Neon Data API** | **Skipped RLS**; route 100% of traffic through FastAPI. | **Said no to RLS and direct browser-to-DB PostgREST queries.** Since the React app only talks to FastAPI, permissions and business rules live in Python rather than duplicate Postgres RLS policies. |
| **Neon CLI Agent Setup (`neon init` / `neon deploy`)** | Configured `DATABASE_URL` manually in Render and ran SQL via Neon's SQL Editor. | **Said no to Neon's auto-generated Node.js CLI onboarding prompt.** That flow targets Node/TypeScript servers (`neon.ts`) and pulls DB credentials into `.env.local`, which never belong in a static frontend. |
| **User-Created Asset Types Storage** | Single unified `gis.assets` table + `gis.asset_types` lookup table (`ON DELETE RESTRICT` + `is_active` archive flag). | **Said no to dynamically creating/dropping PostGIS tables per user-defined asset type.** Dynamic DDL from user input introduces SQL-injection risk, breaks single-query map `bbox` fetches, breaks foreign keys from `inspections`/`work_orders`, and makes mistakes hard to undo. |
| **Custom Attributes per Asset Type** | `jsonb` (`gis.asset_types.field_schema` array + `gis.assets.attributes` object with GIN index). | **Said no to generic numbered columns (`field_1`, `field_2`, …).** Numbered slots lose native data types, impose arbitrary field caps, make payloads cryptic, and break meaning if fields are reordered or removed. |
| **Permissions & Role Modeling** | **Flat `public.roles` table** with 7 boolean columns (`can_*`) + `public.user_roles` junction table. | **Said no to a separate `permissions` / `role_permissions` table.** With only 7 bounded capabilities, boolean columns on `public.roles` keep SQL simple while `user_roles` still allows multiple roles per user. |
| **Initial Geometry Scope** | **Points-only (`Point`, EPSG:4326)** for v0. | **Said no to `LineString` and `Polygon` editing in v0.** Starting with points avoids multi-layer styling and vertex-drawing complexity upfront (`gis.assets.geom` can be widened later via `ALTER TABLE`). |
| **PostgreSQL Schema Layout** | **3 schemas:** `extensions` (PostGIS), `gis` (spatial features), `public` (operational & RBAC tables). | **Said no to placing everything in `public` or mixing PostGIS's 1,000+ functions into `gis`.** Isolating PostGIS in `extensions` keeps database browsers clean. |
| **Condition Score Synchronization** | **Kept SQL trigger** (`trg_inspections_sync_condition` in `02_triggers.sql`). | **Said no to Python-only score updates.** Keeping the trigger in PostgreSQL prevents drift across SQL/seed/API writes and demonstrates SQL trigger design. |
| **Inspections vs. Work Orders Relationship** | **Independent tables** with an optional link from `work_orders.inspection_id` → `inspections.id`. | Inspections are **not** required to live inside a work order—routine inspections can stand alone, trigger a repair work order, or work orders can be created independently (`inspection_id = NULL`). |
| **Map Location & Basemap** | **Roanoke, VA** (`[-79.9414, 37.2710]`, zoom `12.5`) + **OSM US OpenMapTiles** (`openmaptiles.json`). | Chose a zero-API-key community vector tile source over keyed commercial providers. |
| **Build Order & Frontend Language** | **Backend first → Admin Menu first → Map View next**, using strict **TypeScript** throughout `frontend/`. | **Said no to building everything at once.** Verifying Neon + Render first and completing Admin schemas/RBAC before the map kept each slice testable. |

---

## 6. Active Technical Constraints & Gotchas

1. **OSM US Vector URL Is a TileJSON, Not a Full MapLibre Style JSON:**
   * `https://tiles.openstreetmap.us/vector/openmaptiles.json` is a **TileJSON** data source manifest, not a complete MapLibre **Style JSON**. Passing it directly as MapLibre's `style` option will not render layers. Wrap it inside `"sources"` of a local OpenMapTiles-compatible Style JSON paired with free public glyph/sprite URLs.
2. **MapLibre GL JS v6+ Worker URL in Vite:**
   * `maplibre-gl` v6+ resolves `./maplibre-gl-worker.mjs` relative to `import.meta.url`, which 404s when Vite pre-bundles `maplibre-gl` into `node_modules/.vite/deps/`. Import `maplibre-gl/dist/maplibre-gl-worker.mjs?url` and call `maplibregl.setWorkerUrl(...)` in [`MapView.tsx`](frontend/src/components/map/MapView.tsx).
3. **PostGIS Isolated in `extensions` Requires Schema-Qualified SQL:**
   * Because PostGIS is installed with `WITH SCHEMA extensions`, unqualified `ST_*` functions and `PostGIS_Version()` fail when `extensions` is not on `search_path`. Always schema-qualify spatial types, casts, and functions (`extensions.geometry(Point, 4326)`, `::extensions.geography`, `extensions.ST_AsGeoJSON`, `extensions.ST_DWithin`, `extensions.PostGIS_Version()`).
4. **`psycopg` v3 `jsonb` Adaptation & Case-Insensitive Email Uniqueness:**
   * Always wrap Python `dict`/`list` parameters bound to `jsonb` columns (`field_schema`, `attributes`) in `psycopg.types.json.Jsonb(...)`—raw dicts/lists raise `ProgrammingError` in `psycopg` v3.
   * `public.users` enforces case-insensitive uniqueness via `idx_users_email_lower ON public.users (LOWER(email))`; idempotent SQL seeds should use `WHERE NOT EXISTS (... LOWER(existing.email) = LOWER(s.email))` rather than single-paren `ON CONFLICT (LOWER(email))`.
5. **Windows PowerShell & Local Tooling Constraints:**
   * Bare `npm` fails in Windows PowerShell (`npm.ps1` blocked by Execution Policy)—always invoke **`npm.cmd`** (and **`npx.cmd`**).
   * Windows PowerShell 5.1 does not support `&&` statement chaining—use `;` instead.
   * Vite/Rollup on Windows occasionally throws a transient `EPERM: operation not permitted, mkdir '.../frontend/dist/assets'` during `npm.cmd run build`; re-running the exact build command resolves it.

---

## 7. Database Schema & FastAPI Endpoints

### Schemas & Tables
* **`extensions`:** PostGIS 3.6 extension and internal spatial catalog tables.
* **`gis`:** `gis.asset_types` (`code`, `label`, `geometry_type`, `color`, `field_schema` `jsonb`, `is_active`) and `gis.assets` (`asset_tag`, `asset_type_id`, `name`, `status`, `condition_score`, `install_date`, `attributes` `jsonb`, `geom` `Point 4326`).
* **`public`:** `public.inspections`, `public.work_orders`, `public.roles` (7 `can_*` boolean columns), `public.users`, and `public.user_roles`.

### FastAPI Endpoints
| Category | Method & Path | Auth / Permission | Description |
| :--- | :--- | :--- | :--- |
| **System** | `GET /`, `GET /health`, `GET /health/db` | Public | Service metadata, lightweight Render wake/health check, and Neon + PostGIS check |
| **Auth** | `POST /api/auth/login` · `GET /api/auth/me` | Public (`login`) · JWT (`me`) | Email/password login returning HS256 Bearer JWT and active user RBAC profile |
| **Admin Docs** | `GET /api/admin/openapi.json` | `ADMIN` role | OpenAPI schema fetched by the Admin Console's **API Docs** button |
| **Asset Types** | `GET`, `POST /api/asset-types` · `GET`, `PATCH`, `DELETE /api/asset-types/{id}` | JWT (`GET`) · `asset_types:manage` | List with live asset counts, create, update/archive, or delete unused types |
| **Assets (Spatial)** | `GET /api/assets/geojson` · `GET /api/assets/nearby` · `GET /api/assets/export` | JWT (`geojson`/`nearby`) · `data:export` | Viewport `bbox` GeoJSON, meter-radius search (`ST_DWithin`), and CSV/GeoJSON downloads |
| **Assets (CRUD)** | `GET`, `POST /api/assets` · `GET`, `PATCH`, `DELETE /api/assets/{id}` | JWT (`GET`) · `assets:write` | Paginated list, detail (with schema, inspections & work orders), create, update/move, delete |
| **Inspections** | `GET`, `POST /api/inspections` · `GET`, `POST /api/assets/{asset_id}/inspections` · `DELETE /api/inspections/{id}` | JWT (`GET`) · `inspections:create` | Filterable inspection log, per-asset history, logging & deletion (syncs condition via trigger) |
| **Work Orders** | `GET`, `POST /api/work-orders` · `GET`, `PATCH`, `DELETE /api/work-orders/{id}` | JWT (`GET`) · `work_orders:manage` | Filterable work orders (`status`, `priority`, `asset_id`, `overdue`) and full lifecycle CRUD |
| **Roles** | `GET`, `POST /api/roles` · `GET`, `PATCH`, `DELETE /api/roles/{id}` | `roles:manage` or `users:manage` (`GET`) · `roles:manage` | Full CRUD for flat permission roles (protects system & assigned roles) |
| **Users** | `GET`, `POST /api/users` · `GET`, `PATCH`, `DELETE /api/users/{id}` · `PUT /api/users/{id}/roles` | `users:manage` | Full user CRUD (with password updates) and atomic multi-role assignment |
| **Metrics** | `GET /api/metrics/summary` | JWT | Aggregate counts by status, condition score, asset type, and open work orders |

---

## 8. Local Development & Verification Workflow

### Frontend (`frontend/`) — Local Build & Dev Server
Always use `npm.cmd` in Windows PowerShell:

```powershell
cd frontend
npm.cmd install
npm.cmd run build   # Runs strict `tsc -b && vite build`
npm.cmd run dev     # Starts Vite on http://localhost:5173
```

### Backend (`backend/`) — Verification Rule on Windows
* **Standing rule:** No local Python runtime or `.venv` is configured on this Windows machine (`python.exe` resolves to the Windows Store stub).
* Verify backend edits via **static inspection** (imports, Pydantic v2 models, SQL `%s` placeholder parity, `extensions.ST_*` qualification, and `Jsonb(...)` wrapping), then **commit and push to `main`** so Render builds and auto-deploys, verifying live behavior via `/health`, `/health/db`, and `/docs`.

---

## 9. Remaining Roadmap

1. **Production Firebase & Render Polish:** Confirm `CORS_ORIGINS` (`https://asset-management-8de16.web.app,https://asset-management-8de16.firebaseapp.com`) on Render and `FIREBASE_SERVICE_ACCOUNT_ASSET_MANAGEMENT_8DE16` in GitHub Secrets, then verify the live hosted app end-to-end across Admin, Supervisor, Inspector, and Viewer accounts.
2. **Optional Enhancements:** Custom domain or additional asset types/geometry support (`LineString` / `Polygon`) if needed later.
