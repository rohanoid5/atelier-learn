import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { EMPTY_FLAG_STATE, initializeFlags } from "../flags";
import { loadDraft } from "../intake/request";
import {
  setAiProviderAdapterForTest,
  setDesktopCoursesAdapterForTest,
  type AiProviderAdapter,
  type ProviderStatusResponse,
} from "../platform";
import { initializeApp } from "../platform/bootstrap";
import { scopedKey, setActiveProfile } from "../platform/profileScope";
import { setPlatformOverridesForTest } from "../platform/runtime";
import { initializeOnboarding, loadWebOnboarding } from "./onboardingState";

const invoke = vi.hoisted(() => vi.fn());
const catalogRows = vi.hoisted(() => ({ value: [] as unknown[] }));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  invoke,
}));
vi.mock("@tauri-apps/plugin-sql", () => ({
  default: {
    load: async () => ({ select: async () => catalogRows.value, execute: async () => undefined }),
  },
}));

const freshInstall = {
  channel: "beta",
  debugBuild: false,
  profile: "real",
  flags: { overrides: {}, labs: [] },
  onboarding: null,
  hasExistingSetup: false,
};

function mockBootstrap(patch: Record<string, unknown> = {}) {
  invoke.mockImplementation(async (command: string) =>
    command === "get_app_bootstrap" ? { ...freshInstall, ...patch } : undefined,
  );
}

const status: ProviderStatusResponse = {
  settings: { authMode: "github-copilot", byokProvider: "anthropic", model: "claude-sonnet-4-5" },
  hasStoredSecret: false,
  storedSecretAccount: "github-copilot:oauth",
  copilot: { cliFound: true, authenticated: true, login: "ada", statusMessage: "" },
};

function providerStub(patch: Partial<AiProviderAdapter>): AiProviderAdapter {
  return {
    mode: "tauri",
    getStatus: async () => status,
    saveConfig: async () => status,
    deleteSecret: async () => status,
    triggerCopilotOAuth: vi.fn(),
    testConnection: async () => ({ providerLabel: "GitHub Copilot SDK", elapsedMs: 5 }),
    listModels: async () => [{ id: "gpt-5", name: "GPT-5" }],
    sendTeachBackTurn: vi.fn(),
    askNodeTutor: vi.fn(),
    ...patch,
  };
}

