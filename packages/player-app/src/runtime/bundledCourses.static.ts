import type { CourseRegistrySource } from "./courseRegistry";

/**
 * Static player-template builds never embed repository seed courses or widgets;
 * exported courses are discovered dynamically at runtime from ./courses/catalog.json.
 */
export const bundledRegistrySource: CourseRegistrySource = {
  manifests: {},
  widgets: {},
};
