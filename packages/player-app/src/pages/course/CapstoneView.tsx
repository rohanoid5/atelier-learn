import React from "react";
import type { BookBlueprint } from "@atelier/schema";
import { InlineFormattedText } from "@atelier/ui-primitives";
import type { BookNavChapter } from "../../layouts";
import { useCourseRuntime } from "../../runtime/CourseRuntimeContext";
import { computeProjectProgress } from "./ProjectWorkspaceView";

export function CapstoneView() {
  const {
    manifest,
    state,
    visibleNodes,
    getNodeMastery,
    setActiveView,
    toggleCapstoneRubric,
    setCapstoneNotes,
  } = useCourseRuntime();

  const { capstone } = manifest;
  const checkedSet = new Set(state.capstone.checkedRubricIndices);
  const rubricTotal = capstone.evaluationRubric.length;
  const rubricChecked = checkedSet.size;

  const masteredNodes = visibleNodes.filter((n) => {
    const status = getNodeMastery(n.id);
    return status === "mastered" || status === "pre-mastered";
  }).length;

  return (
    <main className="al-capstone" aria-label="Course Capstone">
      <div className="al-capstone__inner">
        <div className="al-capstone__kicker">
          <span>CAPSTONE SYNTHESIS &amp; EVALUATION RUBRIC</span>
          <span className="al-tabular">
            {capstone.estimatedMinutes} MIN · NODES READY{" "}
            {String(masteredNodes).padStart(2, "0")}/
            {String(visibleNodes.length).padStart(2, "0")}
          </span>
        </div>

        <h1 className="al-capstone__title">{capstone.title}</h1>
        <div className="al-capstone__brief">
          <InlineFormattedText text={capstone.brief} blockifyCode />
        </div>

        <section className="al-capstone__section" aria-labelledby="capstone-rubric-h">
          <div className="al-capstone__section-head">
            <h2 id="capstone-rubric-h" className="al-capstone__h2">
              Evaluation Rubric
            </h2>
            <span
              className="al-capstone__score"
              data-complete={
                rubricTotal > 0 && rubricChecked === rubricTotal ? "true" : "false"
              }
            >
              {String(rubricChecked).padStart(2, "0")}/
              {String(rubricTotal).padStart(2, "0")} CRITERIA MET
            </span>
          </div>

          <ul className="al-capstone__rubric">
            {capstone.evaluationRubric.map((criterion, idx) => {
              const checked = checkedSet.has(idx);
              return (
                <li
                  key={criterion}
                  className="al-capstone__criterion"
                  data-checked={checked ? "true" : "false"}
                >
                  <label className="al-capstone__criterion-label">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCapstoneRubric(idx)}
                    />
                    <span className="al-capstone__criterion-idx">
                      R{String(idx + 1).padStart(2, "0")}
                    </span>
                    <span>
                      <InlineFormattedText text={criterion} />
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="al-capstone__section" aria-labelledby="capstone-notes-h">
          <label
            id="capstone-notes-h"
            htmlFor="capstone-notes-textarea"
            className="al-capstone__h2"
          >
            Architecture Notes &amp; Self-Review Evidence
          </label>
          <textarea
            id="capstone-notes-textarea"
            className="al-capstone__notes"
            rows={6}
            placeholder="Record links to your implementation, benchmark measurements, or trade-off notes…"
            value={state.capstone.notes}
            onChange={(e) => setCapstoneNotes(e.target.value)}
          />
        </section>

        <div className="al-capstone__actions">
          <button
            type="button"
            className="al-course-btn"
            onClick={() => setActiveView("nodes")}
          >
            ← Return to Concept Nodes
          </button>
        </div>
      </div>
    </main>
  );
}

/**
 * Multi-Project Book Hub: surfaces all 1..N milestone capstones for an Interactive
 * Book with chapter unlock state, milestone progress, linked workspace indicators,
 * and one-click entry into each Milestone Workspace.
 */
export function BookProjectsHub({
  book,
  chapters,
  onOpenProject,
  onReturnToLessons,
}: {
  book: BookBlueprint;
  chapters: BookNavChapter[];
  onOpenProject: (projectId: string) => void;
  onReturnToLessons: () => void;
}) {
  const { state } = useCourseRuntime();
  const chapterById = new Map(chapters.map((c) => [c.id, c]));

  const summaries = book.projects.map((project, index) => {
    const workspace = state.projectWorkspaces[project.id];
    const progress = computeProjectProgress(project, workspace);
    const gate = chapterById.get(project.unlocksAfterChapterId);
    const unlocked = !gate || gate.progress.percent >= 100;
    return {
      project,
      code: `P${index + 1}`,
      workspace,
      progress,
      gate,
      unlocked,
    };
  });

  const completedProjects = summaries.filter(
    (s) => s.progress.totalMilestones > 0 && s.progress.percent === 100,
  ).length;
  const completedMilestones = summaries.reduce(
    (sum, s) => sum + s.progress.completedMilestones,
    0,
  );
  const totalMilestones = summaries.reduce(
    (sum, s) => sum + s.progress.totalMilestones,
    0,
  );

  return (
    <main
      className="al-capstone al-project-hub"
      aria-label="Interactive Book Milestone Projects"
      data-testid="book-projects-hub"
    >
      <div className="al-capstone__inner al-project-hub__inner">
        <div className="al-capstone__kicker">
          <span>INTERACTIVE BOOK · MILESTONE CAPSTONE PROJECTS</span>
          <span className="al-tabular">
            {String(completedProjects).padStart(2, "0")}/
            {String(summaries.length).padStart(2, "0")} PROJECTS ·{" "}
            {String(completedMilestones).padStart(2, "0")}/
            {String(totalMilestones).padStart(2, "0")} MILESTONES
          </span>
        </div>

        <h1 className="al-capstone__title">{book.request.topic} — Projects</h1>
        <p className="al-capstone__brief">
          Each milestone project unlocks after its companion chapter, though every
          brief, checklist, and local workspace stays accessible anytime so you can
          read ahead or build incrementally.
        </p>

        {summaries.length === 0 ? (
          <p className="al-project__lock">
            This book blueprint does not list any milestone projects yet.
          </p>
        ) : (
          <ol className="al-project-hub__list">
            {summaries.map(({ project, code, workspace, progress, gate, unlocked }) => (
              <li
                key={project.id}
                className="al-project-hub__item"
                data-complete={progress.percent === 100 ? "true" : "false"}
              >
                <div className="al-project-hub__item-top">
                  <div className="al-project-hub__item-kicker">
                    <span className="al-capstone__criterion-idx">{code}</span>
                    <span className="al-tabular">{project.estimatedMinutes} MIN</span>
                    <span
                      className="al-project-badge"
                      data-tone={unlocked ? "pass" : "neutral"}
                    >
                      {unlocked
                        ? "UNLOCKED"
                        : `BEST AFTER ${gate?.code ?? project.unlocksAfterChapterId}`}
                    </span>
                    {workspace?.localPath ? (
                      <span className="al-project-badge" data-tone="pass">
                        LOCAL REPO LINKED
                      </span>
                    ) : null}
                    {progress.lastTestPassed !== null ? (
                      <span
                        className="al-project-badge"
                        data-tone={progress.lastTestPassed ? "pass" : "fail"}
                      >
                        TESTS {progress.lastTestPassed ? "PASS" : "FAIL"}
                      </span>
                    ) : null}
                  </div>
                  <span className="al-capstone__score" data-complete={progress.percent === 100 ? "true" : "false"}>
                    {String(progress.completedMilestones).padStart(2, "0")}/
                    {String(progress.totalMilestones).padStart(2, "0")} MILESTONES
                  </span>
                </div>

                <h2 className="al-project-hub__item-title">{project.title}</h2>
                <div className="al-project-hub__item-brief">
                  <InlineFormattedText text={project.brief} blockifyCode />
                </div>

                <div className="al-project__progress-bar" aria-hidden="true">
                  <span style={{ width: `${progress.percent}%` }} />
                </div>

                <div className="al-project-hub__item-foot">
                  <ol className="al-project-hub__milestones">
                    {project.milestones.map((m, idx) => {
                      const done = workspace?.milestoneResults[m.id]?.completed === true;
                      return (
                        <li
                          key={m.id}
                          data-done={done ? "true" : "false"}
                        >
                          <span className="al-tabular">M{idx + 1}</span> {m.title}
                          {done ? " ✓" : ""}
                        </li>
                      );
                    })}
                  </ol>
                  <button
                    type="button"
                    className="al-course-btn al-course-btn--primary"
                    onClick={() => onOpenProject(project.id)}
                  >
                    Open Workspace →
                  </button>
                </div>
              </li>
            ))}
          </ol>
        )}

        <div className="al-capstone__actions">
          <button
            type="button"
            className="al-course-btn"
            onClick={onReturnToLessons}
          >
            ← Return to Book Lessons
          </button>
        </div>
      </div>
    </main>
  );
}