describe("onboarding", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    catalogRows.value = [];
    invoke.mockResolvedValue(undefined);
    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: true });
    setDesktopCoursesAdapterForTest({
      listCourses: async () => [],
      readManifest: async () => null,
      readBook: async () => null,
      readChapter: async () => null,
    });
  });

  afterEach(() => {
    setPlatformOverridesForTest(null);
    setAiProviderAdapterForTest(null);
    setDesktopCoursesAdapterForTest(null);
    setActiveProfile("real");
    initializeFlags("stable", EMPTY_FLAG_STATE);
    initializeOnboarding(null);
    invoke.mockReset();
  });

  it("opens setup once on a fresh install", async () => {
    mockBootstrap();
    expect(await initializeApp()).toEqual({ firstRoute: "/welcome" });
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("save_onboarding_state", expect.anything()),
    );

    mockBootstrap({ onboarding: { version: 1 } });
    expect(await initializeApp()).toEqual({ firstRoute: null });
  });

  it("never opens setup for existing users, stable builds, or a failed start", async () => {
    mockBootstrap({ hasExistingSetup: true });
    expect((await initializeApp()).firstRoute).toBeNull();

    // Progress on a bundled sample leaves no course files or provider config behind.
    catalogRows.value = [{ slug: "kafka", topic: "Kafka", updated_at: "2026-12-01" }];
    mockBootstrap();
    expect((await initializeApp()).firstRoute).toBeNull();
    catalogRows.value = [];

    mockBootstrap({ channel: "stable" });
    expect((await initializeApp()).firstRoute).toBeNull();

    vi.spyOn(console, "error").mockImplementation(() => undefined);
    invoke.mockRejectedValue(new Error("no backend"));
    expect((await initializeApp()).firstRoute).toBeNull();
  });

  it("keeps sandbox browser storage apart from real data", async () => {
    expect(scopedKey("atelier.mode")).toBe("atelier.mode");
    mockBootstrap({ profile: "sandbox", hasExistingSetup: true });
    await initializeApp();
    expect(scopedKey("atelier.mode")).toBe("sandbox:atelier.mode");
  });

  it("lets learners test a prediction and solve a retry budget without a provider or samples", async () => {
    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: false });
    initializeFlags("dev", { overrides: { "debug-hide-samples": "on" }, labs: [] });
    window.history.replaceState(null, "", "/welcome");
    render(<App />);
    expect(screen.queryByRole("slider", { name: /Retries/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "300 ms" }));
    expect(screen.getByText(/three equal waits/)).toBeVisible();
    const slider = screen.getByRole("slider", { name: /Retries/ });
    fireEvent.change(slider, { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Check my answer" }));
    expect(screen.getByText(/over budget/)).toBeVisible();
    expect(loadWebOnboarding()?.completedSteps ?? []).not.toContain("look-around");
    fireEvent.change(slider, { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Check my answer" }));
    expect(screen.getByText(/Four retries fit/)).toBeVisible();
    expect(loadWebOnboarding()?.completedSteps).toContain("look-around");
  });

  it("offers browser learners a lesson instead of a desktop-only connection step", async () => {
    setPlatformOverridesForTest({ appTarget: "desktop", isTauri: false });
    initializeFlags("dev", EMPTY_FLAG_STATE);
    window.history.replaceState(null, "", "/welcome");
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Try a lesson" })).toBeVisible();
    expect(screen.queryByText("Connect an AI provider")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Create your first course/ }));
    expect(screen.getByText(/your coding agent to compile/)).toBeVisible();
  });

  it("finishes the provider step only after a real reply, and picks an available model", async () => {
    initializeFlags("beta", EMPTY_FLAG_STATE);
    const testConnection = vi
      .fn<AiProviderAdapter["testConnection"]>()
      .mockRejectedValueOnce(new Error("Not signed in"))
      .mockResolvedValue({ providerLabel: "GitHub Copilot SDK", elapsedMs: 5 });
    const saveConfig = vi.fn<AiProviderAdapter["saveConfig"]>(async () => status);
    setAiProviderAdapterForTest(providerStub({ testConnection, saveConfig }));
    window.history.replaceState(null, "", "/welcome");
    render(<App />);

    expect(screen.getByRole("heading", { name: "Try a lesson" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /Connect an AI provider/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Connect" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not signed in");
    expect(screen.queryByText(/^Connected:/)).not.toBeInTheDocument();
    expect(saveConfig.mock.calls[0]?.[0].model).toBe("gpt-5");

    fireEvent.click(screen.getByRole("button", { name: "Connect" }));
    expect(await screen.findByText("Connected: GitHub Copilot SDK")).toBeInTheDocument();
  });

  it("opens New Course with the chosen format and topic filled in", async () => {
    initializeFlags("beta", EMPTY_FLAG_STATE);
    setAiProviderAdapterForTest(providerStub({}));
    window.history.replaceState(null, "", "/welcome");
    render(<App />);
    await screen.findByRole("heading", { name: "Try a lesson" });

    fireEvent.click(screen.getByRole("button", { name: /Create your first course/ }));
    fireEvent.click(screen.getByRole("radio", { name: /Interactive Book/ }));
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Operating systems from scratch" }));
    });

    expect(window.location.pathname).toBe("/new");
    expect(loadDraft()).toMatchObject({
      format: "book",
      topic: "Operating systems from scratch",
      slug: "operating-systems-from-scratch",
    });
  });

  it("hides setup and the debug page in a stable release build", async () => {
    mockBootstrap({ channel: "stable", hasExistingSetup: true });
    await initializeApp();
    for (const route of ["/welcome", "/debug"]) {
      window.history.replaceState(null, "", route);
      const view = render(<App />);
      expect(screen.getByRole("heading", { name: `Route not found: ${route}` })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Debug" })).not.toBeInTheDocument();
      view.unmount();
    }
  });
});
