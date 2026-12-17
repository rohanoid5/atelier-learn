/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_TARGET?: "desktop" | "static-site";
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

