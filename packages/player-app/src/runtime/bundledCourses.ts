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

const rawBookModules = import.meta.glob<unknown>(
  "../../../../courses/*/book.json",
  { eager: true, import: "default" },
);

const rawChapterModules = import.meta.glob<unknown>(
  "../../../../courses/*/chapters/*/manifest.json",
  { import: "default" },
);

const rawChapterWidgetModules = import.meta.glob<Record<string, unknown>>([
  "../../../../courses/*/chapters/*/widgets/*.tsx",
  "../../../../courses/*/chapters/*/widgets/index.ts",
]);

export const bundledRegistrySource: CourseRegistrySource = {
  manifests: rawManifestModules,
  books: rawBookModules,
  chapters: rawChapterModules,
  widgets: {
    ...rawWidgetIndexModules,
    ...rawWidgetModules,
    ...rawChapterWidgetModules,
  },
};
