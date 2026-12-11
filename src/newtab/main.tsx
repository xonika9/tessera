import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "#app/newtab/App";
import "#app/shared/styles.css";

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("Missing #root element");

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
