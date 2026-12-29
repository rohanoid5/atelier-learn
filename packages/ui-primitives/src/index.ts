export { ScrubbableNumber, type ScrubbableNumberProps } from "./components/ScrubbableNumber";
export { SimulationFrame, type SimulationFrameProps } from "./components/SimulationFrame";
export {
  ParameterBar,
  ParameterBarExtension,
  type ParameterBarProps,
  type ParameterItem,
  type ParameterReadout,
} from "./components/ParameterBar";
export {
  ProvenancePopover,
  type ProvenanceCitation,
  type ProvenancePopoverProps,
} from "./components/ProvenancePopover";
export {
  RetrievalGate,
  type RetrievalGateOption,
  type RetrievalGateProps,
  type RetrievalGateState,
} from "./components/RetrievalGate";
export {
  FaultSandbox,
  type FaultAssertionResult,
  type FaultSandboxProps,
  type FaultSandboxRuntime,
  type FaultSandboxState,
} from "./components/FaultSandbox";
export {
  CodeSnippet,
  InlineCode,
  renderSyntaxTokens,
  type CodeSnippetProps,
  type InlineCodeProps,
} from "./components/CodeSnippet";
export {
  InlineFormattedText,
  type InlineFormattedTextProps,
} from "./components/InlineFormattedText";
export {
  WorkedExampleStepper,
  type WorkedExampleStepData,
  type WorkedExampleStepperProps,
} from "./components/WorkedExampleStepper";
export {
  ExerciseSet,
  createDefaultExerciseItemState,
  isExerciseItemSolved,
  type ExerciseDifficultyKind,
  type ExerciseItemState,
  type ExerciseRunOutcome,
  type ExerciseSetProblem,
  type ExerciseSetProps,
  type ExerciseSetState,
} from "./components/ExerciseSet";
export {
  DesignDrill,
  createDefaultDesignDrillState,
  type DesignDecisionCardDef,
  type DesignDecisionOptionDef,
  type DesignDrillProps,
  type DesignDrillState,
  type DesignEstimatorFormulaDef,
  type DesignEstimatorInputDef,
} from "./components/DesignDrill";
export {
  evaluateEstimatorExpression,
  formatEstimatorValue,
} from "./estimatorMath";
export {
  SYNTAX_TOKEN_VAR,
  detectLanguage,
  formatCompactCodeBlock,
  formatLanguageLabel,
  normalizeLanguage,
  tokenizeCode,
  tokenizeCodeLines,
  type CodeToken,
  type SupportedLanguage,
  type SyntaxTokenKind,
} from "./syntax";
