import { useState, type FormEvent } from "react";
import {
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  MapPin,
  Moon,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { loginWithPassword } from "../api/auth";
import type { ApiHealthState, LoginResponse } from "../types/admin";
import { ApiHealthPill } from "./ApiHealthPill";

interface DemoAccount {
  name: string;
  role: string;
  email: string;
}

const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    name: "Alex Morgan",
    role: "System Administrator",
    email: "alex.morgan@roanoke-gis.demo",
  },
  {
    name: "Jordan Lee",
    role: "GIS Supervisor",
    email: "jordan.lee@roanoke-gis.demo",
  },
  {
    name: "Taylor Brooks",
    role: "Field Inspector",
    email: "taylor.brooks@roanoke-gis.demo",
  },
  {
    name: "Casey Park",
    role: "Read-Only Viewer",
    email: "casey.park@roanoke-gis.demo",
  },
];

interface LoginScreenProps {
  health: ApiHealthState;
  onRetryHealth: () => void;
  onSuccess: (response: LoginResponse) => void;
  theme: "dark" | "light";
  onToggleTheme: () => void;
}

export function LoginScreen({
  health,
  onRetryHealth,
  onSuccess,
  theme,
  onToggleTheme,
}: LoginScreenProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const demoLoginEnabled = import.meta.env.VITE_ENABLE_DEMO_LOGIN === "true";
  const demoPassword = import.meta.env.VITE_DEMO_PASSWORD ?? "";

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
    <div className="flex min-h-screen flex-col justify-center bg-[var(--ui-canvas)] px-4 py-10 sm:px-6">
      <div className="mx-auto w-full max-w-md space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[var(--ui-accent)] text-white">
              <MapPin className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-[var(--ui-ink)]">
                Roanoke GIS
              </h1>
              <p className="text-xs text-[var(--ui-ink-muted)]">
                Asset &amp; Permitting Console
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <ApiHealthPill health={health} onRetry={onRetryHealth} compact />
            <button
              type="button"
              onClick={onToggleTheme}
              title={
                theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
              }
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--ui-ink-secondary)] hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-ink)]"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        <div className="ui-card p-6">
          <div className="mb-5 flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--ui-surface-sunken)] text-[var(--ui-ink-secondary)]">
              <Lock className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[var(--ui-ink)]">
                Sign in to continue
              </h2>
              <p className="text-xs text-[var(--ui-ink-muted)]">
                API endpoints require an authenticated session token.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="rounded-md bg-[var(--ui-danger-soft)] px-3 py-2 text-sm text-[var(--ui-danger)]">
                {error}
              </div>
            )}

            <div>
              <label
                htmlFor="login-email"
                className="mb-1 block text-xs font-medium text-[var(--ui-ink-secondary)]"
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
                className="w-full rounded-md border px-3 py-2 text-sm"
                required
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1 block text-xs font-medium text-[var(--ui-ink-secondary)]"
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
                  className="w-full rounded-md border py-2 pr-10 pl-3 text-sm"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute top-2 right-2.5 rounded p-0.5 text-[var(--ui-ink-muted)] hover:text-[var(--ui-ink)]"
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
              className="ui-btn-primary w-full px-4 py-2.5 text-sm"
            >
              <KeyRound className="h-4 w-4" />
              {submitting
                ? "Signing in (waking API if idle)..."
                : "Sign In"}
            </button>

            {health.status === "checking" && (
              <p className="text-center text-xs text-[var(--ui-ink-muted)]">
                Free Render backend spins down after 15 minutes idle and may take
                30–50s on the first request.
              </p>
            )}
          </form>
        </div>

        {demoLoginEnabled && (
          <div className="ui-card p-5">
            <div className="mb-3 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--ui-accent-text)]" />
              <h3 className="text-xs font-semibold tracking-wide text-[var(--ui-ink-secondary)] uppercase">
                Quick-Fill Demo Accounts
              </h3>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {DEMO_ACCOUNTS.map((account) => (
                <button
                  key={account.email}
                  type="button"
                  onClick={() => handleQuickFill(account)}
                  className="rounded-md bg-[var(--ui-surface-alt)] p-2.5 text-left transition hover:bg-[var(--ui-surface-hover)]"
                >
                  <div className="text-xs font-semibold text-[var(--ui-ink)]">
                    {account.name}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--ui-ink-muted)]">
                    {account.role}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
