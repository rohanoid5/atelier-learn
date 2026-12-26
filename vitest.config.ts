import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      {
        find: "@atelier/ui-primitives/styles",
        replacement: path.resolve(
          __dirname,
          "packages/ui-primitives/src/styles/primitives.css",
        ),
      },
      {
        find: /^@atelier\/ui-primitives$/,
        replacement: path.resolve(__dirname, "packages/ui-primitives/src/index.ts"),
      },
      {
        find: /^@atelier\/schema$/,
        replacement: path.resolve(__dirname, "packages/schema/src/index.ts"),
      },
      {
        find: "react",
        replacement: path.resolve(__dirname, "packages/player-app/node_modules/react"),
      },
      {
        find: "react-dom",
        replacement: path.resolve(
          __dirname,
          "packages/player-app/node_modules/react-dom",
        ),
      },
    ],
  },
  test: {
    environment: "jsdom",
    globals: true,
    env: { VITE_DEBUG_TOOLS: "true" },
    setupFiles: ["./vitest.setup.ts"],
    include: ["packages/**/*.test.{ts,tsx}", "scripts/**/*.test.ts"],
  },
});
