import Database from "@tauri-apps/plugin-sql";
import type { DesignStudio } from "@atelier/schema";
import type { FaultSandboxState, RetrievalGateState } from "@atelier/ui-primitives";
import type {
  CalibrationProgress,
  CapstoneProgress,
  TeachBackBlockState,
  NodeMasteryStatus,
  PersistedCourseState,
} from "../runtime/persistence";
import {
  createEmptyCourseState,
  loadCourseStateFromIdb,
  loadCourseStateSync as loadWebCourseStateSync,
  normalizeCourseState,
  saveCourseStateToWeb,
} from "../runtime/persistence";
import type { SpacedReviewItem } from "../runtime/spacedReview";
import { getActiveProfile, scopedKey } from "./profileScope";
import { isDesktopRuntime } from "./runtime";

export const SQLITE_DATABASE_URL = "sqlite:atelier.db";
export const SANDBOX_DATABASE_URL = "sqlite:dev-sandbox/atelier.db";
const WEB_CATALOG_KEY = "atelier.course.catalog.v1";

export interface CourseCatalogRecord {
  slug: string;
  topic: string;
  preferredStudio: DesignStudio;
  compiledAt: string;
  hasManifest: boolean;
  hasRequest: boolean;
  updatedAt: string;
}

export interface SqlDatabaseLike {
  execute(query: string, bindValues?: unknown[]): Promise<unknown>;
  select<T>(query: string, bindValues?: unknown[]): Promise<T>;
}

export interface StorageAdapter {
  readonly backend: "sqlite" | "web";
  loadCourseStateSync(slug: string): PersistedCourseState;
  loadCourseState(slug: string): Promise<PersistedCourseState | null>;
  saveCourseState(state: PersistedCourseState): Promise<void>;
  upsertCourseCatalog(entry: CourseCatalogRecord): Promise<void>;
  listCourseCatalog(): Promise<CourseCatalogRecord[]>;
}

interface CourseRow {
  slug: string;
  topic: string;
  preferred_studio: string;
  compiled_at: string;
  has_manifest: number;
  has_request: number;
  studio_override: string | null;
  auto_adapt_studio: number;
  show_pruned_nodes: number;
  active_node_id: string | null;
  calibration_json: string | null;
  capstone_json: string | null;
  widget_params_json: string | null;
  retrieval_gates_json: string | null;
  feynman_drafts_json: string | null;
  lesson_evidence_json: string | null;
  updated_at: string;
}

interface BookProgressRow {
  active_chapter_id: string | null;
  chapter_calibration_json: string | null;
  learner_profile_json: string | null;
  saved_bonus_blocks_json: string | null;
  project_workspaces_json: string | null;
}

interface MasteryRow {
  node_id: string;
  status: string;
}

interface SandboxDraftRow {
  block_key: string;
  code: string;
  revealed_hints: number;
  results_json: string | null;
  run_count: number;
}

interface SpacedReviewRow {
  node_id: string;
  stage: number;
  interval_days: number | null;
  scheduled_at: string;
  next_review_at: string | null;
  last_reviewed_at: string | null;
  history_json: string | null;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function nodeIdFromBlockKey(blockKey: string): string {
  // Book node ids contain "::" themselves; the block index is always last.
  const sep = blockKey.lastIndexOf("::");
  return sep === -1 ? blockKey : blockKey.slice(0, sep);
}

export class WebStorageAdapter implements StorageAdapter {
  readonly backend = "web" as const;

  loadCourseStateSync(slug: string): PersistedCourseState {
    return loadWebCourseStateSync(slug);
  }

  async loadCourseState(slug: string): Promise<PersistedCourseState | null> {
    const idb = await loadCourseStateFromIdb(slug);
    if (idb) return idb;
    const syncState = loadWebCourseStateSync(slug);
    return syncState.updatedAt !== new Date(0).toISOString() ? syncState : null;
  }

  async saveCourseState(state: PersistedCourseState): Promise<void> {
    saveCourseStateToWeb(state);
  }

  async upsertCourseCatalog(entry: CourseCatalogRecord): Promise<void> {
    if (typeof window === "undefined") return;
    try {
      const existing = await this.listCourseCatalog();
      const map = new Map(existing.map((c) => [c.slug, c]));
      map.set(entry.slug, entry);
      window.localStorage.setItem(
        scopedKey(WEB_CATALOG_KEY),
        JSON.stringify([...map.values()]),
      );
    } catch {
      // Ignore storage quota / privacy restrictions
    }
  }

  async listCourseCatalog(): Promise<CourseCatalogRecord[]> {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem(scopedKey(WEB_CATALOG_KEY));
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as CourseCatalogRecord[]) : [];
    } catch {
      return [];
    }
  }
}

