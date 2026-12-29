import { invoke } from "@tauri-apps/api/core";
import type { LessonBlock } from "@atelier/schema";
import { isDesktopRuntime } from "./runtime";
import type { TauriInvokeFn } from "./compiler";

export type CliAgentMode = "claude" | "opencode" | "codex";
export type AuthMode = "github-copilot" | CliAgentMode | "byok";
export type ByokProviderKind = "anthropic" | "openai" | "gemini" | "ollama";

export function isCliAgentMode(mode: AuthMode): mode is CliAgentMode {
  return mode === "claude" || mode === "opencode" || mode === "codex";
}

export interface ProviderSettings {
  authMode: AuthMode;
  byokProvider: ByokProviderKind;
  model: string;
  endpointUrl?: string;
}

export interface SaveProviderInput {
  authMode: AuthMode;
  byokProvider: ByokProviderKind;
  model: string;
  endpointUrl?: string;
  apiKey?: string;
}

export interface CopilotAuthStatus {
  cliFound: boolean;
  cliPath?: string | null;
  authenticated: boolean;
  login?: string | null;
  statusMessage: string;
}

export interface CliAgentStatus {
  cliFound: boolean;
  cliPath?: string | null;
  version?: string | null;
  authenticated: boolean;
  statusMessage: string;
  installHint: string;
}

export interface ProviderStatusResponse {
  settings: ProviderSettings;
  hasStoredSecret: boolean;
  storedSecretAccount: string;
  copilot: CopilotAuthStatus;
  claude?: CliAgentStatus;
  opencode?: CliAgentStatus;
  codex?: CliAgentStatus;
  /** Set in the browser, where installed tools and sign-in cannot be checked. */
  desktopOnly?: true;
}

export const CLI_AGENT_META: Record<
  CliAgentMode,
  {
    label: string;
    shortHint: string;
    binary: string;
    keychainAccount: string;
    defaultModel: string;
    modelPlaceholder: string;
    installHint: string;
    supportsOptionalApiKey: boolean;
    apiKeyLabel: string;
    apiKeyPlaceholder: string;
  }
> = {
  claude: {
    label: "Claude Code",
    shortHint: "Local claude CLI agent",
    binary: "claude",
    keychainAccount: "cli:claude",
    defaultModel: "claude-sonnet-4-5",
    modelPlaceholder: "claude-sonnet-4-5 or sonnet",
    installHint: "npm i -g @anthropic-ai/claude-code",
    supportsOptionalApiKey: true,
    apiKeyLabel: "Optional ANTHROPIC_API_KEY (leave blank for local Claude login)",
    apiKeyPlaceholder: "sk-ant-... (optional)",
  },
  opencode: {
    label: "OpenCode",
    shortHint: "Local opencode CLI agent",
    binary: "opencode",
    keychainAccount: "cli:opencode",
    defaultModel: "",
    modelPlaceholder: "provider/model (or blank for OpenCode default)",
    installHint: "npm i -g opencode-ai",
    supportsOptionalApiKey: false,
    apiKeyLabel: "Managed via opencode auth login",
    apiKeyPlaceholder: "",
  },
  codex: {
    label: "Codex",
    shortHint: "Local codex CLI agent",
    binary: "codex",
    keychainAccount: "cli:codex",
    defaultModel: "gpt-5.3-codex",
    modelPlaceholder: "gpt-5.3-codex",
    installHint: "npm i -g @openai/codex",
    supportsOptionalApiKey: true,
    apiKeyLabel: "Optional OPENAI_API_KEY (leave blank for local Codex login)",
    apiKeyPlaceholder: "sk-... (optional)",
  },
};

