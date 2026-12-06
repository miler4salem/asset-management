import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { fetchCurrentUser } from "../api/auth";
import {
  checkApiHealth,
  clearActiveDomainId,
  clearAuthToken,
  getActiveDomainId,
  getAuthToken,
  setActiveDomainId,
  setAuthToken,
  setUnauthorizedHandler,
} from "../api/client";
import type { ToastMessage } from "../components/ToastBanner";
import type {
  ApiHealthState,
  AuthUser,
  LoginResponse,
  UserDomain,
} from "../types/admin";

interface AuthDomainContextValue {
  authUser: AuthUser | null;
  checkingSession: boolean;
  activeDomainId: string | null;
  activeDomain: UserDomain | null;
  health: ApiHealthState;
  theme: "dark" | "light";
  toast: ToastMessage | null;
  toggleTheme: () => void;
  notify: (kind: "success" | "error", text: string) => void;
  dismissToast: () => void;
  runHealthCheck: () => Promise<void>;
  handleLoginSuccess: (response: LoginResponse) => void;
  handleSignOut: () => void;
  refreshCurrentUser: () => Promise<void>;
  switchDomain: (domainId: string) => void;
}

const AuthDomainContext = createContext<AuthDomainContextValue | null>(null);

function resolveInitialDomain(user: AuthUser): string | null {
  const stored = getActiveDomainId();
  if (stored && user.domains.some((d) => d.id === stored)) {
    return stored;
  }
  return (
    user.active_domain_id ??
    user.default_domain_id ??
    user.domains[0]?.id ??
    null
  );
}

export function AuthDomainProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();

  const [theme, setTheme] = useState<"dark" | "light">(() => {
    try {
      return window.localStorage.getItem("roanoke_gis_theme_v1") === "light"
        ? "light"
        : "dark";
    } catch {
      return "dark";
    }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem("roanoke_gis_theme_v1", theme);
    } catch {
      // Ignore storage quota restrictions
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  }, []);

  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [checkingSession, setCheckingSession] = useState<boolean>(() =>
    Boolean(getAuthToken()),
  );
  const [activeDomainIdState, setActiveDomainIdState] = useState<string | null>(
    () => getActiveDomainId(),
  );
  const [health, setHealth] = useState<ApiHealthState>({ status: "checking" });
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const notify = useCallback((kind: "success" | "error", text: string) => {
    setToast({ id: Date.now(), kind, text });
  }, []);

  const dismissToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const clearSessionState = useCallback(() => {
    clearAuthToken();
    setAuthUser(null);
    setActiveDomainIdState(null);
    clearActiveDomainId();
    qc.clear();
  }, [qc]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearSessionState();
      notify("error", "Session expired. Please sign in again.");
    });
    return () => setUnauthorizedHandler(null);
  }, [clearSessionState, notify]);

  const runHealthCheck = useCallback(async () => {
    setHealth({ status: "checking" });
    try {
      const res = await checkApiHealth();
      setHealth({
        status: "online",
        databaseConfigured: res.database_configured,
        checkedAt: new Date().toISOString(),
      });
    } catch (error) {
      setHealth({
        status: "offline",
        checkedAt: new Date().toISOString(),
        error: error instanceof Error ? error.message : "Health check failed",
      });
    }
  }, []);

  const applyAuthenticatedUser = useCallback((user: AuthUser) => {
    const resolvedDomainId = resolveInitialDomain(user);
    if (resolvedDomainId) {
      setActiveDomainId(resolvedDomainId);
      setActiveDomainIdState(resolvedDomainId);
    } else {
      clearActiveDomainId();
      setActiveDomainIdState(null);
    }
    setAuthUser(user);
  }, []);

  useEffect(() => {
    void runHealthCheck();

    const token = getAuthToken();
    if (!token) {
      setCheckingSession(false);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const me = await fetchCurrentUser();
        if (!cancelled) {
          applyAuthenticatedUser(me);
        }
      } catch {
        if (!cancelled) {
          clearSessionState();
        }
      } finally {
        if (!cancelled) {
          setCheckingSession(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [runHealthCheck, applyAuthenticatedUser, clearSessionState]);

  const handleLoginSuccess = useCallback(
    (response: LoginResponse) => {
      setAuthToken(response.access_token);
      qc.clear();
      applyAuthenticatedUser(response.user);
      notify("success", `Signed in as ${response.user.full_name}.`);
    },
    [applyAuthenticatedUser, notify, qc],
  );

  const handleSignOut = useCallback(() => {
    clearSessionState();
    notify("success", "Signed out.");
  }, [clearSessionState, notify]);

  const refreshCurrentUser = useCallback(async () => {
    try {
      const me = await fetchCurrentUser();
      setAuthUser(me);
    } catch {
      // Non-fatal
    }
  }, []);

  const switchDomain = useCallback(
    (domainId: string) => {
      if (!authUser || domainId === activeDomainIdState) return;
      const target = authUser.domains.find((d) => d.id === domainId);
      setActiveDomainId(domainId);
      setActiveDomainIdState(domainId);
      // Clear cached domain-scoped queries so active views refetch cleanly under new RLS
      void qc.invalidateQueries();
      if (target) {
        notify("success", `Switched department to ${target.name}.`);
      }
    },
    [activeDomainIdState, authUser, notify, qc],
  );

  const activeDomain = useMemo(() => {
    if (!authUser) return null;
    return (
      authUser.domains.find((d) => d.id === activeDomainIdState) ??
      authUser.active_domain ??
      authUser.domains[0] ??
      null
    );
  }, [authUser, activeDomainIdState]);

  const value = useMemo<AuthDomainContextValue>(
    () => ({
      authUser,
      checkingSession,
      activeDomainId: activeDomain?.id ?? activeDomainIdState,
      activeDomain,
      health,
      theme,
      toast,
      toggleTheme,
      notify,
      dismissToast,
      runHealthCheck,
      handleLoginSuccess,
      handleSignOut,
      refreshCurrentUser,
      switchDomain,
    }),
    [
      authUser,
      checkingSession,
      activeDomain,
      activeDomainIdState,
      health,
      theme,
      toast,
      toggleTheme,
      notify,
      dismissToast,
      runHealthCheck,
      handleLoginSuccess,
      handleSignOut,
      refreshCurrentUser,
      switchDomain,
    ],
  );

  return (
    <AuthDomainContext.Provider value={value}>
      {children}
    </AuthDomainContext.Provider>
  );
}

export function useAuthDomain(): AuthDomainContextValue {
  const ctx = useContext(AuthDomainContext);
  if (!ctx) {
    throw new Error("useAuthDomain must be used within AuthDomainProvider");
  }
  return ctx;
}
