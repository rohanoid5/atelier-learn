import React from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import "@atelier/ui-primitives/styles";
import "./styles/app.css";
import "./styles/intake.css";
import "./styles/course.css";
import "./styles/onboarding.css";
import { App } from "./App";
import { PREVIEW_FRAME_PATH } from "./pages/new/PreviewFramePage";
import { initializeApp } from "./platform/bootstrap";
import { getCurrentLocation } from "./platform/router";

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root element #root not found");
}

async function start(container: HTMLElement): Promise<void> {
  // The embedded preview frame shows sample content only, so it needs no profile or flags.
  const { pathname } = getCurrentLocation();
  if (pathname !== PREVIEW_FRAME_PATH) {
    const { firstRoute } = await initializeApp();
    if (firstRoute && pathname === "/") window.history.replaceState(null, "", firstRoute);
  }
  createRoot(container).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}

void start(rootEl);
