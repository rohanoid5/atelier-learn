import React, { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  CodeSnippet,
  DesignDrill,
  ExerciseSet,
  FaultSandbox,
  InlineFormattedText,
  ParameterBar,
  ProvenancePopover,
  RetrievalGate,
  ScrubbableNumber,
  SimulationFrame,
  WorkedExampleStepper,
  evaluateEstimatorExpression,
  tokenizeCode,
  type FaultSandboxState,
  type RetrievalGateState,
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

  it("supports controlled hoisted state in RetrievalGate and FaultSandbox across remounts", () => {
    const onEditorFocus = vi.fn();

    function ControlledHarness() {
      const [shellKey, setShellKey] = useState(0);
      const [gateState, setGateState] = useState<RetrievalGateState>({
        selectedId: null,
        attempts: 0,
        revealed: false,
      });
      const [sandboxState, setSandboxState] = useState<FaultSandboxState>({
        code: '{"retries": 6}',
        revealedHints: 0,
        results: null,
        runCount: 0,
      });

      return (
        <div>
          <button type="button" onClick={() => setShellKey((k) => k + 1)}>
            Remount Shell
          </button>
          <div key={shellKey}>
            <RetrievalGate
              timing="interleaved-check"
              prompt="Which option is safe?"
              correctOptionId="ok"
              state={gateState}
              onStateChange={setGateState}
              options={[
                { id: "ok", label: "Bounded retries", diagnosticFeedback: "Verified." },
                { id: "no", label: "Infinite retries", diagnosticFeedback: "Unsafe." },
              ]}
            />
            <FaultSandbox
              runtime="json-payload"
              scenarioTitle="Hoisted sandbox"
              brokenCode='{"retries": 6}'
              hintLadder={["Hint 1", "Hint 2"]}
              assertionsDescription="Modify retries"
              state={sandboxState}
              onStateChange={setSandboxState}
              onEditorFocus={onEditorFocus}
            />
          </div>
        </div>
      );
    }

    render(<ControlledHarness />);
    fireEvent.click(screen.getByText("Bounded retries"));
    const editor = screen.getByLabelText("Hoisted sandbox code editor");
    fireEvent.focus(editor);
    fireEvent.change(editor, { target: { value: '{"retries": 2}' } });
    fireEvent.click(screen.getByRole("button", { name: "Reveal Hint (1/2)" }));

    // Force full child remount (simulating layout shell switch)
    fireEvent.click(screen.getByRole("button", { name: "Remount Shell" }));

    expect(onEditorFocus).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Verified.")).toBeInTheDocument();
    expect(screen.getByLabelText("Hoisted sandbox code editor")).toHaveValue(
      '{"retries": 2}',
    );
    expect(screen.getByText("Hint 1")).toBeInTheDocument();
  });

  it("tokenizes Rust lifetimes/macros, Java annotations/scientific notation, TypeScript, and JSON accurately", () => {
    const rustTokens = tokenizeCode(
      `fn first<'L1>(s: &'L1 str) { println!("hi"); }`,
      "rust",
    );
    expect(rustTokens.some((t) => t.kind === "keyword" && t.value === "fn")).toBe(true);
    expect(rustTokens.some((t) => t.kind === "type" && t.value === "'L1")).toBe(true);
    expect(rustTokens.some((t) => t.kind === "function" && t.value === "println!")).toBe(true);
    expect(rustTokens.some((t) => t.kind === "string" && t.value === '"hi"')).toBe(true);

    const javaTokens = tokenizeCode(
      `@Override public enum Planet { EARTH(5.976e24); }`,
      "java",
    );
    expect(javaTokens.some((t) => t.kind === "type" && t.value === "@Override")).toBe(true);
    expect(javaTokens.some((t) => t.kind === "keyword" && t.value === "enum")).toBe(true);
    expect(javaTokens.some((t) => t.kind === "number" && t.value === "5.976e24")).toBe(true);

    const jsonTokens = tokenizeCode(`{"maxRetries": 6, "ok": true}`, "json");
    expect(jsonTokens.some((t) => t.kind === "property" && t.value === '"maxRetries"')).toBe(true);
    expect(jsonTokens.some((t) => t.kind === "number" && t.value === "6")).toBe(true);
    expect(jsonTokens.some((t) => t.kind === "keyword" && t.value === "true")).toBe(true);
  });

  it("CodeSnippet renders syntax tokens, custom startLine, highlight/error lines, and annotations", () => {
    const { container } = render(
      <CodeSnippet
        language="rust"
        title="NLL Borrow Check"
        startLine={0}
        highlightLines={[1]}
        errorLines={[3]}
        annotations={{ 3: "E0502 conflict" }}
        code={[
          'let mut s = String::from("hello");',
          "let word = first_word(&s);",
          "metrics.tick();",
          "s.clear();",
        ].join("\n")}
      />,
    );

    expect(screen.getByText("RUST")).toBeInTheDocument();
    expect(screen.getByText("NLL Borrow Check")).toBeInTheDocument();
    expect(screen.getByText("E0502 conflict")).toBeInTheDocument();
    expect(container.querySelectorAll(".al-tok--keyword").length).toBeGreaterThan(0);
    expect(container.querySelector('.al-code__line[data-highlight="true"]')).not.toBeNull();
    expect(container.querySelector('.al-code__line[data-error="true"]')).not.toBeNull();
  });

  it("InlineFormattedText strips raw backticks, formats multi-statement quiz prompts, and highlights unbackticked code safely", () => {
    const { container, rerender } = render(
      <InlineFormattedText
        blockifyCode
        text={
          '`let mut s = String::with_capacity(16); s.push_str("hello world"); let world = &s[6..11];` What does `world` physically contain?'
        }
      />,
    );

    // No raw backticks leaked into rendered text
    expect(container.textContent).not.toContain("`");
    // Multi-statement leading snippet promoted into compact highlighted CodeSnippet
    expect(container.querySelector(".al-code--compact")).not.toBeNull();
    expect(container.querySelectorAll(".al-tok--keyword").length).toBeGreaterThan(0);
    expect(container.querySelector("code.al-inline-code")?.textContent).toBe("world");

    // Unbackticked Java calibration question + prose plural guard
    rerender(
      <InlineFormattedText
        blockifyCode
        text={
          'enum Day { MONDAY, ..., FRIDAY }. Day d = Day.valueOf("FRIDAY"); which statement covers 2 node(s)?'
        }
      />,
    );
    expect(container.querySelector(".al-code--compact")).not.toBeNull();
    // `node(s)` should NOT be highlighted as a function call
    const inlineCodes = Array.from(container.querySelectorAll("code.al-inline-code")).map(
      (el) => el.textContent,
    );
    expect(inlineCodes).not.toContain("node(s)");
  });

  it("FaultSandbox renders live syntax-highlighted backdrop synced with edits and formats assertion specs", () => {
    const { container } = render(
      <FaultSandbox
        runtime="typescript"
        scenarioTitle="Buffer view"
        brokenCode={'export const x = 0x0a;\n// comment'}
        hintLadder={["Check `this.buf.subarray(0, eol)`"]}
        assertionsDescription='parseRequestLine() deep-equals { method: "GET", path: "/health" }'
      />,
    );

    expect(screen.getByText("TYPESCRIPT")).toBeInTheDocument();
    expect(container.querySelector(".al-sandbox__highlight .al-tok--keyword")?.textContent).toBe(
      "export",
    );
    expect(container.querySelector(".al-sandbox__highlight .al-tok--comment")?.textContent).toBe(
      "// comment",
    );
    expect(container.querySelectorAll(".al-sandbox__spec code.al-inline-code").length).toBeGreaterThanOrEqual(2);

    const editor = screen.getByLabelText("Buffer view code editor");
    fireEvent.change(editor, { target: { value: 'return "patched";' } });
    expect(container.querySelector(".al-sandbox__highlight .al-tok--string")?.textContent).toBe(
      '"patched"',
    );
  });

  it("SimulationFrame automatically preserves indentation and syntax-highlights code inside SVG widgets without touching chart labels", () => {
    const mono: React.CSSProperties = {
      fontFamily: "var(--font-mono)",
      fontVariantNumeric: "tabular-nums",
    };

    const { container } = render(
      <SimulationFrame
        title="Which Lifetimes Does `impl Trait` Capture?"
        subtitle="JUPITER(1.9e+27, 7.1492e7) → this.mass, this.radius"
      >
        <svg viewBox="0 0 720 340" width="100%">
          <g transform="translate(24,30)">
            <rect width={330} height={286} rx={6} fill="var(--surface-elevated)" />
            <text x={12} y={22} fontSize={11} fill="var(--ink-secondary)" style={mono}>
              {"public enum Planet {"}
            </text>
            <text x={12} y={38} fontSize={11} fill="var(--accent-interactive)" style={mono}>
              {"  JUPITER (1.9e+27, 7.1492e7),"}
            </text>
            <text x={12} y={54} fontSize={11} fill="var(--ink-secondary)" style={mono}>
              {"    this.mass = mass;   // kg"}
            </text>
          </g>
          <text x={380} y={30} fontSize={11} fill="var(--ink-muted)" style={mono}>
            {"for (Planet p : Planet.values()) p.surfaceWeight(mass)"}
          </text>
          <text x={380} y={72} fontSize={11} fill="var(--ink-primary)" style={mono}>
            {"MERCURY"}
          </text>
          <text x={460} y={72} fontSize={11} fill="var(--ink-secondary)" style={mono}>
            {"2.53"}
          </text>
        </svg>
      </SimulationFrame>,
    );

    // Title strips raw backticks and highlights `impl Trait`
    expect(container.querySelector(".al-sim-frame__title")?.textContent).not.toContain("`");
    expect(container.querySelector(".al-sim-frame__title code.al-inline-code")?.textContent).toBe(
      "impl Trait",
    );

    const svgTexts = Array.from(container.querySelectorAll<SVGTextElement>("svg text"));
    // Line 0 ("public enum Planet {") gets syntax <tspan>s and whiteSpace: pre
    expect(svgTexts[0]?.style.whiteSpace).toBe("pre");
    const line0Tspans = Array.from(svgTexts[0]?.querySelectorAll("tspan") ?? []);
    expect(line0Tspans.some((t) => t.textContent === "public" && t.getAttribute("fill") === "var(--syntax-keyword)")).toBe(true);
    expect(line0Tspans.some((t) => t.textContent === "Planet" && t.getAttribute("fill") === "var(--syntax-type)")).toBe(true);

    // Line 1 (accent-highlighted JUPITER) preserves 2-space indentation AND keeps its accent fill
    expect(svgTexts[1]?.style.whiteSpace).toBe("pre");
    expect(svgTexts[1]?.getAttribute("fill")).toBe("var(--accent-interactive)");

    // Line 2 ("    this.mass = mass;   // kg") preserves 4-space indentation + comment alignment and highlights comment
    expect(svgTexts[2]?.style.whiteSpace).toBe("pre");
    const line2Tspans = Array.from(svgTexts[2]?.querySelectorAll("tspan") ?? []);
    expect(line2Tspans.some((t) => t.textContent === "// kg" && t.getAttribute("fill") === "var(--syntax-comment)")).toBe(true);

    // Top-right `for (Planet p : ...)` is highlighted
    const forTspans = Array.from(svgTexts[3]?.querySelectorAll("tspan") ?? []);
    expect(forTspans.some((t) => t.textContent === "for" && t.getAttribute("fill") === "var(--syntax-keyword)")).toBe(true);

    // Chart labels ("MERCURY", "2.53") are NOT tokenized as code
    expect(svgTexts[4]?.querySelectorAll("tspan").length).toBe(0);
    expect(svgTexts[5]?.querySelectorAll("tspan").length).toBe(0);
  });

  it("WorkedExampleStepper steps via buttons and arrow keys, syncing code highlights and state diffs", () => {
    const { container } = render(
      <WorkedExampleStepper
        title="Binary Search Trace"
        language="python"
        code={"lo, hi = 0, len(a) - 1\nmid = (lo + hi) // 2\nreturn mid"}
        steps={[
          {
            title: "Initialize bounds",
            explanation: "Set `lo = 0` and `hi = 7`.",
            highlightLines: [1],
            annotations: { "1": "start" },
            stateRows: [{ Var: "lo", Val: "0" }, { Var: "hi", Val: "7" }],
          },
          {
            title: "Compute midpoint",
            explanation: "Evaluate `mid = 3`.",
            highlightLines: [2],
            annotations: { "2": "mid=3" },
            stateRows: [{ Var: "lo", Val: "4" }, { Var: "hi", Val: "7" }],
            callout: "Invariant: target remains inside [lo, hi].",
          },
        ]}
      />,
    );

    expect(screen.getByText("Step 1 / 2")).toBeInTheDocument();
    expect(screen.getByText("start")).toBeInTheDocument();

    const section = screen.getByLabelText("Worked example: Binary Search Trace");
    fireEvent.keyDown(section, { key: "ArrowRight" });
    expect(screen.getByText("Step 2 / 2")).toBeInTheDocument();
    expect(screen.getByText("mid=3")).toBeInTheDocument();
    expect(screen.getByText(/Invariant: target remains/)).toBeInTheDocument();
    // `lo` mutated from 0 -> 4 so its cell is highlighted as changed
    const changedCells = Array.from(
      container.querySelectorAll('td[data-changed="true"]'),
    ).map((td) => td.textContent);
    expect(changedCells).toEqual(["4"]);

    fireEvent.keyDown(section, { key: "ArrowLeft" });
    expect(screen.getByText("Step 1 / 2")).toBeInTheDocument();
  });

  it("does not score runner outages or overwrite previous passing results", async () => {
    const change = vi.fn();
    const run = vi.fn()
      .mockResolvedValueOnce({ visible: [{ id: "one", label: "one", passed: true, message: "ok" }], hidden: [] })
      .mockRejectedValueOnce(new Error("Python unavailable"));
    render(
      <ExerciseSet
        title="Practice"
        exercises={[{
          id: "one", title: "One", difficulty: "warmup", runtime: "python-pyodide",
          prompt: "Return one", starterCode: "x = 1", visibleTestCount: 1,
          hiddenTestCount: 0, hintLadder: [],
        }]}
        onStateChange={change}
        runExercise={run}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Run Tests" }));
    expect(await screen.findByText("1 / 1 SOLVED")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Run Tests" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Run not scored. Python unavailable");
    expect(screen.getByText("1 / 1 SOLVED")).toBeVisible();
    expect(change).toHaveBeenCalledTimes(1);
  });

  it("keeps sandbox runner errors out of drafts and allows a retry", async () => {
    const change = vi.fn();
    render(
      <FaultSandbox
        runtime="python-pyodide" scenarioTitle="Retry" brokenCode="x = 1"
        hintLadder={[]} assertionsDescription="Check x" onStateChange={change}
        runAssertions={vi.fn().mockRejectedValueOnce(new Error("Worker unavailable"))
          .mockResolvedValueOnce([{ id: "one", label: "one", passed: true, message: "ok" }])}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Run Assertions" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Run not scored");
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Run Assertions" }));
    expect(await screen.findByText(/1\/1 PASS · RUN 01/)).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("ExerciseSet runs visible + hidden suites, tracks solved count, gates reference diff, and hooks variation requests", async () => {
    const onRequestVariation = vi.fn();
    render(
      <ExerciseSet
        title="Heap Drills"
        onRequestVariation={onRequestVariation}
        exercises={[
          {
            id: "ex-1",
            title: "Top-K Warmup",
            difficulty: "warmup",
            runtime: "typescript",
            prompt: "Return `k` largest elements.",
            starterCode: "export const topK = () => [];",
            visibleTestCount: 1,
            hiddenTestCount: 1,
            complexityHint: "O(n log k)",
            hintLadder: ["Use a min-heap of size k."],
            referenceSolution: "export const topK = (a: number[], k: number) => a.slice(0, k);",
          },
          {
            id: "ex-2",
            title: "Tie-Breaking Twist",
            difficulty: "interview-twist",
            runtime: "python-pyodide",
            prompt: "Break ties lexicographically.",
            starterCode: "def solve(): return []",
            visibleTestCount: 1,
            hiddenTestCount: 0,
            hintLadder: ["Sort tuple (-freq, key)."],
          },
        ]}
        runExercise={(_id, code) => ({
          visible: [
            {
              id: "v1",
              label: "Basic case",
              passed: code.includes("slice"),
              message: code.includes("slice") ? "Passed" : "Missing slice",
            },
          ],
          hidden: [
            {
              id: "h1",
              label: "Empty input edge case",
              passed: code.includes("slice"),
              message: code.includes("slice") ? "Passed" : "Failed on empty",
            },
          ],
        })}
      />,
    );

    expect(screen.getByText("0 / 2 SOLVED")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Compare Reference" })).not.toBeInTheDocument();

    // Failing run expands hidden failure details automatically
    fireEvent.click(screen.getByRole("button", { name: "Run Tests" }));
    expect(await screen.findByText("0 / 2 PASSED")).toBeInTheDocument();
    expect(screen.getByText("Empty input edge case")).toBeInTheDocument();

    // Reveal the single hint -> unlocks Compare Reference diff
    fireEvent.click(screen.getByRole("button", { name: "Reveal Hint 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Compare Reference" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply Reference" }));
    fireEvent.click(screen.getByRole("button", { name: "Run Tests" }));
    expect(await screen.findByText("1 / 2 SOLVED")).toBeInTheDocument();

    // Switch tab & request variation
    fireEvent.click(screen.getByRole("tab", { name: /Tie-Breaking Twist/i }));
    fireEvent.click(screen.getByRole("button", { name: "Generate 1 more variation" }));
    expect(onRequestVariation).toHaveBeenCalledWith(
      expect.objectContaining({ id: "ex-2", difficulty: "interview-twist" }),
    );
  });

  it("evaluateEstimatorExpression evaluates safe math and rejects invalid input", () => {
    expect(
      evaluateEstimatorExpression("(qps * 86400 * kb) / (1024^2)", {
        qps: 1000,
        kb: 2,
      }),
    ).toBeCloseTo((1000 * 86400 * 2) / (1024 * 1024), 6);
    expect(evaluateEstimatorExpression("ceil(max(2, log2(1024)) / 3)", {})).toBe(4);
    expect(evaluateEstimatorExpression("2 ^ 3 ^ 2", {})).toBe(512);
    expect(evaluateEstimatorExpression("unknown_var + 1", {})).toBeNull();
    expect(evaluateEstimatorExpression("1 / 0", {})).toBeNull();
    expect(evaluateEstimatorExpression("window.alert(1)", {})).toBeNull();
  });

  it("DesignDrill updates chained estimator formulas with sanity bounds and reveals decision matrix trade-offs", () => {
    render(
      <DesignDrill
        title="Cache Sizing Drill"
        scenario="Size an L1 Redis cache under a 16 GB RAM envelope."
        estimator={{
          inputs: [
            { id: "items_m", label: "Keys (M)", default: 5, min: 1, max: 30, step: 5, unit: "M" },
            { id: "bytes", label: "Bytes / key", default: 1024, min: 512, max: 4096, step: 512, unit: "B" },
          ],
          formulas: [
            {
              id: "gb",
              label: "Total RAM",
              expression: "(items_m * 1e6 * bytes) / 1e9",
              unit: "GB",
              precision: 1,
              minExpected: 2,
              maxExpected: 16,
            },
            {
              id: "shards",
              label: "16 GB Shards",
              expression: "ceil(gb / 16)",
              precision: 0,
            },
          ],
        }}
        decisionCards={[
          {
            id: "eviction",
            prompt: "Choose eviction policy under hot-key skew.",
            options: [
              {
                id: "lfu",
                label: "allkeys-lfu",
                tradeOffs: "Retains hot working set during scans.",
                failureModes: "Stale hot keys linger if decay is too slow.",
                latencyImpact: "<1 ms p99",
                costImpact: "No extra RAM",
                recommended: true,
              },
              {
                id: "random",
                label: "allkeys-random",
                tradeOffs: "Zero tracking overhead.",
                failureModes: "Evicts hot keys and spikes origin DB load.",
                latencyImpact: "+40 ms origin misses",
                costImpact: "Higher DB read tier",
                recommended: false,
              },
            ],
          },
        ]}
      />,
    );

    // Default: 5M * 1024B = 5.12 GB -> IN RANGE
    expect(screen.getByText("IN RANGE")).toBeInTheDocument();

    // Scrub Keys (M) up via Shift+ArrowUp (5 + 50 -> clamped to 30M => 30.7 GB -> OVER BOUND)
    const keysScrub = screen.getByRole("spinbutton", { name: "Keys (M)" });
    fireEvent.keyDown(keysScrub, { key: "ArrowUp", shiftKey: true });
    expect(screen.getByText("OVER BOUND")).toBeInTheDocument();

    // Select decision option & open full comparison matrix
    fireEvent.click(screen.getByRole("button", { name: /allkeys-lfu/i }));
    expect(screen.getByText("RECOMMENDED ARCHITECTURE")).toBeInTheDocument();
    expect(screen.getByText("1 / 1 DECISIONS")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Compare All Options" }));
    expect(screen.getByText("Evicts hot keys and spikes origin DB load.")).toBeInTheDocument();
  });
});
