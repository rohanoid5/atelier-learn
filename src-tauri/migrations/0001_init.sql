-- Atelier Learn initial SQLite schema (v1)
-- Covers course catalog metadata, Bloom calibration unlocks, mastery gates,
-- FaultSandbox drafts, and 3/7/21-day spaced review schedules.

CREATE TABLE IF NOT EXISTS courses (
    slug TEXT PRIMARY KEY NOT NULL,
    topic TEXT NOT NULL,
    preferred_studio TEXT NOT NULL DEFAULT 'editorial',
    compiled_at TEXT NOT NULL,
    has_manifest INTEGER NOT NULL DEFAULT 0,
    has_request INTEGER NOT NULL DEFAULT 1,
    studio_override TEXT,
    auto_adapt_studio INTEGER NOT NULL DEFAULT 0,
    show_pruned_nodes INTEGER NOT NULL DEFAULT 0,
    active_node_id TEXT,
    calibration_json TEXT,
    capstone_json TEXT,
    widget_params_json TEXT,
    retrieval_gates_json TEXT,
    feynman_drafts_json TEXT,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mastery_progress (
    course_slug TEXT NOT NULL,
    node_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'unstarted',
    updated_at TEXT NOT NULL,
    PRIMARY KEY (course_slug, node_id),
    FOREIGN KEY (course_slug) REFERENCES courses(slug) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_mastery_progress_course
    ON mastery_progress(course_slug);

CREATE TABLE IF NOT EXISTS sandbox_drafts (
    course_slug TEXT NOT NULL,
    block_key TEXT NOT NULL,
    node_id TEXT NOT NULL,
    code TEXT NOT NULL,
    revealed_hints INTEGER NOT NULL DEFAULT 0,
    results_json TEXT,
    run_count INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (course_slug, block_key),
    FOREIGN KEY (course_slug) REFERENCES courses(slug) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sandbox_drafts_course
    ON sandbox_drafts(course_slug);

CREATE TABLE IF NOT EXISTS spaced_reviews (
    course_slug TEXT NOT NULL,
    node_id TEXT NOT NULL,
    stage INTEGER NOT NULL DEFAULT 0,
    interval_days INTEGER,
    scheduled_at TEXT NOT NULL,
    next_review_at TEXT,
    last_reviewed_at TEXT,
    history_json TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL,
    PRIMARY KEY (course_slug, node_id),
    FOREIGN KEY (course_slug) REFERENCES courses(slug) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_spaced_reviews_due
    ON spaced_reviews(course_slug, next_review_at);
