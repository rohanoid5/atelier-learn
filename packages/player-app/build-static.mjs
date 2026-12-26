// Builds the static player template. A script rather than `VITE_APP_TARGET=… vite build`,
// because Windows shells do not support that syntax.
import { fileURLToPath } from "node:url";
import { build } from "vite";

process.env.VITE_APP_TARGET = "static-site";
process.chdir(fileURLToPath(new URL(".", import.meta.url)));

await build({
  build: {
    outDir: "../../src-tauri/resources/player-template",
    emptyOutDir: true,
  },
});
