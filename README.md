# Roanoke GIS Asset Management

Municipal GIS asset management web application built with **React + TypeScript + Vite + Tailwind CSS + MapLibre GL JS**, a **Python FastAPI** REST API on **Render**, and **PostgreSQL + PostGIS** on **Neon**.

## Live Links

- **Web App (Firebase Hosting):** `https://asset-management-8de16.web.app`
- **FastAPI Backend (Render):** `https://asset-management-api-u5ij.onrender.com`

## Repository Structure

- `.github/workflows/` — GitHub Actions CI/CD deploying `frontend/dist` to Firebase Hosting
- `backend/` — Python FastAPI service with JWT auth, RBAC, PostGIS spatial queries, and write guardrails
- `frontend/` — React + TypeScript + Vite + MapLibre GL JS web application
- `sql/` — PostgreSQL + PostGIS schema, triggers, seed data, and RBAC auth migrations
- `firebase.json` / `.firebaserc` — Firebase Hosting (Spark free tier) static deployment configuration
