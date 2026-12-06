import { QueryClient } from "@tanstack/react-query";

// Strict $0 / Neon scale-to-zero defaults: never poll or refetch on tab focus.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchInterval: false,
      retry: 1,
    },
  },
});
