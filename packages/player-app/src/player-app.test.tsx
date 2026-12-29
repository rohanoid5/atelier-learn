import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { EMPTY_FLAG_STATE, initializeFlags } from "./flags";
import { loadDraft } from "./intake/request";
import { setCourseRegistrySource } from "./runtime/courseRegistry";

describe("@atelier/player-app", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState(null, "", "/kitchen-sink");
    document.documentElement.dataset.design = "editorial";
    document.documentElement.dataset.mode = "light";
  });

  it("toggles design language and light/dark mode via hotkeys 1, 2, 3, and D", () => {
    render(<App />);
    expect(document.documentElement.dataset.design).toBe("editorial");
    expect(document.documentElement.dataset.mode).toBe("light");

    fireEvent.keyDown(window, { key: "2" });
    expect(document.documentElement.dataset.design).toBe("instrument");

    fireEvent.keyDown(window, { key: "d" });
    expect(document.documentElement.dataset.mode).toBe("dark");

    fireEvent.keyDown(window, { key: "3" });
    expect(document.documentElement.dataset.design).toBe("spatial");

    fireEvent.keyDown(window, { key: "1" });
    expect(document.documentElement.dataset.design).toBe("editorial");
  });

  it("supports InstrumentLayout J/K navigation and collapsible rail", () => {
    window.history.replaceState(null, "", "/kitchen-sink?design=instrument");
    render(<App />);

    expect(
      screen.getByRole("heading", {
        name: "Retry Amplification & Jitter Wavefronts",
      }),
    ).toBeInTheDocument();

    // J advances to N-02
    fireEvent.keyDown(window, { key: "j" });
    expect(
      screen.getByRole("heading", {
        name: "Pre-Test & Interleaved Recall Gates",
      }),
    ).toBeInTheDocument();

    // K returns to N-01
    fireEvent.keyDown(window, { key: "k" });
    expect(
      screen.getByRole("heading", {
        name: "Retry Amplification & Jitter Wavefronts",
      }),
    ).toBeInTheDocument();

    // Toggle left command rail
    const collapseBtn = screen.getByRole("button", { name: "Collapse left rail" });
    fireEvent.click(collapseBtn);
    expect(
      screen.getByRole("button", { name: "Expand left rail" }),
    ).toBeInTheDocument();
  });

  it("does not trigger design hotkeys while typing inside FaultSandbox textarea", () => {
    window.history.replaceState(null, "", "/kitchen-sink?design=editorial");
    render(<App />);

    const editor = screen.getByLabelText(
      /Patch payments-edge retry policy for #inc-402 compliance code editor/i,
    );
    fireEvent.keyDown(editor, { key: "2" });
    fireEvent.keyDown(editor, { key: "d" });

    expect(document.documentElement.dataset.design).toBe("editorial");
    expect(document.documentElement.dataset.mode).toBe("light");
  });

  it("expands and collapses inline node sheets in SpatialLayout", () => {
    window.history.replaceState(null, "", "/kitchen-sink?design=spatial");
    render(<App />);

    // Initial active node N-01 is expanded as a sheet
    expect(
      screen.getByLabelText(/Expanded node sheet: Retry Amplification/i),
    ).toBeInTheDocument();

    // Collapse it, then click N-03 card to expand FaultSandbox inline
    fireEvent.click(screen.getByRole("button", { name: "Collapse" }));
    expect(
      screen.queryByLabelText(/Expanded node sheet: Retry Amplification/i),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Fault-Injection Retry Policy Sandbox"));
    expect(
      screen.getByLabelText(/Expanded node sheet: Fault-Injection Retry Policy Sandbox/i),
    ).toBeInTheDocument();

    // Spatial DAG cards replace raw (x, y) coordinates with mastery & prerequisite readiness
    expect(screen.queryByText(/\(\d+,\s*\d+\)/)).not.toBeInTheDocument();

    // Spatial filter chips narrow visible matches cleanly
    fireEvent.click(screen.getByRole("button", { name: "Mastered" }));
    expect(screen.getByText(/NODES 00\/05/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(screen.getByText(/NODES 05\/05/)).toBeInTheDocument();
  });

  describe("study studio intake", () => {
    beforeEach(() => {
      window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
      setCourseRegistrySource({ manifests: {}, widgets: {} });
    });
    afterEach(() => {
      cleanup();
      setCourseRegistrySource(null);
      initializeFlags("stable", EMPTY_FLAG_STATE);
      vi.unstubAllGlobals();
    });

    it("restores a compact request and keeps explicit choices when the goal changes", async () => {
      initializeFlags("dev", EMPTY_FLAG_STATE);
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ courses: [] }))));
      window.history.replaceState(null, "", "/new");
      render(<App />);
      expect(screen.queryByRole("slider", { name: "Teach-Back weight" })).not.toBeInTheDocument();
      fireEvent.change(screen.getByLabelText("Topic"), { target: { value: "Stream recovery" } });
      fireEvent.click(screen.getByRole("radio", { name: /On-call readiness/ }));
      fireEvent.click(screen.getByText(/Repositories, files/));
      const repo = screen.getByLabelText("GitHub repos");
      fireEvent.change(repo, { target: { value: "https://github.com/example/service" } });
      fireEvent.keyDown(repo, { key: "Enter" });
      fireEvent.click(screen.getByRole("button", { name: "Advanced options" }));
      expect(screen.getByRole("radio", { name: /Precision Instrument/ })).toHaveAttribute("aria-checked", "true");
      fireEvent.change(screen.getByRole("slider", { name: "Teach-Back weight" }), { target: { value: "60" } });
      fireEvent.click(screen.getByRole("radio", { name: /Spatial Studio/ }));
      fireEvent.click(screen.getByRole("link", { name: "Library" }));
      expect(await screen.findByRole("button", { name: "Resume draft" })).toBeVisible();
      fireEvent.click(screen.getByRole("link", { name: "New Course" }));
      expect(screen.getByLabelText("Topic")).toHaveValue("Stream recovery");
      fireEvent.click(screen.getByRole("radio", { name: /Exam mastery/ }));
      expect(loadDraft()).toMatchObject({
        githubRepos: ["example/service"],
        preferredStudio: "spatial",
        weights: { "teach-back": 60 },
      });
      fireEvent.click(screen.getByRole("button", { name: "Reset form" }));
      expect(screen.getByLabelText("Topic")).toHaveValue("");
      expect(loadDraft().githubRepos).toEqual([]);
    });

    it("saves a valid compact request without opening the advanced panel", async () => {
      initializeFlags("dev", EMPTY_FLAG_STATE);
      const save = vi.fn(async (_url: string, _init?: RequestInit) =>
        new Response(JSON.stringify({ path: "courses/raft/request.json" }), { status: 201 }));
      vi.stubGlobal("fetch", save);
      window.history.replaceState(null, "", "/new");
      render(<App />);
      fireEvent.change(screen.getByLabelText("Topic"), { target: { value: "Raft" } });
      fireEvent.click(screen.getByRole("radio", { name: /On-call readiness/ }));
      fireEvent.click(screen.getByRole("button", { name: "Save request" }));
      await screen.findByLabelText("Compile command");
      const body = JSON.parse(String(save.mock.calls.find(([url]) => url === "/api/save-request")?.[1]?.body));
      expect(body).toMatchObject({
        slug: "raft", topic: "Raft", goal: "on-call-readiness", preferredStudio: "instrument",
        timeBudget: { days: 5, minutesPerDay: 45 },
      });
      expect(body).not.toHaveProperty("weightsEdited");
    });

    it("renders unified non-studio Atelier App Shell without workshop mode switcher on /, /new, and /settings", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response(JSON.stringify({ courses: [], servers: [] }), { status: 200 })),
      );
      window.history.replaceState(null, "", "/");
      render(<App />);

      const nav = screen.getByTestId("design-system-switcher");
      expect(nav).toHaveAttribute("data-surface", "app-shell");
      expect(screen.getByRole("link", { name: "Library" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      expect(screen.getByRole("link", { name: "New Course" })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Settings" })).toBeInTheDocument();
      expect(screen.queryByRole("group", { name: "Design language" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Pros/Cons" })).not.toBeInTheDocument();

      // 1/2/3 workshop hotkeys are inactive on non-studio routes, while D toggles dark mode
      fireEvent.keyDown(window, { key: "2" });
      expect(document.documentElement.dataset.design).toBe("editorial");
      fireEvent.keyDown(window, { key: "d" });
      expect(document.documentElement.dataset.mode).toBe("dark");
    });

    it("shows the intake CTA on the home empty-state and navigates to /new", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response(JSON.stringify({ courses: [] }), { status: 200 })),
      );
      window.history.replaceState(null, "", "/");
      render(<App />);

      expect(
        await screen.findByRole("heading", { name: "Start your first study studio" }),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /On-Call Incident Ready/ }));

      expect(window.location.pathname).toBe("/new");
      expect(screen.getByRole("heading", { name: "Compile a course request" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /On-Call Incident Ready/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      // Drill-heavy preset recommends Precision Instrument
      expect(screen.getByRole("radio", { name: /Precision Instrument.*Recommended/ })).toHaveAttribute(
        "aria-checked",
        "true",
      );
    });

    it("keeps the mode mix at 100% and posts a valid request to the disk bridge", async () => {
      const fetchMock = vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              path: "courses/raft-consensus/request.json",
              compileCommand: "@curriculum-compiler Compile courses/raft-consensus/request.json",
            }),
            { status: 201 },
          ),
      );
      vi.stubGlobal("fetch", fetchMock);
      const writeText = vi.fn(async () => undefined);
      Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
      window.history.replaceState(null, "", "/new");
      render(<App />);

      fireEvent.change(screen.getByLabelText("Topic"), { target: { value: "Raft Consensus" } });
      expect(screen.getByLabelText("Slug")).toHaveValue("raft-consensus");

      fireEvent.change(screen.getByRole("slider", { name: "Teach-Back weight" }), {
        target: { value: "60" },
      });
      const mix = screen.getByRole("region", { name: "Mode mix readouts" });
      expect(mix).toHaveTextContent("Total100%");
      expect(mix).toHaveTextContent("PresetCustom");

      fireEvent.click(screen.getByRole("radio", { name: /Spatial Studio/ }));
      fireEvent.click(screen.getByRole("button", { name: /Save courses\/raft-consensus/ }));

      await waitFor(() =>
        expect(writeText).toHaveBeenCalledWith(
          "@curriculum-compiler Compile courses/raft-consensus/request.json",
        ),
      );
      const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe("/api/save-request");
      const body = JSON.parse(String(init.body));
      expect(body.preferredStudio).toBe("spatial");
      expect(body.modeWeights["teach-back"]).toBe(60);
      // Selecting a course's default workshop mode must not mutate the unified non-studio App Shell
      expect(document.documentElement.dataset.design).toBe("editorial");
    });
  });
});