export class TauriSqliteStorageAdapter implements StorageAdapter {
  readonly backend = "sqlite" as const;
  private dbPromise: Promise<SqlDatabaseLike> | null = null;
  private readonly loader: () => Promise<SqlDatabaseLike>;

  constructor(
    loader: () => Promise<SqlDatabaseLike> = () =>
      Database.load(
        getActiveProfile() === "sandbox" ? SANDBOX_DATABASE_URL : SQLITE_DATABASE_URL,
      ),
  ) {
    this.loader = loader;
  }

  private getDb(): Promise<SqlDatabaseLike> {
    if (!this.dbPromise) {
      this.dbPromise = this.loader().catch((err) => {
        this.dbPromise = null;
        throw err;
      });
    }
    return this.dbPromise;
  }

  loadCourseStateSync(slug: string): PersistedCourseState {
    // Immediate optimistic hydration from local cache while SQLite loads asynchronously.
    return loadWebCourseStateSync(slug);
  }

  async loadCourseState(slug: string): Promise<PersistedCourseState | null> {
    try {
      const db = await this.getDb();
      const [courseRows, masteryRows, sandboxRows, reviewRows, bookRows] =
        await Promise.all([
          db.select<CourseRow[]>(
            `SELECT slug, topic, preferred_studio, compiled_at, has_manifest, has_request,
                    studio_override, auto_adapt_studio, show_pruned_nodes, active_node_id,
                    calibration_json, capstone_json, widget_params_json,
                    retrieval_gates_json, feynman_drafts_json, lesson_evidence_json, updated_at
               FROM courses
              WHERE slug = $1`,
            [slug],
          ),
          db.select<MasteryRow[]>(
            `SELECT node_id, status
               FROM mastery_progress
              WHERE course_slug = $1`,
            [slug],
          ),
          db.select<SandboxDraftRow[]>(
            `SELECT block_key, code, revealed_hints, results_json, run_count
               FROM sandbox_drafts
              WHERE course_slug = $1`,
            [slug],
          ),
          db.select<SpacedReviewRow[]>(
            `SELECT node_id, stage, interval_days, scheduled_at, next_review_at,
                    last_reviewed_at, history_json
               FROM spaced_reviews
              WHERE course_slug = $1`,
            [slug],
          ),
          db.select<BookProgressRow[]>(
            `SELECT active_chapter_id, chapter_calibration_json,
                    learner_profile_json, saved_bonus_blocks_json,
                    project_workspaces_json
               FROM book_progress
              WHERE course_slug = $1`,
            [slug],
          ),
        ]);

      const course = courseRows[0];
      const book = bookRows[0];
      if (
        !course &&
        masteryRows.length === 0 &&
        sandboxRows.length === 0 &&
        reviewRows.length === 0
      ) {
        return null;
      }

      const empty = createEmptyCourseState(slug);
      const mastery: Record<string, NodeMasteryStatus> = {};
      for (const row of masteryRows) {
        if (
          row.status === "unstarted" ||
          row.status === "in-progress" ||
          row.status === "completed" ||
          row.status === "mastered" ||
          row.status === "pre-mastered"
        ) {
          mastery[row.node_id] = row.status;
        }
      }

      const sandboxDrafts: Record<string, FaultSandboxState> = {};
      for (const row of sandboxRows) {
        sandboxDrafts[row.block_key] = {
          code: row.code,
          revealedHints: row.revealed_hints,
          results: safeJsonParse(row.results_json, null),
          runCount: row.run_count,
        };
      }

      const spacedReviews: Record<string, SpacedReviewItem> = {};
      for (const row of reviewRows) {
        const clampedStage = Math.min(3, Math.max(0, row.stage)) as
          | 0
          | 1
          | 2
          | 3;
        const interval =
          row.interval_days === 3 ||
          row.interval_days === 7 ||
          row.interval_days === 21
            ? row.interval_days
            : null;
        spacedReviews[row.node_id] = {
          nodeId: row.node_id,
          stage: clampedStage,
          intervalDays: interval,
          scheduledAt: row.scheduled_at,
          nextReviewAt: row.next_review_at,
          lastReviewedAt: row.last_reviewed_at,
          history: safeJsonParse(row.history_json, []),
        };
      }

      const evidence = safeJsonParse<Partial<Pick<PersistedCourseState,
        "exerciseSets" | "designDrills" | "workedExampleSteps" | "lessonNotes"
      >>>(course?.lesson_evidence_json, {});
      const reconstructed = normalizeCourseState(slug, {
        version: 1,
        slug,
        updatedAt: course?.updated_at ?? new Date().toISOString(),
        studioOverride:
          (course?.studio_override as DesignStudio | null) ?? undefined,
        autoAdaptStudio: Boolean(course?.auto_adapt_studio),
        showPrunedNodes: Boolean(course?.show_pruned_nodes),
        activeNodeId: course?.active_node_id ?? undefined,
        calibration: safeJsonParse<CalibrationProgress>(
          course?.calibration_json,
          empty.calibration,
        ),
        capstone: safeJsonParse<CapstoneProgress>(
          course?.capstone_json,
          empty.capstone,
        ),
        widgetParams: safeJsonParse<Record<string, Record<string, number>>>(
          course?.widget_params_json,
          {},
        ),
        retrievalGates: safeJsonParse<Record<string, RetrievalGateState>>(
          course?.retrieval_gates_json,
          {},
        ),
        teachBackDrafts: safeJsonParse<Record<string, TeachBackBlockState>>(
          course?.feynman_drafts_json,
          {},
        ),
        mastery,
        exerciseSets: evidence.exerciseSets,
        designDrills: evidence.designDrills,
        lessonNotes: evidence.lessonNotes,
        workedExampleSteps: evidence.workedExampleSteps,
        sandboxDrafts,
        spacedReviews,
        activeChapterId: book?.active_chapter_id ?? undefined,
        chapterCalibration: safeJsonParse(book?.chapter_calibration_json, {}),
        learnerProfile: safeJsonParse(
          book?.learner_profile_json,
          empty.learnerProfile,
        ),
        savedBonusBlocks: safeJsonParse(book?.saved_bonus_blocks_json, {}),
        projectWorkspaces: safeJsonParse(book?.project_workspaces_json, {}),
      });

      // Keep local cache in sync for instant next-visit boot.
      saveCourseStateToWeb(reconstructed);
      return reconstructed;
    } catch {
      return loadCourseStateFromIdb(slug);
    }
  }

