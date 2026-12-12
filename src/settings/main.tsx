import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { SettingsApp } from "#app/newtab/settings/SettingsApp";
import "#app/shared/styles.css";

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("Missing #root element");
// The settings window is a plain light surface, independent of the New Tab theme.
document.body.classList.add("settings-body");

createRoot(rootEl).render(
  <StrictMode>
    <SettingsApp />
  </StrictMode>,
);
