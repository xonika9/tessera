import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { PopupApp } from "#app/popup/App";
import "#app/shared/styles.css";

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("Missing #root element");

createRoot(rootEl).render(
  <StrictMode>
    <PopupApp />
  </StrictMode>,
);
