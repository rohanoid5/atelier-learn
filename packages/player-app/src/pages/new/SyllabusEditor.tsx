import React, { useId, useState } from "react";
import { ParameterBar, ScrubbableNumber } from "@atelier/ui-primitives";
import {
  totalBookMinutes,
  type BookBlueprint,
  type BookChapter,
  type MilestoneProject,
} from "@atelier/schema";
import { formatStudyTime } from "../../intake/request";
import {
  addChapter,
  addLesson,
  addMilestone,
  addProject,
  moveChapter,
  moveLesson,
  removeChapter,
  removeLesson,
  removeMilestone,
  removeProject,
  updateChapter,
  updateLesson,
  updateMilestone,
  updateProject,
} from "../../intake/syllabus";
import { TokenListInput } from "./TokenListInput";

type Edit = (update: (book: BookBlueprint) => BookBlueprint) => void;

const EMPTY_SOURCES = {
  confluenceSpaces: [],
  jiraProjects: [],
  slackChannels: [],
  githubRepos: [],
  localPaths: [],
};

function RowActions({
  subject,
  onMoveUp,
  onMoveDown,
  onRemove,
}: {
  subject: string;
  onMoveUp?: (() => void) | null;
  onMoveDown?: (() => void) | null;
  onRemove: (() => void) | null;
}) {
  return (
    <div className="al-syllabus__actions">
      {onMoveUp !== undefined ? (
        <button
          type="button"
          className="al-syllabus__icon-btn"
          aria-label={`Move ${subject} up`}
          disabled={!onMoveUp}
          onClick={() => onMoveUp?.()}
        >
          ↑
        </button>
      ) : null}
      {onMoveDown !== undefined ? (
        <button
          type="button"
          className="al-syllabus__icon-btn"
          aria-label={`Move ${subject} down`}
          disabled={!onMoveDown}
          onClick={() => onMoveDown?.()}
        >
          ↓
        </button>
      ) : null}
      <button
        type="button"
        className="al-syllabus__icon-btn"
        aria-label={`Remove ${subject}`}
        disabled={!onRemove}
        onClick={() => onRemove?.()}
      >
        ×
      </button>
    </div>
  );
}