  async saveCourseState(state: PersistedCourseState): Promise<void> {
    const stamped: PersistedCourseState = {
      ...state,
      updatedAt: new Date().toISOString(),
    };
    saveCourseStateToWeb(stamped);

    try {
      const db = await this.getDb();

      await db.execute(
        `INSERT INTO courses (
           slug, topic, preferred_studio, compiled_at, has_manifest, has_request,
           studio_override, auto_adapt_studio, show_pruned_nodes, active_node_id,
           calibration_json, capstone_json, widget_params_json,
           retrieval_gates_json, feynman_drafts_json, updated_at, lesson_evidence_json
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
         ON CONFLICT(slug) DO UPDATE SET
           studio_override = excluded.studio_override,
           auto_adapt_studio = excluded.auto_adapt_studio,
           show_pruned_nodes = excluded.show_pruned_nodes,
           active_node_id = excluded.active_node_id,
           calibration_json = excluded.calibration_json,
           capstone_json = excluded.capstone_json,
           widget_params_json = excluded.widget_params_json,
           retrieval_gates_json = excluded.retrieval_gates_json,
           feynman_drafts_json = excluded.feynman_drafts_json,
           lesson_evidence_json = excluded.lesson_evidence_json,
           updated_at = excluded.updated_at`,
        [
          stamped.slug,
          stamped.slug,
          stamped.studioOverride ?? "editorial",
          stamped.updatedAt,
          1,
          1,
          stamped.studioOverride ?? null,
          stamped.autoAdaptStudio ? 1 : 0,
          stamped.showPrunedNodes ? 1 : 0,
          stamped.activeNodeId ?? null,
          JSON.stringify(stamped.calibration),
          JSON.stringify(stamped.capstone),
          JSON.stringify(stamped.widgetParams),
          JSON.stringify(stamped.retrievalGates),
          JSON.stringify(stamped.teachBackDrafts),
          stamped.updatedAt,
          JSON.stringify({
            exerciseSets: stamped.exerciseSets,
            designDrills: stamped.designDrills,
            lessonNotes: stamped.lessonNotes,
            workedExampleSteps: stamped.workedExampleSteps,
          }),
        ],
      );

      if (
        stamped.activeChapterId ||
        Object.keys(stamped.projectWorkspaces).length > 0
      ) {
        await db.execute(
          `INSERT INTO book_progress (
             course_slug, active_chapter_id, chapter_calibration_json,
             learner_profile_json, saved_bonus_blocks_json,
             project_workspaces_json, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT(course_slug) DO UPDATE SET
             active_chapter_id = excluded.active_chapter_id,
             chapter_calibration_json = excluded.chapter_calibration_json,
             learner_profile_json = excluded.learner_profile_json,
             saved_bonus_blocks_json = excluded.saved_bonus_blocks_json,
             project_workspaces_json = excluded.project_workspaces_json,
             updated_at = excluded.updated_at`,
          [
            stamped.slug,
            stamped.activeChapterId ?? null,
            JSON.stringify(stamped.chapterCalibration),
            JSON.stringify(stamped.learnerProfile),
            JSON.stringify(stamped.savedBonusBlocks),
            JSON.stringify(stamped.projectWorkspaces),
            stamped.updatedAt,
          ],
        );
      }

      for (const [nodeId, status] of Object.entries(stamped.mastery)) {
        await db.execute(
          `INSERT INTO mastery_progress (course_slug, node_id, status, updated_at)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT(course_slug, node_id) DO UPDATE SET
             status = excluded.status,
             updated_at = excluded.updated_at`,
          [stamped.slug, nodeId, status, stamped.updatedAt],
        );
      }

      for (const [blockKey, draft] of Object.entries(stamped.sandboxDrafts)) {
        await db.execute(
          `INSERT INTO sandbox_drafts (
             course_slug, block_key, node_id, code, revealed_hints, results_json, run_count, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT(course_slug, block_key) DO UPDATE SET
             code = excluded.code,
             revealed_hints = excluded.revealed_hints,
             results_json = excluded.results_json,
             run_count = excluded.run_count,
             updated_at = excluded.updated_at`,
          [
            stamped.slug,
            blockKey,
            nodeIdFromBlockKey(blockKey),
            draft.code,
            draft.revealedHints,
            draft.results ? JSON.stringify(draft.results) : null,
            draft.runCount,
            stamped.updatedAt,
          ],
        );
      }

      for (const item of Object.values(stamped.spacedReviews)) {
        await db.execute(
          `INSERT INTO spaced_reviews (
             course_slug, node_id, stage, interval_days, scheduled_at,
             next_review_at, last_reviewed_at, history_json, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT(course_slug, node_id) DO UPDATE SET
             stage = excluded.stage,
             interval_days = excluded.interval_days,
             scheduled_at = excluded.scheduled_at,
             next_review_at = excluded.next_review_at,
             last_reviewed_at = excluded.last_reviewed_at,
             history_json = excluded.history_json,
             updated_at = excluded.updated_at`,
          [
            stamped.slug,
            item.nodeId,
            item.stage,
            item.intervalDays,
            item.scheduledAt,
            item.nextReviewAt,
            item.lastReviewedAt,
            JSON.stringify(item.history),
            stamped.updatedAt,
          ],
        );
      }
    } catch {
      // Web mirror already saved; avoid interrupting study flow if SQLite is temporarily unavailable.
    }
  }

