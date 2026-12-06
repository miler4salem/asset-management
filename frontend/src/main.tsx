import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import { AuthDomainProvider } from "./contexts/AuthDomainContext";
import { queryClient } from "./lib/queryClient";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthDomainProvider>
          <App />
        </AuthDomainProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
