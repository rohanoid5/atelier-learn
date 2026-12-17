import React from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import "@atelier/ui-primitives/styles";
import "./styles/app.css";
import "./styles/intake.css";
import "./styles/course.css";
import { App } from "./App";

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root element #root not found");
}

createRoot(rootEl).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
