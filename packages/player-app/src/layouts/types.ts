import type React from "react";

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
}
