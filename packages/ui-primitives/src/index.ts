export { ScrubbableNumber, type ScrubbableNumberProps } from "./components/ScrubbableNumber";
export { SimulationFrame, type SimulationFrameProps } from "./components/SimulationFrame";
export {
  ParameterBar,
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
