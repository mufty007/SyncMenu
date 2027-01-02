import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import ErrorBoundary from "../../../src/components/ErrorBoundary";
import PosApp from "../../../src/pos/PosApp";
import "../../../src/index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <PosApp />
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>
);