  async upsertCourseCatalog(entry: CourseCatalogRecord): Promise<void> {
    try {
      const db = await this.getDb();
      await db.execute(
        `INSERT INTO courses (
           slug, topic, preferred_studio, compiled_at, has_manifest, has_request, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT(slug) DO UPDATE SET
           topic = excluded.topic,
           preferred_studio = excluded.preferred_studio,
           compiled_at = excluded.compiled_at,
           has_manifest = excluded.has_manifest,
           has_request = excluded.has_request,
           updated_at = excluded.updated_at`,
        [
          entry.slug,
          entry.topic,
          entry.preferredStudio,
          entry.compiledAt,
          entry.hasManifest ? 1 : 0,
          entry.hasRequest ? 1 : 0,
          entry.updatedAt,
        ],
      );
    } catch {
      // Non-fatal catalog sync failure
    }
  }

  async listCourseCatalog(): Promise<CourseCatalogRecord[]> {
    try {
      const db = await this.getDb();
      const rows = await db.select<
        Array<{
          slug: string;
          topic: string;
          preferred_studio: string;
          compiled_at: string;
          has_manifest: number;
          has_request: number;
          updated_at: string;
        }>
      >(
        `SELECT slug, topic, preferred_studio, compiled_at, has_manifest, has_request, updated_at
           FROM courses
          ORDER BY updated_at DESC`,
      );
      return rows.map((row) => ({
        slug: row.slug,
        topic: row.topic,
        preferredStudio: (row.preferred_studio as DesignStudio) || "editorial",
        compiledAt: row.compiled_at,
        hasManifest: Boolean(row.has_manifest),
        hasRequest: Boolean(row.has_request),
        updatedAt: row.updated_at,
      }));
    } catch {
      return [];
    }
  }
}

const webAdapterSingleton = new WebStorageAdapter();
let sqliteAdapterSingleton: TauriSqliteStorageAdapter | null = null;
let overrideAdapter: StorageAdapter | null = null;

export function setStorageAdapterForTest(adapter: StorageAdapter | null): void {
  overrideAdapter = adapter;
}

export function getStorageAdapter(): StorageAdapter {
  if (overrideAdapter) {
    return overrideAdapter;
  }
  if (isDesktopRuntime()) {
    if (!sqliteAdapterSingleton) {
      sqliteAdapterSingleton = new TauriSqliteStorageAdapter();
    }
    return sqliteAdapterSingleton;
  }
  return webAdapterSingleton;
}
