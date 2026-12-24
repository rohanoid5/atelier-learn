import React, { useEffect, useMemo, useState } from "react";
import type { DesignStudio } from "@atelier/schema";
import { STUDIO_META } from "../../intake/studios";
import {
  getDesktopExporterAdapter,
  type DeployPreset,
  type ExportReport,
  type PreviewServerInfo,
} from "../../platform";

const DEPLOY_PRESET_OPTIONS: ReadonlyArray<{
  id: DeployPreset;
  label: string;
  hint: string;
}> = [
  {
    id: "github-pages",
    label: "GitHub Pages",
    hint: "Writes .nojekyll + DEPLOY.md for gh-pages or /docs branch hosting.",
  },
  {
    id: "netlify",
    label: "Netlify",
    hint: "Writes _redirects + _headers (no-store manifests) + DEPLOY.md for Netlify Drop / CLI.",
  },
  {
    id: "internal-wiki",
    label: "Internal Wiki / S3 / Nginx",
    hint: "Subpath-safe relative ESM bundle + DEPLOY.md for internal static buckets.",
  },
];

export interface ExportableCourseOption {
  slug: string;
  topic?: string;
  preferredStudio?: string;
  hasBook?: boolean;
}

export function ExportStaticSiteModal({
  open,
  onClose,
  courses,
  initialSelectedSlugs,
}: {
  open: boolean;
  onClose: () => void;
  courses: ExportableCourseOption[];
  initialSelectedSlugs?: string[];
}) {
  const [selectedSlugs, setSelectedSlugs] = useState<string[]>([]);
  const [siteTitle, setSiteTitle] = useState("");
  const [titleManuallyEdited, setTitleManuallyEdited] = useState(false);
  const [defaultStudio, setDefaultStudio] = useState<"" | DesignStudio>("");
  const [deployPreset, setDeployPreset] =
    useState<DeployPreset>("github-pages");
  const [sanitizePrivateUris, setSanitizePrivateUris] = useState(true);
  const [outputDir, setOutputDir] = useState("");
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ExportReport | null>(null);
  const [previewInfo, setPreviewInfo] = useState<PreviewServerInfo | null>(
    null,
  );
  const [previewBusy, setPreviewBusy] = useState(false);

  const courseBySlug = useMemo(
    () => new Map(courses.map((c) => [c.slug, c])),
    [courses],
  );

  useEffect(() => {
    if (!open) return;
    const validInitial = (initialSelectedSlugs ?? []).filter((s) =>
      courseBySlug.has(s),
    );
    const nextSlugs =
      validInitial.length > 0 ? validInitial : courses.map((c) => c.slug);
    setSelectedSlugs(nextSlugs);
    setTitleManuallyEdited(false);
    setError(null);
    setReport(null);
    setPreviewInfo(null);
    if (nextSlugs.length === 1 && nextSlugs[0]) {
      const only = courseBySlug.get(nextSlugs[0]);
      setSiteTitle(only?.topic || only?.slug || "Atelier Course");
    } else {
      setSiteTitle("Atelier Learn Academy");
    }
  }, [courseBySlug, courses, initialSelectedSlugs, open]);

  useEffect(() => {
    if (!open || titleManuallyEdited) return;
    if (selectedSlugs.length === 1 && selectedSlugs[0]) {
      const only = courseBySlug.get(selectedSlugs[0]);
      setSiteTitle(only?.topic || only?.slug || "Atelier Course");
    } else if (selectedSlugs.length > 1) {
      setSiteTitle("Atelier Learn Academy");
    }
  }, [courseBySlug, open, selectedSlugs, titleManuallyEdited]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  const toggleSlug = (slug: string) => {
    setSelectedSlugs((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug],
    );
  };

  const handlePickFolder = async () => {
    setError(null);
    try {
      const picked =
        await getDesktopExporterAdapter().pickExportOutputFolder();
      if (picked) {
        setOutputDir(picked);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to open native folder picker.",
      );
    }
  };

  const handleExport = async (event: React.FormEvent) => {
    event.preventDefault();
    if (selectedSlugs.length === 0) {
      setError("Select at least one compiled course to export.");
      return;
    }
    if (!outputDir.trim()) {
      setError("Choose an output folder before exporting.");
      return;
    }
    setExporting(true);
    setError(null);
    try {
      const res = await getDesktopExporterAdapter().exportStaticSite({
        courseSlugs: selectedSlugs,
        outputDir: outputDir.trim(),
        siteTitle: siteTitle.trim() || "Atelier Learn Academy",
        defaultStudio: defaultStudio || null,
        sanitizePrivateUris,
        deployPreset,
      });
      setReport(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  const handleStartPreview = async () => {
    if (!report) return;
    setPreviewBusy(true);
    setError(null);
    try {
      const exporter = getDesktopExporterAdapter();
      const info = await exporter.startStaticPreview(report.outputDir);
      setPreviewInfo(info);
      await exporter.openStaticPreviewInBrowser().catch(() => {
        // Still show localhost URL even if OS browser launch is unavailable.
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPreviewBusy(false);
    }
  };

  const handleStopPreview = async () => {
    setPreviewBusy(true);
    try {
      await getDesktopExporterAdapter().stopStaticPreview();
      setPreviewInfo(null);
    } finally {
      setPreviewBusy(false);
    }
  };

  const exportModeHint =
    selectedSlugs.length === 0
      ? "Select 1 or more compiled courses."
      : selectedSlugs.length === 1
        ? `Standalone tutorial — boots directly into /#/course/${selectedSlugs[0]} with 3-Studio switcher intact.`
        : `Multi-course Academy Portal (${selectedSlugs.length} courses) — boots into searchable catalog with visitor IndexedDB progress badges.`;

  return (
    <div
      className="al-drawer-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className="al-drawer al-export-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-static-site-title"
        data-testid="export-static-site-modal"
      >
        <div className="al-drawer__head">
          <div>
            <span className="al-intake__kicker">
              RUST STATIC SITE GENERATOR · ZERO NODE.JS
            </span>
            <h2 id="export-static-site-title" className="al-drawer__title">
              Export Static Website
            </h2>
          </div>
          <button
            type="button"
            className="al-intake-btn"
            data-variant="ghost"
            onClick={onClose}
          >
            Close
          </button>
        </div>

        <form className="al-drawer__form" onSubmit={handleExport}>
          <div className="al-drawer__panel">
            <div className="al-drawer__status-row">
              <span className="al-intake-label">
                Compiled courses ({String(selectedSlugs.length).padStart(2, "0")}/
                {String(courses.length).padStart(2, "0")})
              </span>
              <div className="al-drawer__model-actions">
                <button
                  type="button"
                  className="al-intake-btn"
                  data-variant="ghost"
                  onClick={() => setSelectedSlugs(courses.map((c) => c.slug))}
                >
                  Select all
                </button>
                <button
                  type="button"
                  className="al-intake-btn"
                  data-variant="ghost"
                  onClick={() => setSelectedSlugs([])}
                >
                  Clear
                </button>
              </div>
            </div>

            {courses.length === 0 ? (
              <p className="al-intake-hint">
                No compiled courses found. Compile at least one course before exporting.
              </p>
            ) : (
              <ul className="al-export-list">
                {courses.map((course) => {
                  const checked = selectedSlugs.includes(course.slug);
                  const studioLabel =
                    course.preferredStudio && course.preferredStudio in STUDIO_META
                      ? STUDIO_META[
                          course.preferredStudio as keyof typeof STUDIO_META
                        ].label
                      : "Editorial Lab";
                  return (
                    <li key={course.slug} className="al-export-list__item">
                      <label className="al-export-list__label">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSlug(course.slug)}
                        />
                        <span className="al-export-list__text">
                          <span className="al-export-list__topic">
                            {course.topic ?? course.slug}
                          </span>
                          <span className="al-export-list__meta">
                            {course.hasBook ? "Book · " : ""}
                            {course.slug} · {studioLabel}
                          </span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}

            <p className="al-intake-hint" data-testid="export-mode-hint">
              {exportModeHint}
            </p>
          </div>

          <div className="al-intake-field">
            <label htmlFor="export-site-title" className="al-intake-label">
              Site title
            </label>
            <input
              id="export-site-title"
              type="text"
              className="al-intake-input"
              value={siteTitle}
              placeholder="Atelier Learn Academy"
              onChange={(e) => {
                setTitleManuallyEdited(true);
                setSiteTitle(e.target.value);
              }}
            />
          </div>

          <div className="al-intake-field">
            <label htmlFor="export-default-studio" className="al-intake-label">
              Default studio
            </label>
            <select
              id="export-default-studio"
              className="al-intake-input"
              value={defaultStudio}
              onChange={(e) =>
                setDefaultStudio(e.target.value as "" | DesignStudio)
              }
            >
              <option value="">Auto (course preferredStudio)</option>
              <option value="editorial">Editorial Lab</option>
              <option value="instrument">Precision Instrument</option>
              <option value="spatial">Spatial Studio</option>
            </select>
          </div>

          <div className="al-intake-field">
            <label htmlFor="export-deploy-preset" className="al-intake-label">
              Deployment target preset
            </label>
            <select
              id="export-deploy-preset"
              className="al-intake-input"
              value={deployPreset}
              onChange={(e) => setDeployPreset(e.target.value as DeployPreset)}
            >
              {DEPLOY_PRESET_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="al-intake-hint">
              {DEPLOY_PRESET_OPTIONS.find((o) => o.id === deployPreset)?.hint}
            </p>
          </div>

          <div className="al-drawer__panel">
            <label className="al-export-checkbox">
              <input
                type="checkbox"
                checked={sanitizePrivateUris}
                onChange={(e) => setSanitizePrivateUris(e.target.checked)}
              />
              <span>
                <strong>Strip internal Slack/Jira URLs</strong>
                <span className="al-intake-hint">
                  Removes private Slack, Jira, Confluence, and Google Doc URIs from
                  manifest citations while keeping source titles, timestamps, and
                  conflictNote lessons intact.
                </span>
              </span>
            </label>
          </div>

          <div className="al-intake-field">
            <label htmlFor="export-output-dir" className="al-intake-label">
              Output folder
            </label>
            <div className="al-export-folder-row">
              <input
                id="export-output-dir"
                type="text"
                className="al-intake-input al-intake-input--mono"
                placeholder="/path/to/gh-pages-site"
                value={outputDir}
                onChange={(e) => setOutputDir(e.target.value)}
              />
              <button
                type="button"
                className="al-intake-btn"
                data-variant="ghost"
                onClick={() => void handlePickFolder()}
              >
                Choose Folder…
              </button>
            </div>
            <p className="al-intake-hint">
              Writes ready-to-deploy HTML/JS, transpiled oxc widgets,{" "}
              <code>courses/catalog.json</code>, and <code>.nojekyll</code> for
              GitHub Pages, Netlify, or S3.
            </p>
          </div>

          {error ? (
            <div className="al-intake-status" data-tone="fail" role="alert">
              <p>{error}</p>
            </div>
          ) : null}

          <div className="al-drawer__footer">
            <button
              type="submit"
              className="al-intake-btn"
              data-variant="primary"
              disabled={
                exporting || selectedSlugs.length === 0 || !outputDir.trim()
              }
            >
              {exporting ? "Exporting…" : "Export Static Website"}
            </button>
          </div>
        </form>

        {report ? (
          <section
            className="al-export-report"
            aria-label="Static export summary"
            data-testid="export-static-report"
          >
            <div className="al-drawer__status-row">
              <span className="al-intake__kicker">EXPORT COMPLETE</span>
              <span className="al-export-report__time">
                {report.durationMs} ms
              </span>
            </div>
            <p className="al-export-report__summary">
              Exported{" "}
              <strong>
                {String(report.coursesExported).padStart(2, "0")}{" "}
                {report.coursesExported === 1 ? "course" : "courses"}
              </strong>{" "}
              and{" "}
              <strong>
                {String(report.widgetsTranspiled).padStart(2, "0")}{" "}
                {report.widgetsTranspiled === 1 ? "widget" : "widgets"}
              </strong>{" "}
              to <code>{report.outputDir}</code>.
              {report.sanitizedUriCount > 0
                ? ` Stripped ${report.sanitizedUriCount} internal citation URI${report.sanitizedUriCount === 1 ? "" : "s"}.`
                : ""}
            </p>

            <div className="al-export-report__actions">
              {!previewInfo ? (
                <button
                  type="button"
                  className="al-intake-btn"
                  data-variant="primary"
                  disabled={previewBusy}
                  onClick={() => void handleStartPreview()}
                >
                  {previewBusy
                    ? "Starting Preview…"
                    : "Preview Local Static Site"}
                </button>
              ) : (
                <>
                  <code
                    className="al-export-preview-url"
                    data-testid="preview-server-url"
                  >
                    {previewInfo.url}
                  </code>
                  <button
                    type="button"
                    className="al-intake-btn"
                    data-variant="primary"
                    disabled={previewBusy}
                    onClick={() =>
                      void getDesktopExporterAdapter()
                        .openStaticPreviewInBrowser()
                        .catch(() => undefined)
                    }
                  >
                    Open in Browser
                  </button>
                  <button
                    type="button"
                    className="al-intake-btn"
                    data-variant="ghost"
                    disabled={previewBusy}
                    onClick={() => void handleStopPreview()}
                  >
                    Stop Preview
                  </button>
                </>
              )}
            </div>
          </section>
        ) : null}
      </section>
    </div>
  );
}