function ChapterRow({
  chapter,
  book,
  edit,
  expanded,
  onToggle,
}: {
  chapter: BookChapter;
  book: BookBlueprint;
  edit: Edit;
  expanded: boolean;
  onToggle: () => void;
}) {
  const detailId = useId();
  const index = chapter.order - 1;
  const earlier = book.chapters.slice(0, index);
  const patch = (value: Parameters<typeof updateChapter>[2]) =>
    edit((b) => updateChapter(b, chapter.id, value));

  return (
    <li className="al-syllabus__item" data-testid={`syllabus-${chapter.id}`}>
      <div className="al-syllabus__row">
        <span className="al-syllabus__idx">{String(chapter.order).padStart(2, "0")}</span>
        <input
          className="al-intake-input al-syllabus__title"
          aria-label={`Chapter ${chapter.order} title`}
          value={chapter.title}
          onChange={(e) => patch({ title: e.target.value })}
        />
        <span className="al-syllabus__minutes">
          {formatStudyTime(chapter.estimatedMinutes)}
        </span>
        <RowActions
          subject={`chapter ${chapter.order}`}
          onMoveUp={index > 0 ? () => edit((b) => moveChapter(b, chapter.id, -1)) : null}
          onMoveDown={
            index < book.chapters.length - 1
              ? () => edit((b) => moveChapter(b, chapter.id, 1))
              : null
          }
          onRemove={
            book.chapters.length > 1 ? () => edit((b) => removeChapter(b, chapter.id)) : null
          }
        />
      </div>

      <div className="al-syllabus__meta">
        <button
          type="button"
          className="al-syllabus__toggle"
          aria-expanded={expanded}
          aria-controls={detailId}
          onClick={onToggle}
        >
          {expanded ? "Hide details" : "Edit details"}
        </button>
        <span>
          {chapter.lessonOutlines.length} lesson
          {chapter.lessonOutlines.length === 1 ? "" : "s"}
        </span>
        {chapter.status === "ready" ? (
          <span className="al-intake-badge" data-tone="pass">
            Compiled
          </span>
        ) : null}
      </div>

      {expanded ? (
        <div id={detailId} className="al-syllabus__detail">
          {chapter.status === "ready" ? (
            <p className="al-intake-hint">
              This chapter is compiled. If you add a lesson, you will need to compile it again.
            </p>
          ) : null}
          <label className="al-intake-field">
            <span className="al-intake-label">Summary</span>
            <textarea
              className="al-intake-input"
              rows={2}
              value={chapter.summary}
              onChange={(e) => patch({ summary: e.target.value })}
            />
          </label>

          <div className="al-intake-field">
            <span className="al-intake-label">Lessons</span>
            <ol className="al-syllabus__lessons">
              {chapter.lessonOutlines.map((lesson, i) => {
                const label = `Chapter ${chapter.order} lesson ${i + 1}`;
                const change = (value: Parameters<typeof updateLesson>[3]) =>
                  edit((b) => updateLesson(b, chapter.id, lesson.id, value));
                return (
                  <li key={lesson.id} className="al-syllabus__lesson">
                    <div className="al-syllabus__lesson-text">
                      <input
                        className="al-intake-input"
                        aria-label={`${label} title`}
                        value={lesson.title}
                        onChange={(e) => change({ title: e.target.value })}
                      />
                      <input
                        className="al-intake-input"
                        aria-label={`${label} objective`}
                        placeholder="What you can do afterwards"
                        value={lesson.objective}
                        onChange={(e) => change({ objective: e.target.value })}
                      />
                    </div>
                    <ScrubbableNumber
                      label={`${label} minutes`}
                      value={lesson.estimatedMinutes}
                      min={5}
                      max={240}
                      step={5}
                      unit="min"
                      onChange={(estimatedMinutes) => change({ estimatedMinutes })}
                    />
                    <RowActions
                      subject={label.toLowerCase()}
                      onMoveUp={
                        i > 0 ? () => edit((b) => moveLesson(b, chapter.id, lesson.id, -1)) : null
                      }
                      onMoveDown={
                        i < chapter.lessonOutlines.length - 1
                          ? () => edit((b) => moveLesson(b, chapter.id, lesson.id, 1))
                          : null
                      }
                      onRemove={
                        chapter.lessonOutlines.length > 1
                          ? () => edit((b) => removeLesson(b, chapter.id, lesson.id))
                          : null
                      }
                    />
                  </li>
                );
              })}
            </ol>
            <button
              type="button"
              className="al-intake-btn al-syllabus__add"
              onClick={() => edit((b) => addLesson(b, chapter.id))}
            >
              Add lesson
            </button>
          </div>

          {earlier.length > 0 ? (
            <fieldset className="al-syllabus__prereqs">
              <legend className="al-intake-label">Builds on</legend>
              {earlier.map((c) => (
                <label key={c.id} className="al-intake-toggle al-intake-toggle--inline">
                  <input
                    type="checkbox"
                    checked={chapter.prerequisites.includes(c.id)}
                    onChange={(e) =>
                      patch({
                        prerequisites: e.target.checked
                          ? [...chapter.prerequisites, c.id]
                          : chapter.prerequisites.filter((id) => id !== c.id),
                      })
                    }
                  />
                  <span>{c.title}</span>
                </label>
              ))}
            </fieldset>
          ) : null}

          <TokenListInput
            label="Planned simulations"
            placeholder="e.g. HNSW layer walk"
            values={chapter.plannedVisualizers}
            onChange={(plannedVisualizers) => patch({ plannedVisualizers })}
          />
          <TokenListInput
            label="Local sources for this chapter"
            placeholder="./local-sources/notes.md"
            hint="Read in addition to the book's sources."
            values={chapter.chapterSources?.localPaths ?? []}
            onChange={(localPaths) =>
              patch({
                chapterSources: { ...EMPTY_SOURCES, ...chapter.chapterSources, localPaths },
              })
            }
          />
        </div>
      ) : null}
    </li>
  );
}

function linesOf(text: string): string[] {
  return text.split("\n").filter((line) => line.trim().length > 0);
}

/** Keeps the raw text locally so typing a newline is not immediately stripped. */
function LineListInput({
  label,
  values,
  onChange,
}: {
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
}) {
  const [text, setText] = useState(() => values.join("\n"));
  return (
    <label className="al-intake-field">
      <span className="al-intake-label">{label}</span>
      <textarea
        className="al-intake-input"
        rows={2}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(linesOf(e.target.value));
        }}
      />
    </label>
  );
}

