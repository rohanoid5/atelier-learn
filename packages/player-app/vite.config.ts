import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { courseBridgePlugin } from "./src/server/courseBridge";

export default defineConfig({
  plugins: [react(), courseBridgePlugin(path.resolve(__dirname, "../../courses"))],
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
    strictPort: false,
    fs: {
      allow: [path.resolve(__dirname, "../..")],
    },
  },
});
