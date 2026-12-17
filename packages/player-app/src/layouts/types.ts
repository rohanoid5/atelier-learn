import type React from "react";

export type ShellMasteryStatus =
  | "unstarted"
  | "in-progress"
  | "mastered"
  | "pre-mastered";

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
}
