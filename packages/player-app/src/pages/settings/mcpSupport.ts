import { CLI_AGENT_META, isCliAgentMode, type AuthMode } from "../../platform";

/** Explains when saved MCP servers will not reach a compile. `null` when they will. */
export function mcpSupportNote(
  authMode: AuthMode | null | undefined,
  flagValue: string,
): string | null {
  if (!authMode) return null;
  if (flagValue === "off") {
    return "Servers are saved here, but compiles in this version do not use them yet.";
  }
  if (authMode === "byok") {
    return "API key and Ollama providers cannot use MCP servers. Choose GitHub Copilot or OpenCode to compile from them.";
  }
  const untested = isCliAgentMode(authMode) && authMode !== "opencode";
  if (untested && flagValue !== "all") {
    return `${CLI_AGENT_META[authMode].label} cannot use these servers yet. GitHub Copilot and OpenCode can.`;
  }
  return null;
}
