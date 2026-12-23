import type React from "react";

export type ShellMasteryStatus =
  | "unstarted"
  | "in-progress"
  | "mastered"
  | "pre-mastered";

export interface EditorialFlowSegment {
  key: string;
  kind: "narrative" | "stage";
  content: React.ReactNode;
}

export interface ShellNode {
  id: string;
  index: number;
  code: string;
  title: string;
  subtitle: string;
  estimatedMinutes: number;
  prerequisites: string[];
  position: { x: number; y: number };
  tags: string[];
  dayIndex?: number;
  masteryStatus?: ShellMasteryStatus;
  isPruned?: boolean;
  pruneReason?: string;
  provenance?: {
    count: number;
    hasOverride: boolean;
  };
  narrative: React.ReactNode;
  stage?: React.ReactNode;
  /** Mastery bar on map cards that stand for a whole chapter. */
  progress?: { mastered: number; total: number; percent: number };
  /** Map cards that open another level instead of a lesson sheet. */
  opensLevel?: boolean;
  /** Optional authored-order segments so Editorial Lab renders widgets inline at their exact prose breakouts. */
  editorialFlow?: EditorialFlowSegment[];
}

export interface BookNavItem {
  /** Lesson key (`chapterId::lessonId`) or `project:<id>`. */
  key: string;
  kind: "lesson" | "project";
  code: string;
  title: string;
  estimatedMinutes: number;
  masteryStatus?: ShellMasteryStatus;
  /** Why this lesson is worth revisiting, from the learner's own attempts. */
  attention?: string;
  /** Projects stay viewable before they unlock. */
  locked?: boolean;
}

export interface BookNavChapter {
  id: string;
  code: string;
  title: string;
  status: "planned" | "compiling" | "ready";
  progress: { mastered: number; total: number; percent: number };
  lessons: BookNavItem[];
  projects: BookNavItem[];
}

/** Book-wide navigation. Present only when the open course is an Interactive Book. */
export interface BookNav {
  chapters: BookNavChapter[];
  activeChapterId: string;
  activeKey: string;
  /** Every lesson and project in reading order. */
  sequence: BookNavItem[];
  onOpen: (key: string) => void;
  /** Spatial only: whether the map shows chapters or one chapter's lessons. */
  overviewOpen: boolean;
  onOpenOverview: () => void;
}

export interface ShellLayoutProps {
  courseTitle: string;
  courseSubtitle: string;
  timeBudgetLabel: string;
  nodes: ShellNode[];
  activeNodeId: string;
  onSelectNode: (nodeId: string) => void;
  topSlot?: React.ReactNode;
  footerSlot?: React.ReactNode;
  book?: BookNav;
}
