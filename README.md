# Roanoke GIS Asset Management

Full-stack municipal GIS asset management, operations, and permitting web application built with **React + TypeScript + Vite + Tailwind CSS + MapLibre GL JS**, a **Python FastAPI** REST API on **Render**, and **PostgreSQL + PostGIS** on **Neon** with multi-department **Row-Level Security (RLS)** and saved-search operational dashboards.

## Live Links

- **Web App (Firebase Hosting):** `https://asset-management-8de16.web.app`
- **FastAPI Backend (Render):** `https://asset-management-api-u5ij.onrender.com`

## Repository Structure

- `.github/workflows/` — GitHub Actions CI/CD deploying `frontend/dist` to Firebase Hosting
- `backend/` — Python FastAPI service (`psycopg_pool`, JWT auth, RBAC, department-scoped PostGIS spatial queries, saved-search dashboards, and write guardrails)
- `frontend/` — React 19 + TypeScript + Vite + React Router + TanStack Query + MapLibre GL JS SPA (`Map`, `Operations` dashboard & lists, `Permits` dashboard & lists, and `Admin`)
- `sql/` — PostgreSQL + PostGIS schema, triggers, seed data, RBAC auth migrations, multi-department RLS (`11_domains_rls_and_operations.sql`), and non-owner app grants (`12_app_role_grants.sql`)
- `firebase.json` / `.firebaserc` — Firebase Hosting (Spark free tier) static deployment configuration
