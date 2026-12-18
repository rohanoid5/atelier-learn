export const SHARED_WIDGET_IMPORTS = [
  "react",
  "react/jsx-runtime",
  "@atelier/ui-primitives",
] as const;

export type SharedWidgetImportSpecifier = (typeof SHARED_WIDGET_IMPORTS)[number];

export interface SharedImportMap {
  imports: Record<SharedWidgetImportSpecifier, string>;
}

export const SHARED_CHUNK_FILENAMES = {
  "vendor-react": "assets/vendor-react.esm.js",
  "vendor-react-jsx-runtime": "assets/vendor-react-jsx-runtime.esm.js",
  "ui-primitives": "assets/ui-primitives.esm.js",
} as const;

export type SharedChunkName = keyof typeof SHARED_CHUNK_FILENAMES;

export function isSharedChunkName(name: string): name is SharedChunkName {
  return name in SHARED_CHUNK_FILENAMES;
}

/**
 * Builds the browser `<script type="importmap">` payload for external transpiled
 * widget `.js` modules so they bind to the exact live React 19 singleton and
 * `@atelier/ui-primitives` theme context.
 */
export function buildSharedImportMap(options: {
  mode: "serve" | "build";
  base?: string;
}): SharedImportMap {
  if (options.mode === "serve") {
    return {
      imports: {
        react: "/src/runtime/shared/vendor-react.ts",
        "react/jsx-runtime": "/src/runtime/shared/vendor-react-jsx-runtime.ts",
        "@atelier/ui-primitives": "/src/runtime/shared/ui-primitives.ts",
      },
    };
  }

  const normalizedBase = options.base ?? "./";
  const prefix = normalizedBase.endsWith("/")
    ? normalizedBase
    : `${normalizedBase}/`;

  return {
    imports: {
      react: `${prefix}${SHARED_CHUNK_FILENAMES["vendor-react"]}`,
      "react/jsx-runtime": `${prefix}${SHARED_CHUNK_FILENAMES["vendor-react-jsx-runtime"]}`,
      "@atelier/ui-primitives": `${prefix}${SHARED_CHUNK_FILENAMES["ui-primitives"]}`,
    },
  };
}
