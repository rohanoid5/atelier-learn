import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { courseBridgePlugin } from "./src/server/courseBridge";

const appTarget =
  process.env.VITE_APP_TARGET === "static-site" ? "static-site" : "desktop";
const isStaticSite = appTarget === "static-site";
const tauriDevHost = process.env.TAURI_DEV_HOST;

export default defineConfig({
  base: isStaticSite ? "./" : "/",
  clearScreen: false,
  envPrefix: ["VITE_", "TAURI_ENV_"],
  plugins: [
    react(),
    ...(isStaticSite
      ? []
      : [courseBridgePlugin(path.resolve(__dirname, "../../courses"))]),
  ],
  resolve: {
    alias: [
      {
        find: "@atelier/ui-primitives/styles",
        replacement: path.resolve(
          __dirname,
          "../ui-primitives/src/styles/primitives.css",
        ),
      },
      {
        find: /^@atelier\/ui-primitives$/,
        replacement: path.resolve(__dirname, "../ui-primitives/src/index.ts"),
      },
      {
        find: /^@atelier\/schema$/,
        replacement: path.resolve(__dirname, "../schema/src/index.ts"),
      },
    ],
  },
  server: {
    port: 5173,
    strictPort: true,
    host: tauriDevHost || false,
    hmr: tauriDevHost
      ? {
          protocol: "ws",
          host: tauriDevHost,
          port: 5174,
        }
      : undefined,
    fs: {
      allow: [path.resolve(__dirname, "../..")],
    },
  },
});
