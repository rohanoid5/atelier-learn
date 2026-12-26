/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_TARGET?: "desktop" | "static-site";
  readonly VITE_DEBUG_TOOLS?: "true" | "false";
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