function ProjectRow({
  project,
  index,
  book,
  edit,
  expanded,
  onToggle,
}: {
  project: MilestoneProject;
  index: number;
  book: BookBlueprint;
  edit: Edit;
  expanded: boolean;
  onToggle: () => void;
}) {
  const detailId = useId();
  const patch = (value: Parameters<typeof updateProject>[2]) =>
    edit((b) => updateProject(b, project.id, value));

  return (
    <li className="al-syllabus__item" data-testid={`syllabus-${project.id}`}>
      <div className="al-syllabus__row">
        <span className="al-syllabus__idx">P{index + 1}</span>
        <input
          className="al-intake-input al-syllabus__title"
          aria-label={`Project ${index + 1} title`}
          value={project.title}
          onChange={(e) => patch({ title: e.target.value })}
        />
        <ScrubbableNumber
          label={`Project ${index + 1} minutes`}
          value={project.estimatedMinutes}
          min={5}
          max={2400}
          step={15}
          unit="min"
          onChange={(estimatedMinutes) => patch({ estimatedMinutes })}
        />
        <RowActions
          subject={`project ${index + 1}`}
          onRemove={() => edit((b) => removeProject(b, project.id))}
        />
      </div>
      <div className="al-syllabus__meta">
        <button
          type="button"
          className="al-syllabus__toggle"
          aria-expanded={expanded}
          aria-controls={detailId}
          onClick={onToggle}
        >
          {expanded ? "Hide details" : "Edit details"}
        </button>
        <span>
          {project.milestones.length} milestone{project.milestones.length === 1 ? "" : "s"}
        </span>
      </div>

      {expanded ? (
        <div id={detailId} className="al-syllabus__detail">
          <label className="al-intake-field">
            <span className="al-intake-label">Brief</span>
            <textarea
              className="al-intake-input"
              rows={2}
              value={project.brief}
              onChange={(e) => patch({ brief: e.target.value })}
            />
          </label>
          <label className="al-intake-field">
            <span className="al-intake-label">Unlocks after</span>
            <select
              className="al-intake-input"
              value={project.unlocksAfterChapterId}
              onChange={(e) => patch({ unlocksAfterChapterId: e.target.value })}
            >
              {book.chapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.order}. {c.title}
                </option>
              ))}
            </select>
          </label>
          <label className="al-intake-toggle">
            <input
              type="checkbox"
              checked={project.supportsLocalWorkspace}
              onChange={(e) => patch({ supportsLocalWorkspace: e.target.checked })}
            />
            <span>Built in a local folder or git repo</span>
          </label>
          <div className="al-intake-field">
            <span className="al-intake-label">Milestones</span>
            <ol className="al-syllabus__lessons">
              {project.milestones.map((milestone, i) => {
                const label = `Project ${index + 1} milestone ${i + 1}`;
                const change = (value: Parameters<typeof updateMilestone>[3]) =>
                  edit((b) => updateMilestone(b, project.id, milestone.id, value));
                return (
                  <li key={milestone.id} className="al-syllabus__lesson">
                    <div className="al-syllabus__lesson-text">
                      <input
                        className="al-intake-input"
                        aria-label={`${label} title`}
                        value={milestone.title}
                        onChange={(e) => change({ title: e.target.value })}
                      />
                      <input
                        className="al-intake-input"
                        aria-label={`${label} brief`}
                        placeholder="What to build"
                        value={milestone.brief}
                        onChange={(e) => change({ brief: e.target.value })}
                      />
                      <LineListInput
                        label="Acceptance checks, one per line"
                        values={milestone.acceptanceChecks}
                        onChange={(acceptanceChecks) => change({ acceptanceChecks })}
                      />
                    </div>
                    <RowActions
                      subject={label.toLowerCase()}
                      onRemove={
                        project.milestones.length > 1
                          ? () => edit((b) => removeMilestone(b, project.id, milestone.id))
                          : null
                      }
                    />
                  </li>
                );
              })}
            </ol>
            <button
              type="button"
              className="al-intake-btn al-syllabus__add"
              onClick={() => edit((b) => addMilestone(b, project.id))}
            >
              Add milestone
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

/** Edits a book outline in place. Saving and validation belong to the parent. */
export function SyllabusEditor({
  book,
  budgetMinutes,
  onEdit,
}: {
  book: BookBlueprint;
  budgetMinutes: number;
  onEdit: Edit;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const planned = totalBookMinutes(book);
  const lessonCount = book.chapters.reduce((sum, c) => sum + c.lessonOutlines.length, 0);
  const toggle = (key: string) => setExpandedId((prev) => (prev === key ? null : key));

  return (
    <div className="al-syllabus">
      <ParameterBar
        ariaLabel="Syllabus totals"
        readouts={[
          { label: "Chapters", value: String(book.chapters.length) },
          { label: "Lessons", value: String(lessonCount) },
          {
            label: "Planned",
            value: formatStudyTime(planned),
            tone: planned > budgetMinutes ? "fail" : "pass",
          },
          { label: "Budget", value: formatStudyTime(budgetMinutes) },
        ]}
      />

      <h3 className="al-syllabus__h3">Chapters</h3>
      <ol className="al-syllabus__list" aria-label="Chapters">
        {book.chapters.map((chapter) => (
          <ChapterRow
            key={chapter.id}
            chapter={chapter}
            book={book}
            edit={onEdit}
            expanded={expandedId === `chapter:${chapter.id}`}
            onToggle={() => toggle(`chapter:${chapter.id}`)}
          />
        ))}
      </ol>
      <button
        type="button"
        className="al-intake-btn al-syllabus__add"
        onClick={() => onEdit(addChapter)}
      >
        Add chapter
      </button>

      <h3 className="al-syllabus__h3">Projects</h3>
      {book.projects.length > 0 ? (
        <ol className="al-syllabus__list" aria-label="Projects">
          {book.projects.map((project, index) => (
            <ProjectRow
              key={project.id}
              project={project}
              index={index}
              book={book}
              edit={onEdit}
              expanded={expandedId === `project:${project.id}`}
              onToggle={() => toggle(`project:${project.id}`)}
            />
          ))}
        </ol>
      ) : (
        <p className="al-intake-hint">No projects yet. Projects apply several chapters at once.</p>
      )}
      <button
        type="button"
        className="al-intake-btn al-syllabus__add"
        onClick={() => onEdit(addProject)}
      >
        Add project
      </button>
    </div>
  );
}
