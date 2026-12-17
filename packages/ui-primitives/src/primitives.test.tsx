import React, { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  FaultSandbox,
  ParameterBar,
  ProvenancePopover,
  RetrievalGate,
  ScrubbableNumber,
  SimulationFrame,
} from "./index";

describe("@atelier/ui-primitives", () => {
  it("ScrubbableNumber updates via keyboard Up/Down, Shift 10x, clamping, and pointer drag", () => {
    function Harness() {
      const [val, setVal] = useState(100);
      return (
        <ScrubbableNumber
          label="Delay"
          value={val}
          onChange={setVal}
          min={50}
          max={250}
          step={10}
          dragSensitivity={5}
          unit="ms"
        />
      );
    }

    render(<Harness />);
    const spin = screen.getByRole("spinbutton", { name: "Delay" });
    expect(spin).toHaveAttribute("aria-valuenow", "100");

    fireEvent.keyDown(spin, { key: "ArrowUp" });
    expect(spin).toHaveAttribute("aria-valuenow", "110");

    fireEvent.keyDown(spin, { key: "ArrowUp", shiftKey: true });
    expect(spin).toHaveAttribute("aria-valuenow", "210");

    // Clamps at max=250
    fireEvent.keyDown(spin, { key: "ArrowUp", shiftKey: true });
    expect(spin).toHaveAttribute("aria-valuenow", "250");

    fireEvent.keyDown(spin, { key: "ArrowDown" });
    expect(spin).toHaveAttribute("aria-valuenow", "240");

    // Horizontal drag left by 25px -> -5 steps -> -50 -> 190
    fireEvent.pointerDown(spin, { pointerId: 1, button: 0, clientX: 100 });
    fireEvent.pointerMove(spin, { pointerId: 1, clientX: 75 });
    fireEvent.pointerUp(spin, { pointerId: 1, clientX: 75 });
    expect(spin).toHaveAttribute("aria-valuenow", "190");
  });

  it("SimulationFrame and ParameterBar wire step/reset controls and live parameters", () => {
    const onReset = vi.fn();
    const onStep = vi.fn();
    const onChange = vi.fn();

    render(
      <SimulationFrame
        title="Wavefront"
        stepIndex={3}
        onStep={onStep}
        onReset={onReset}
        controls={
          <ParameterBar
            parameters={[
              {
                id: "jitter",
                label: "Jitter",
                value: 50,
                onChange,
                min: 0,
                max: 100,
                step: 5,
                unit: "%",
              },
            ]}
            readouts={[{ label: "Peak", value: "12 req", tone: "pass" }]}
          />
        }
      >
        <div>Stage content</div>
      </SimulationFrame>,
    );

    expect(screen.getByText("03")).toBeInTheDocument();
    expect(screen.getByText("12 req")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Step forward" }));
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(onStep).toHaveBeenCalledTimes(1);
    expect(onReset).toHaveBeenCalledTimes(1);

    const spin = screen.getByRole("spinbutton", { name: "Jitter" });
    fireEvent.keyDown(spin, { key: "ArrowUp" });
    expect(onChange).toHaveBeenCalledWith(55);
  });

  it("ProvenancePopover renders editorial sidenote and opens monospace diff chip popover", () => {
    render(
      <ProvenancePopover
        marker={1}
        citation={{
          id: "c1",
          sourceType: "slack",
          title: "Slack #inc-402 retry override",
          timestamp: "2026-11-04T19:00:00Z",
          status: "tribal-override",
          conflictNote: "Cap retries at 3",
        }}
        supersedes={{
          id: "c0",
          sourceType: "confluence",
          title: "Old 2024 Retry Spec",
          timestamp: "2024-03-18T10:00:00Z",
          status: "superseded-by-newer",
        }}
      />,
    );

    expect(screen.getByLabelText("Margin provenance 1")).toBeInTheDocument();
    const chip = screen.getByRole("button", {
      name: /Provenance: SLACK 2026-11-04/i,
    });
    fireEvent.click(chip);
    const dialog = screen.getByRole("dialog", {
      name: "Source provenance details",
    });
    expect(dialog).toHaveTextContent("Cap retries at 3");
    expect(dialog).toHaveTextContent("Old 2024 Retry Spec");
  });

  it("RetrievalGate provides misconception diagnosis and verifies correct recall", () => {
    const onAnswer = vi.fn();
    render(
      <RetrievalGate
        timing="pre-test"
        prompt="Why add full jitter?"
        correctOptionId="b"
        onAnswer={onAnswer}
        options={[
          {
            id: "a",
            label: "To increase retries",
            diagnosticFeedback: "Incorrect: jitter spreads timing, not count.",
          },
          {
            id: "b",
            label: "To desynchronize retry spikes",
            diagnosticFeedback: "Correct: breaks synchronized thundering herds.",
          },
        ]}
      />,
    );

    fireEvent.click(screen.getByText("To increase retries"));
    expect(screen.getByRole("status")).toHaveTextContent(
      "Incorrect: jitter spreads timing, not count.",
    );
    expect(onAnswer).toHaveBeenLastCalledWith({
      selectedId: "a",
      correct: false,
      attempts: 1,
    });

    fireEvent.click(screen.getByText("To desynchronize retry spikes"));
    expect(screen.getByRole("status")).toHaveTextContent(
      "Correct: breaks synchronized thundering herds.",
    );
    expect(onAnswer).toHaveBeenLastCalledWith({
      selectedId: "b",
      correct: true,
      attempts: 2,
    });
  });

  it("FaultSandbox progressively reveals 3-rung hints and runs assertions", () => {
    const onPass = vi.fn();
    render(
      <FaultSandbox
        runtime="json-payload"
        scenarioTitle="Fix retry cap"
        brokenCode='{"maxRetries": 6}'
        hintLadder={["Symptom hint", "Invariant hint", "Fix hint"]}
        assertionsDescription="Set maxRetries <= 3"
        onPass={onPass}
        runAssertions={(code) => {
          const parsed = JSON.parse(code) as { maxRetries: number };
          return [
            {
              id: "cap",
              label: "Retry cap",
              passed: parsed.maxRetries <= 3,
              message: parsed.maxRetries <= 3 ? "OK" : "Too high",
              durationMs: 0.4,
            },
          ];
        }}
      />,
    );

    // Reveal hints progressively 1 -> 2 -> 3
    expect(screen.queryByText("Symptom hint")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reveal Hint (1/3)" }));
    expect(screen.getByText("Symptom hint")).toBeInTheDocument();
    expect(screen.queryByText("Invariant hint")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reveal Hint (2/3)" }));
    expect(screen.getByText("Invariant hint")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reveal Hint (3/3)" }));
    expect(screen.getByText("Fix hint")).toBeInTheDocument();

    // Run on broken baseline -> fail
    fireEvent.click(screen.getByRole("button", { name: "Run Assertions" }));
    expect(screen.getByText("0/1 PASS · RUN 01")).toBeInTheDocument();
    expect(onPass).not.toHaveBeenCalled();

    // Edit to fix -> pass
    const editor = screen.getByLabelText("Fix retry cap code editor");
    fireEvent.change(editor, { target: { value: '{"maxRetries": 3}' } });
    fireEvent.click(screen.getByRole("button", { name: "Run Assertions" }));
    expect(screen.getByText("1/1 PASS · RUN 02")).toBeInTheDocument();
    expect(onPass).toHaveBeenCalledWith('{"maxRetries": 3}');
  });
});