export function formatActiveProviderLabel(
  status: ProviderStatusResponse | null,
): string {
  if (!status) return "Loading…";
  if (status.desktopOnly) return "Coding agent";
  const { authMode, byokProvider, model } = status.settings;
  const trimmedModel = model.trim();
  if (authMode === "github-copilot") {
    if (status.copilot.authenticated) {
      const user = status.copilot.login ? ` (@${status.copilot.login})` : "";
      return `GitHub Copilot${user}${trimmedModel ? ` · ${trimmedModel}` : ""}`;
    }
    return "GitHub Copilot (sign-in required)";
  }
  if (isCliAgentMode(authMode)) {
    const meta = CLI_AGENT_META[authMode];
    const cliStatus = status[authMode];
    const modelSuffix = trimmedModel ? ` · ${trimmedModel}` : "";
    if (cliStatus && !cliStatus.cliFound) {
      return `${meta.label} (CLI not installed)`;
    }
    if (cliStatus && !cliStatus.authenticated && !status.hasStoredSecret) {
      return `${meta.label} (sign-in required)`;
    }
    return `${meta.label}${modelSuffix}`;
  }
  if (!status.hasStoredSecret && byokProvider !== "ollama") {
    return `${BYOK_PROVIDER_DEFAULTS[byokProvider].label} (API key required)`;
  }
  return `${BYOK_PROVIDER_DEFAULTS[byokProvider].label} · ${trimmedModel || BYOK_PROVIDER_DEFAULTS[byokProvider].defaultModel}`;
}

export interface CopilotOAuthResult {
  started: boolean;
  authenticated: boolean;
  login?: string | null;
  message: string;
  commandHint?: string | null;
}

export interface ProviderTestResult {
  providerLabel: string;
  elapsedMs: number;
}

export interface ProviderModelOption {
  id: string;
  name: string;
  category?: string;
}

export interface ListModelsRequest {
  authMode: AuthMode;
  byokProvider: ByokProviderKind;
  endpointUrl?: string;
  apiKey?: string;
}

export interface TeachBackChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface TeachBackTurnRequest {
  slug: string;
  nodeId: string;
  nodeTitle: string;
  persona: string;
  openingChallenge: string;
  edgeCaseProbes: string[];
  rubricKeyPoints: string[];
  history: TeachBackChatMessage[];
  userMessage: string;
}

export interface TeachBackTurnResponse {
  reply: string;
  coveredRubricIndices: number[];
  providerLabel: string;
  masteryReady: boolean;
}

export type MentorStance =
  | "socratic"
  | "explain"
  | "review"
  | "generate-exercise";

export interface MentorCodeBuffer {
  label: string;
  runtime: string;
  code: string;
  modified: boolean;
  passedCount: number;
  totalCount: number;
  failedAssertions: string[];
}

export interface MentorProjectContext {
  projectId: string;
  projectTitle: string;
  milestoneId: string;
  milestoneTitle: string;
  milestoneBrief: string;
  acceptanceChecks: string[];
  rubric: string[];
  lastTestPassed?: boolean;
  lastTestOutput?: string;
  lastAuditSummary?: string;
}

export interface MentorLearnerProfile {
  masteredConcepts: string[];
  misconceptions: string[];
  explanationDepth: "concise" | "balanced" | "in-depth";
}

export interface NodeTutorCitation {
  id: string;
  sourceType: string;
  title: string;
  timestamp: string;
  status: string;
  conflictNote?: string;
}

export interface NodeTutorRequest {
  slug: string;
  nodeId: string;
  nodeTitle: string;
  proseContext: string;
  liveParams: Record<string, number>;
  citations: NodeTutorCitation[];
  history: TeachBackChatMessage[];
  question: string;
  stance?: MentorStance;
  codeBuffers?: MentorCodeBuffer[];
  projectMilestone?: MentorProjectContext;
  learnerProfile?: MentorLearnerProfile;
}

export interface NodeTutorResponse {
  reply: string;
  citedIds: string[];
  providerLabel: string;
  generatedBlock?: LessonBlock;
  generatedBlockError?: string;
}

export const BYOK_PROVIDER_DEFAULTS: Record<
  ByokProviderKind,
  {
    label: string;
    defaultModel: string;
    defaultEndpoint: string;
    requiresApiKey: boolean;
    keyPlaceholder: string;
  }
