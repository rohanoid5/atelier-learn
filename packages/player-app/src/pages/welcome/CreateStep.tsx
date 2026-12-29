import { useState } from "react";
import type { CourseFormat } from "@atelier/schema";
import {
  EMPTY_DRAFT,
  saveDraft,
  withFormat,
  withTopic,
} from "../../intake/request";
import { useOnboarding } from "../../onboarding/onboardingState";
import { isDesktopRuntime } from "../../platform/runtime";

const FORMATS: ReadonlyArray<{
  id: CourseFormat;
  label: string;
  detail: string;
  topics: string[];
}> = [
  {
    id: "sprint",
    label: "Study Sprint",
    detail: "4 to 9 lessons on one topic. Built in one go, best for a few days.",
    topics: ["How DNS resolution works", "Database indexes and query plans", "Git internals"],
  },
  {
    id: "book",
    label: "Interactive Book",
    detail: "Chapters and projects over several weeks. You review the outline first.",
    topics: [
      "Distributed systems fundamentals",
      "Linear algebra for machine learning",
      "Operating systems from scratch",
    ],
  },
];

export function CreateStep({
  navigate,
  onConnectProvider,
}: {
  navigate: (path: string) => void;
  onConnectProvider: () => void;
}) {
  const { verifiedProvider } = useOnboarding();
  const [format, setFormat] = useState<CourseFormat>("sprint");
  const selected = FORMATS.find((f) => f.id === format)!;

  const start = (topic: string) => {
    const base = withFormat(EMPTY_DRAFT, format);
    saveDraft(topic ? withTopic(base, topic) : base);
    navigate("/new");
  };

  return (
    <>
      {!isDesktopRuntime() ? (
        <p className="al-welcome__note">
          Plan a course here, then use your coding agent to compile it. The desktop app can compile with a connected AI provider.
        </p>
      ) : !verifiedProvider ? (
        <p className="al-welcome__note">
          Building a course needs an AI provider. You can plan one now and{" "}
          <button type="button" className="al-link-btn" onClick={onConnectProvider}>
            connect a provider
          </button>{" "}
          before you build it.
        </p>
      ) : null}
      <div
        className="al-intake-segmented al-welcome__formats"
        role="radiogroup"
        aria-label="Course format"
      >
        {FORMATS.map((option) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={format === option.id}
            data-active={format === option.id ? "true" : "false"}
            className="al-intake-segmented__opt"
            onClick={() => setFormat(option.id)}
          >
            <span>{option.label}</span>
            <span className="al-intake-segmented__hint">{option.detail}</span>
          </button>
        ))}
      </div>
      <h3>Start from an example</h3>
      <div className="al-intake-actions">
        {selected.topics.map((topic) => (
          <button
            key={topic}
            type="button"
            className="al-intake-btn"
            data-variant="secondary"
            onClick={() => start(topic)}
          >
            {topic}
          </button>
        ))}
      </div>
      <div className="al-intake-actions">
        <button
          type="button"
          className="al-intake-btn"
          data-variant="primary"
          onClick={() => start("")}
        >
          Use my own topic
        </button>
      </div>
    </>
  );
}
