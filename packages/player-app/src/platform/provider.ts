import { invoke } from "@tauri-apps/api/core";
import { isDesktopRuntime } from "./runtime";
import type { TauriInvokeFn } from "./compiler";

export type AuthMode = "github-copilot" | "byok";
export type ByokProviderKind = "anthropic" | "openai" | "gemini" | "ollama";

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

export interface ProviderStatusResponse {
  settings: ProviderSettings;
  hasStoredSecret: boolean;
  storedSecretAccount: string;
  copilot: CopilotAuthStatus;
}

export interface CopilotOAuthResult {
  started: boolean;
  authenticated: boolean;
  login?: string | null;
  message: string;
  commandHint?: string | null;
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

export interface FeynmanChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface FeynmanTurnRequest {
  slug: string;
  nodeId: string;
  nodeTitle: string;
  persona: string;
  openingChallenge: string;
  edgeCaseProbes: string[];
  rubricKeyPoints: string[];
  history: FeynmanChatMessage[];
  userMessage: string;
}

export interface FeynmanTurnResponse {
  reply: string;
  coveredRubricIndices: number[];
  providerLabel: string;
  masteryReady: boolean;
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
  listModels(request: ListModelsRequest): Promise<ProviderModelOption[]>;
  sendFeynmanTurn(request: FeynmanTurnRequest): Promise<FeynmanTurnResponse>;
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

  listModels(request: ListModelsRequest): Promise<ProviderModelOption[]> {
    return this.invokeFn<ProviderModelOption[]>("list_ai_provider_models", {
      request,
    });
  }

  sendFeynmanTurn(request: FeynmanTurnRequest): Promise<FeynmanTurnResponse> {
    return this.invokeFn<FeynmanTurnResponse>("send_feynman_turn", {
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
    return {
      settings: this.settings,
      hasStoredSecret: false,
      storedSecretAccount:
        this.settings.authMode === "github-copilot"
          ? "github-copilot:oauth"
          : `byok:${this.settings.byokProvider}`,
      copilot: {
        cliFound: false,
        authenticated: false,
        statusMessage:
          "OS Keychain vault and Copilot subprocess SDK require the Tauri v2 Desktop shell (`pnpm tauri:dev`).",
      },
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

  async listModels(request: ListModelsRequest): Promise<ProviderModelOption[]> {
    if (request.authMode === "github-copilot") {
      return [
        { id: "claude-sonnet-4.5", name: "Claude Sonnet 4.5" },
        { id: "gpt-5.4", name: "GPT-5.4" },
      ];
    }
    const def = BYOK_PROVIDER_DEFAULTS[request.byokProvider];
    return [{ id: def.defaultModel, name: def.defaultModel }];
  }

  async sendFeynmanTurn(
    _request: FeynmanTurnRequest,
  ): Promise<FeynmanTurnResponse> {
    throw new Error(
      "Live Feynman Challenger requires the Tauri Desktop Studio shell.",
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
