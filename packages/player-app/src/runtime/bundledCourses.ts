import type { CourseRegistrySource } from "./courseRegistry";

const rawManifestModules = import.meta.glob<unknown>(
  "../../../../courses/*/manifest.json",
  { eager: true, import: "default" },
);

const rawWidgetModules = import.meta.glob<Record<string, unknown>>(
  "../../../../courses/*/widgets/*.tsx",
);

const rawWidgetIndexModules = import.meta.glob<Record<string, unknown>>(
  "../../../../courses/*/widgets/index.ts",
);

export const bundledRegistrySource: CourseRegistrySource = {
  manifests: rawManifestModules,
  widgets: {
    ...rawWidgetIndexModules,
    ...rawWidgetModules,
  },
};
