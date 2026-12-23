-- Interactive Books (v2): per-book learner state that has no sprint equivalent.
-- Lesson mastery, drafts, and reviews stay in the v1 tables, where node_id is
-- namespaced as "<chapterId>::<lessonId>".

CREATE TABLE IF NOT EXISTS book_progress (
    course_slug TEXT PRIMARY KEY NOT NULL,
    active_chapter_id TEXT,
    chapter_calibration_json TEXT NOT NULL DEFAULT '{}',
    learner_profile_json TEXT NOT NULL DEFAULT '{}',
    saved_bonus_blocks_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL,
    FOREIGN KEY (course_slug) REFERENCES courses(slug) ON DELETE CASCADE
);
