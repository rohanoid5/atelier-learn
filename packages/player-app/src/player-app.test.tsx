import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "./App";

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
  });
});
