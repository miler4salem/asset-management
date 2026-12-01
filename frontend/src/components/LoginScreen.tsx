import { useState, type FormEvent } from "react";
import {
  Activity,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  MapPin,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { loginWithPassword } from "../api/auth";
import type { ApiHealthState, LoginResponse } from "../types/admin";

interface DemoAccount {
  name: string;
  role: string;
  email: string;
  badgeClass: string;
}

const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    name: "Alex Morgan",
    role: "System Administrator",
    email: "alex.morgan@roanoke-gis.demo",
    badgeClass: "border-slate-300 bg-slate-100 text-slate-800",
  },
  {
    name: "Jordan Lee",
    role: "GIS Supervisor",
    email: "jordan.lee@roanoke-gis.demo",
    badgeClass: "border-sky-200 bg-sky-50 text-sky-800",
  },
  {
    name: "Taylor Brooks",
    role: "Field Inspector",
    email: "taylor.brooks@roanoke-gis.demo",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
  },
  {
    name: "Casey Park",
    role: "Read-Only Viewer",
    email: "casey.park@roanoke-gis.demo",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
];

interface LoginScreenProps {
  health: ApiHealthState;
  onRetryHealth: () => void;
  onSuccess: (response: LoginResponse) => void;
}

export function LoginScreen({
  health,
  onRetryHealth,
  onSuccess,
}: LoginScreenProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const demoLoginEnabled = import.meta.env.VITE_ENABLE_DEMO_LOGIN === "true";
  const demoPassword = import.meta.env.VITE_DEMO_PASSWORD ?? "";

  const statusStyles = {
    checking: {
      dot: "bg-amber-400 animate-pulse",
      badge: "border-amber-200 bg-amber-50 text-amber-800",
      label: "Waking API...",
    },
    online: {
      dot: "bg-emerald-500",
      badge: "border-emerald-200 bg-emerald-50 text-emerald-800",
      label: "API Online",
    },
    offline: {
      dot: "bg-rose-500",
      badge: "border-rose-200 bg-rose-50 text-rose-800",
      label: "API Offline",
    },
  }[health.status];

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError("Please enter your email and password.");
      return;
    }

    setSubmitting(true);
    try {
      const result = await loginWithPassword(email, password);
      onSuccess(result);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to sign in. Please retry.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickFill = (account: DemoAccount) => {
    setEmail(account.email);
    if (demoPassword) {
      setPassword(demoPassword);
    }
    setError(null);
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-10 sm:px-6">
      <div className="mx-auto w-full max-w-md space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm">
              <MapPin className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-slate-900">
                Roanoke GIS Asset Manager
              </h1>
              <p className="text-xs text-slate-500">
                Municipal PostGIS &amp; Operations Console
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onRetryHealth}
            title={
              health.error
                ? `${health.error} — Click to retry /health`
                : "Click to re-check Render /health"
            }
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition hover:opacity-90 ${statusStyles.badge}`}
          >
            <span className={`h-2 w-2 rounded-full ${statusStyles.dot}`} />
            <span>{statusStyles.label}</span>
            {health.status === "checking" ? (
              <Activity className="h-3 w-3" />
            ) : (
              <RefreshCw className="h-3 w-3 opacity-75" />
            )}
          </button>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-5 flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <Lock className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Sign in to continue
              </h2>
              <p className="text-xs text-slate-500">
                API endpoints require an authenticated session token.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                {error}
              </div>
            )}

            <div>
              <label
                htmlFor="login-email"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Email Address
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@roanoke-gis.demo"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                required
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-lg border border-slate-300 py-2 pr-10 pl-3 text-sm focus:border-slate-900 focus:outline-none"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute top-2 right-2.5 rounded p-0.5 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-60"
            >
              <KeyRound className="h-4 w-4" />
              {submitting
                ? "Signing in (waking API if idle)..."
                : "Sign In"}
            </button>

            {health.status === "checking" && (
              <p className="text-center text-xs text-slate-500">
                Free Render backend spins down after 15 minutes idle and may take
                30–50s on the first request.
              </p>
            )}
          </form>
        </div>

        {demoLoginEnabled && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-3 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-sky-600" />
              <h3 className="text-xs font-semibold tracking-wide text-slate-700 uppercase">
                Quick-Fill Demo Accounts
              </h3>
            </div>
            <p className="mb-3 text-xs text-slate-500">
              Click any role below to fill credentials, then click Sign In to
              test server-side RBAC.
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {DEMO_ACCOUNTS.map((account) => (
                <button
                  key={account.email}
                  type="button"
                  onClick={() => handleQuickFill(account)}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-left transition hover:border-slate-300 hover:bg-slate-100"
                >
                  <div className="text-xs font-semibold text-slate-900">
                    {account.name}
                  </div>
                  <span
                    className={`mt-1 inline-flex rounded border px-1.5 py-0.5 text-[10px] font-medium ${account.badgeClass}`}
                  >
                    {account.role}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
