-- Interactive Books (v3): per-project local workspace links, milestone checklists,
-- allowlisted test run outcomes, and read-only git-diff AI audit snapshots.

ALTER TABLE book_progress
    ADD COLUMN project_workspaces_json TEXT NOT NULL DEFAULT '{}';
