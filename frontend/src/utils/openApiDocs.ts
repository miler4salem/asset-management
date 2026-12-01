import { fetchAdminOpenApiSpec } from "../api/auth";
import { getAuthToken } from "../api/client";
import { API_BASE_URL } from "../config/map";
import type { AuthUser } from "../types/admin";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function safeInlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

function buildLoadingHtml(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Loading Roanoke GIS API Docs...</title>
    <style>
      body {
        margin: 0;
        font-family: system-ui, -apple-system, sans-serif;
        background: #f8fafc;
        color: #0f172a;
        display: flex;
        min-height: 100vh;
        align-items: center;
        justify-content: center;
      }
      .card {
        border: 1px solid #e2e8f0;
        background: #ffffff;
        border-radius: 12px;
        padding: 20px 28px;
        box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
        font-size: 14px;
      }
    </style>
  </head>
  <body>
    <div class="card">Loading Roanoke GIS API Docs...</div>
  </body>
</html>`;
}

function buildErrorHtml(message: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Unable to Load API Docs</title>
    <style>
      body {
        margin: 0;
        font-family: system-ui, -apple-system, sans-serif;
        background: #f8fafc;
        color: #0f172a;
        display: flex;
        min-height: 100vh;
        align-items: center;
        justify-content: center;
        padding: 24px;
      }
      .card {
        max-width: 480px;
        border: 1px solid #fecdd3;
        background: #fff1f2;
        color: #9f1239;
        border-radius: 12px;
        padding: 20px 24px;
        font-size: 14px;
        line-height: 1.5;
      }
      h1 {
        margin: 0 0 8px;
        font-size: 16px;
      }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>Unable to open API Docs</h1>
      <div>${escapeHtml(message)}</div>
    </div>
  </body>
</html>`;
}

function buildSwaggerHtml(
  spec: Record<string, unknown>,
  token: string,
  adminName: string,
): string {
  const safeSpecJson = safeInlineJson(spec);
  const safeTokenJson = safeInlineJson(token);
  const safeAdminName = escapeHtml(adminName);
  const safeApiUrl = escapeHtml(API_BASE_URL);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Roanoke GIS API Docs (System Admin)</title>
    <link
      rel="stylesheet"
      href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.18.2/swagger-ui.css"
      integrity="sha384-rcbEi6xgdPk0iWkAQzT2F3FeBJXdG+ydrawGlfHAFIZG7wU6aKbQaRewysYpmrlW"
      crossorigin="anonymous"
      referrerpolicy="no-referrer"
    />
    <style>
      body {
        margin: 0;
        background: #ffffff;
      }
      .admin-banner {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        background: #0f172a;
        color: #f8fafc;
        padding: 10px 20px;
        font-family: system-ui, -apple-system, sans-serif;
        font-size: 13px;
      }
      .admin-banner strong {
        color: #38bdf8;
      }
      .admin-banner code {
        background: rgba(255, 255, 255, 0.12);
        padding: 2px 6px;
        border-radius: 4px;
        font-size: 12px;
      }
    </style>
  </head>
  <body>
    <div class="admin-banner">
      <div>
        <strong>System Admin API Docs</strong> &mdash; Signed in as
        <span>${safeAdminName}</span> (Bearer JWT pre-authorized for this tab)
      </div>
      <div>Target API: <code>${safeApiUrl}</code></div>
    </div>
    <div id="swagger-ui"></div>
    <script
      src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.18.2/swagger-ui-bundle.js"
      integrity="sha384-NXtFPpN61oWCuN4D42K6Zd5Rt2+uxeIT36R7kpXBuY9tLnZorzrJ4ykpqwJfgjpZ"
      crossorigin="anonymous"
      referrerpolicy="no-referrer"
    ></script>
    <script>
      window.addEventListener("load", function () {
        const spec = ${safeSpecJson};
        const token = ${safeTokenJson};
        const ui = SwaggerUIBundle({
          spec: spec,
          dom_id: "#swagger-ui",
          deepLinking: true,
          persistAuthorization: false,
          presets: [SwaggerUIBundle.presets.apis],
          onComplete: function () {
            ui.preauthorizeApiKey("HTTPBearer", token);
          }
        });
      });
    </script>
  </body>
</html>`;
}

export async function openAdminApiDocs(currentUser: AuthUser): Promise<void> {
  const token = getAuthToken();
  if (!token) {
    throw new Error("No active auth token found. Please sign in again.");
  }

  const docWin = window.open("", "_blank");
  if (!docWin) {
    throw new Error(
      "Popup was blocked by your browser. Please allow popups for this site to open API Docs.",
    );
  }

  docWin.document.open();
  docWin.document.write(buildLoadingHtml());
  docWin.document.close();

  try {
    const rawSpec = await fetchAdminOpenApiSpec();
    const specWithServer: Record<string, unknown> = {
      ...rawSpec,
      servers: [
        {
          url: API_BASE_URL,
          description: "Roanoke GIS FastAPI Service",
        },
      ],
    };

    if (!docWin.closed) {
      docWin.document.open();
      docWin.document.write(
        buildSwaggerHtml(specWithServer, token, currentUser.full_name),
      );
      docWin.document.close();
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load OpenAPI spec.";
    if (!docWin.closed) {
      docWin.document.open();
      docWin.document.write(buildErrorHtml(message));
      docWin.document.close();
    }
    throw error;
  }
}