> = {
  anthropic: {
    label: "Anthropic",
    defaultModel: "claude-sonnet-4-5",
    defaultEndpoint: "https://api.anthropic.com",
    requiresApiKey: true,
    keyPlaceholder: "sk-ant-...",
  },
  openai: {
    label: "OpenAI",
    defaultModel: "gpt-4.1",
    defaultEndpoint: "https://api.openai.com/v1",
    requiresApiKey: true,
    keyPlaceholder: "sk-...",
  },
  gemini: {
    label: "Gemini / Compatible",
    defaultModel: "gemini-2.5-pro",
    defaultEndpoint: "https://generativelanguage.googleapis.com/v1beta/openai",
    requiresApiKey: true,
    keyPlaceholder: "AIza... or compatible bearer key",
  },
  ollama: {
    label: "Local Ollama",
    defaultModel: "qwen2.5-coder:14b",
    defaultEndpoint: "http://localhost:11434",
    requiresApiKey: false,
    keyPlaceholder: "Optional bearer token for proxied Ollama",
  },
};

export interface AiProviderAdapter {
  readonly mode: "tauri" | "browser-dev";
  getStatus(): Promise<ProviderStatusResponse>;
  saveConfig(input: SaveProviderInput): Promise<ProviderStatusResponse>;
  deleteSecret(account: string): Promise<ProviderStatusResponse>;
  triggerCopilotOAuth(): Promise<CopilotOAuthResult>;
  /** Sends one tiny prompt through the saved provider. Rejects when it does not answer. */
  testConnection(): Promise<ProviderTestResult>;
  listModels(request: ListModelsRequest): Promise<ProviderModelOption[]>;
  sendTeachBackTurn(request: TeachBackTurnRequest): Promise<TeachBackTurnResponse>;
  askNodeTutor(request: NodeTutorRequest): Promise<NodeTutorResponse>;
}

export class TauriAiProviderAdapter implements AiProviderAdapter {
  readonly mode = "tauri" as const;
  private readonly invokeFn: TauriInvokeFn;

  constructor(invokeFn: TauriInvokeFn = invoke) {
    this.invokeFn = invokeFn;
  }

  getStatus(): Promise<ProviderStatusResponse> {
    return this.invokeFn<ProviderStatusResponse>("get_ai_provider_status");
  }

  saveConfig(input: SaveProviderInput): Promise<ProviderStatusResponse> {
    return this.invokeFn<ProviderStatusResponse>("save_ai_provider_config", {
      input,
    });
  }

  deleteSecret(account: string): Promise<ProviderStatusResponse> {
    return this.invokeFn<ProviderStatusResponse>("delete_ai_provider_secret", {
      account,
    });
  }

  triggerCopilotOAuth(): Promise<CopilotOAuthResult> {
    return this.invokeFn<CopilotOAuthResult>("trigger_copilot_oauth_signin");
  }

  testConnection(): Promise<ProviderTestResult> {
    return this.invokeFn<ProviderTestResult>("test_ai_provider");
  }

  listModels(request: ListModelsRequest): Promise<ProviderModelOption[]> {
    return this.invokeFn<ProviderModelOption[]>("list_ai_provider_models", {
      request,
    });
  }

  sendTeachBackTurn(request: TeachBackTurnRequest): Promise<TeachBackTurnResponse> {
    return this.invokeFn<TeachBackTurnResponse>("send_teach_back_turn", {
      request,
    });
  }

  askNodeTutor(request: NodeTutorRequest): Promise<NodeTutorResponse> {
    return this.invokeFn<NodeTutorResponse>("ask_node_tutor", {
      request,
    });
  }
}

export class BrowserDevAiProviderAdapter implements AiProviderAdapter {
  readonly mode = "browser-dev" as const;
  private settings: ProviderSettings = {
    authMode: "github-copilot",
    byokProvider: "anthropic",
    model: "claude-sonnet-4-5",
  };

