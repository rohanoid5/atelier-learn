import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import {
  buildSharedImportMap,
  isSharedChunkName,
  SHARED_CHUNK_FILENAMES,
} from "./src/runtime/shared/importMap";
import { courseBridgePlugin } from "./src/server/courseBridge";

const appTarget =
  process.env.VITE_APP_TARGET === "static-site" ? "static-site" : "desktop";
const isStaticSite = appTarget === "static-site";
const base = isStaticSite ? "./" : "/";
const tauriDevHost = process.env.TAURI_DEV_HOST;

/** The dev server and `tauri build --debug`. Release and static-site bundles leave the tools out. */
function hasDebugTools(command: "serve" | "build"): boolean {
  if (isStaticSite) return false;
  return command === "serve" || process.env.TAURI_ENV_DEBUG === "true";
}

function atelierSharedImportMapPlugin(assetBase: string): Plugin {
  let command: "serve" | "build" = "serve";
  return {
    name: "atelier-shared-importmap",
    configResolved(config) {
      command = config.command;
    },
    transformIndexHtml: {
      order: "post",
      handler() {
        const importMap = buildSharedImportMap({
          mode: command,
          base: assetBase,
        });
        return [
          {
            tag: "script",
            attrs: { type: "importmap" },
            children: `\n${JSON.stringify(importMap, null, 2)}\n    `,
            injectTo: "head-prepend",
          },
        ];
      },
    },
  };
}

export default defineConfig(({ command }) => ({
  base,
  define: {
    "import.meta.env.VITE_DEBUG_TOOLS": JSON.stringify(String(hasDebugTools(command))),
  },
  clearScreen: false,
  envPrefix: ["VITE_", "TAURI_ENV_"],
  plugins: [
    react(),
    atelierSharedImportMapPlugin(base),
    ...(isStaticSite
      ? []
      : [courseBridgePlugin(path.resolve(__dirname, "../../courses"))]),
  ],
  build: {
    rollupOptions: {
      preserveEntrySignatures: "exports-only",
      input: {
        index: path.resolve(__dirname, "index.html"),
        "vendor-react": path.resolve(
          __dirname,
          "src/runtime/shared/vendor-react.ts",
        ),
        "vendor-react-jsx-runtime": path.resolve(
          __dirname,
          "src/runtime/shared/vendor-react-jsx-runtime.ts",
        ),
        "ui-primitives": path.resolve(
          __dirname,
          "src/runtime/shared/ui-primitives.ts",
        ),
      },
      output: {
        entryFileNames(chunkInfo) {
          if (isSharedChunkName(chunkInfo.name)) {
            return SHARED_CHUNK_FILENAMES[chunkInfo.name];
          }
          return "assets/[name]-[hash].js";
        },
      },
    },
  },
  resolve: {
    alias: [
      ...(isStaticSite
        ? [
            {
              find: /^\.\/bundledCourses$/,
              replacement: path.resolve(
                __dirname,
                "src/runtime/bundledCourses.static.ts",
              ),
            },
          ]
        : []),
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
}));
