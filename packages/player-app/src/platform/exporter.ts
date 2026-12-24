import { invoke } from "@tauri-apps/api/core";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import type { DesignStudio } from "@atelier/schema";
import type { StaticCatalogCourse } from "../runtime/staticCatalog";
import type { TauriInvokeFn } from "./compiler";
import { isDesktopRuntime } from "./runtime";

export type DeployPreset = "github-pages" | "netlify" | "internal-wiki";

export interface ExportSiteOptions {
  courseSlugs: string[];
  outputDir: string;
  siteTitle: string;
  defaultStudio?: DesignStudio | null;
  sanitizePrivateUris: boolean;
  deployPreset?: DeployPreset;
}

export interface ExportReport {
  outputDir: string;
  siteTitle: string;
  defaultStudio?: DesignStudio;
  coursesExported: number;
  widgetsTranspiled: number;
  sanitizedUriCount: number;
  durationMs: number;
  catalogPath: string;
  indexPath: string;
  nojekyllPath: string;
  deployPreset?: DeployPreset;
  deployGuidePath?: string;
  courses: StaticCatalogCourse[];
}

export interface PreviewServerInfo {
  url: string;
  port: number;
  rootDir: string;
}

export interface ArchiveExportReport {
  slug: string;
  archivePath: string;
  hasRequest: boolean;
  hasManifest: boolean;
  hasBook?: boolean;
  chapterCount?: number;
  widgetCount: number;
  bytesWritten: number;
}

export interface ArchiveImportReport {
  status: "imported" | "conflict";
  slug: string;
  topic?: string;
  hasRequest: boolean;
  hasManifest: boolean;
  hasBook?: boolean;
  chapterCount?: number;
  widgetCount: number;
  installedPath: string;
}

export interface DesktopExporterAdapter {
  readonly supported: boolean;
  pickExportOutputFolder(): Promise<string | null>;
  pickAtelierArchiveForImport(): Promise<string | null>;
  pickAtelierArchiveSavePath(defaultSlug: string): Promise<string | null>;
  exportStaticSite(options: ExportSiteOptions): Promise<ExportReport>;
  startStaticPreview(rootDir: string): Promise<PreviewServerInfo>;
  stopStaticPreview(): Promise<boolean>;
  openStaticPreviewInBrowser(): Promise<string>;
  exportAtelierArchive(
    slug: string,
    outputPath: string,
  ): Promise<ArchiveExportReport>;
  importAtelierArchive(
    archivePath: string,
    overwrite: boolean,
  ): Promise<ArchiveImportReport>;
}

export class TauriDesktopExporterAdapter implements DesktopExporterAdapter {
  readonly supported = true;
  private readonly invokeFn: TauriInvokeFn;

  constructor(invokeFn: TauriInvokeFn = invoke) {
    this.invokeFn = invokeFn;
  }

  async pickExportOutputFolder(): Promise<string | null> {
    const selected = await openDialog({
      title: "Select Static Website Output Folder",
      directory: true,
      multiple: false,
    });
    return typeof selected === "string" ? selected : null;
  }

  async pickAtelierArchiveForImport(): Promise<string | null> {
    const selected = await openDialog({
      title: "Import .atelier Course Archive",
      directory: false,
      multiple: false,
      filters: [
        { name: "Atelier Course Archive", extensions: ["atelier", "zip"] },
      ],
    });
    return typeof selected === "string" ? selected : null;
  }

  async pickAtelierArchiveSavePath(
    defaultSlug: string,
  ): Promise<string | null> {
    const selected = await saveDialog({
      title: "Export .atelier Course Archive",
      defaultPath: `${defaultSlug}.atelier`,
      filters: [{ name: "Atelier Course Archive", extensions: ["atelier"] }],
    });
    return typeof selected === "string" ? selected : null;
  }

  exportStaticSite(options: ExportSiteOptions): Promise<ExportReport> {
    const payload: Record<string, unknown> = {
      courseSlugs: options.courseSlugs,
      outputDir: options.outputDir,
      siteTitle: options.siteTitle,
      defaultStudio: options.defaultStudio ?? null,
      sanitizePrivateUris: options.sanitizePrivateUris,
    };
    if (options.deployPreset !== undefined) {
      payload.deployPreset = options.deployPreset;
    }
    return this.invokeFn<ExportReport>("export_static_site", {
      options: payload,
    });
  }

  startStaticPreview(rootDir: string): Promise<PreviewServerInfo> {
    return this.invokeFn<PreviewServerInfo>("start_static_preview_server", {
      rootDir,
    });
  }

  stopStaticPreview(): Promise<boolean> {
    return this.invokeFn<boolean>("stop_static_preview_server");
  }

  openStaticPreviewInBrowser(): Promise<string> {
    return this.invokeFn<string>("open_static_preview_in_browser");
  }

  exportAtelierArchive(
    slug: string,
    outputPath: string,
  ): Promise<ArchiveExportReport> {
    return this.invokeFn<ArchiveExportReport>("export_atelier_archive", {
      slug,
      outputPath,
    });
  }

  importAtelierArchive(
    archivePath: string,
    overwrite: boolean,
  ): Promise<ArchiveImportReport> {
    return this.invokeFn<ArchiveImportReport>("import_atelier_archive", {
      archivePath,
      overwrite,
    });
  }
}

class UnsupportedExporterAdapter implements DesktopExporterAdapter {
  readonly supported = false;

  async pickExportOutputFolder(): Promise<string | null> {
    return null;
  }

  async pickAtelierArchiveForImport(): Promise<string | null> {
    return null;
  }

  async pickAtelierArchiveSavePath(): Promise<string | null> {
    return null;
  }

  async exportStaticSite(): Promise<ExportReport> {
    throw new Error(
      "Static website export requires the Atelier Learn Desktop Studio app.",
    );
  }

  async startStaticPreview(): Promise<PreviewServerInfo> {
    throw new Error(
      "Local static preview requires the Atelier Learn Desktop Studio app.",
    );
  }

  async stopStaticPreview(): Promise<boolean> {
    return false;
  }

  async openStaticPreviewInBrowser(): Promise<string> {
    throw new Error(
      "Browser preview launch requires the Atelier Learn Desktop Studio app.",
    );
  }

  async exportAtelierArchive(): Promise<ArchiveExportReport> {
    throw new Error(
      ".atelier archive export requires the Atelier Learn Desktop Studio app.",
    );
  }

  async importAtelierArchive(): Promise<ArchiveImportReport> {
    throw new Error(
      ".atelier archive import requires the Atelier Learn Desktop Studio app.",
    );
  }
}

const tauriExporter = new TauriDesktopExporterAdapter();
const unsupportedExporter = new UnsupportedExporterAdapter();
let overrideExporter: DesktopExporterAdapter | null = null;

export function setDesktopExporterAdapterForTest(
  adapter: DesktopExporterAdapter | null,
): void {
  overrideExporter = adapter;
}

export function getDesktopExporterAdapter(): DesktopExporterAdapter {
  if (overrideExporter) {
    return overrideExporter;
  }
  return isDesktopRuntime() ? tauriExporter : unsupportedExporter;
}