  async getStatus(): Promise<ProviderStatusResponse> {
    const account =
      this.settings.authMode === "github-copilot"
        ? "github-copilot:oauth"
        : isCliAgentMode(this.settings.authMode)
          ? CLI_AGENT_META[this.settings.authMode].keychainAccount
          : `byok:${this.settings.byokProvider}`;

    const devCliStatus = (kind: CliAgentMode): CliAgentStatus => ({
      cliFound: false,
      cliPath: null,
      version: null,
      authenticated: false,
      statusMessage: `${CLI_AGENT_META[kind].label} CLI subprocess execution requires the Tauri v2 Desktop shell (\`pnpm tauri:dev\`).`,
      installHint: CLI_AGENT_META[kind].installHint,
    });

    return {
      settings: this.settings,
      hasStoredSecret: false,
      storedSecretAccount: account,
      copilot: {
        cliFound: false,
        authenticated: false,
        statusMessage:
          "OS Keychain vault and Copilot subprocess SDK require the Tauri v2 Desktop shell (`pnpm tauri:dev`).",
      },
      claude: devCliStatus("claude"),
      opencode: devCliStatus("opencode"),
      codex: devCliStatus("codex"),
      desktopOnly: true,
    };
  }

  async saveConfig(input: SaveProviderInput): Promise<ProviderStatusResponse> {
    this.settings = {
      authMode: input.authMode,
      byokProvider: input.byokProvider,
      model: input.model,
      endpointUrl: input.endpointUrl,
    };
    return this.getStatus();
  }

  async deleteSecret(_account: string): Promise<ProviderStatusResponse> {
    return this.getStatus();
  }

  async triggerCopilotOAuth(): Promise<CopilotOAuthResult> {
    return {
      started: false,
      authenticated: false,
      message:
        "OAuth sign-in is only available inside the Tauri Desktop Studio shell.",
      commandHint: "copilot login --web-flow",
    };
  }

  async testConnection(): Promise<ProviderTestResult> {
    throw new Error("AI providers can only be tested in the desktop app.");
  }

  async listModels(request: ListModelsRequest): Promise<ProviderModelOption[]> {
    if (request.authMode === "github-copilot") {
      return [
        { id: "claude-sonnet-4.5", name: "Claude Sonnet 4.5" },
        { id: "gpt-5.4", name: "GPT-5.4" },
      ];
    }
    if (request.authMode === "claude") {
      return [
        { id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5" },
        { id: "claude-opus-4-6", name: "Claude Opus 4.6" },
        { id: "sonnet", name: "sonnet (Claude Code alias)" },
      ];
    }
    if (request.authMode === "opencode") {
      return [
        { id: "opencode/big-pickle", name: "opencode/big-pickle" },
        { id: "anthropic/claude-sonnet-4-5", name: "anthropic/claude-sonnet-4-5" },
      ];
    }
    if (request.authMode === "codex") {
      return [
        { id: "gpt-5.3-codex", name: "GPT-5.3 Codex" },
        { id: "gpt-5.4", name: "GPT-5.4" },
        { id: "o4-mini", name: "o4-mini" },
      ];
    }
    const def = BYOK_PROVIDER_DEFAULTS[request.byokProvider];
    return [{ id: def.defaultModel, name: def.defaultModel }];
  }

  async sendTeachBackTurn(
    _request: TeachBackTurnRequest,
  ): Promise<TeachBackTurnResponse> {
    throw new Error(
      "Live teach-back requires the Tauri Desktop Studio shell.",
    );
  }

  async askNodeTutor(
    _request: NodeTutorRequest,
  ): Promise<NodeTutorResponse> {
    throw new Error(
      "Live AI Node Tutor requires the Tauri Desktop Studio shell.",
    );
  }
}

const tauriProviderSingleton = new TauriAiProviderAdapter();
const browserProviderSingleton = new BrowserDevAiProviderAdapter();
let overrideProvider: AiProviderAdapter | null = null;

export function setAiProviderAdapterForTest(
  adapter: AiProviderAdapter | null,
): void {
  overrideProvider = adapter;
}

export function getAiProviderAdapter(): AiProviderAdapter {
  if (overrideProvider) {
    return overrideProvider;
  }
  return isDesktopRuntime() ? tauriProviderSingleton : browserProviderSingleton;
}
