import React from "react";
import {
  SYNTAX_TOKEN_VAR,
  detectLanguage,
  tokenizeCode,
  type SupportedLanguage,
} from "./syntax";

const NEUTRAL_FILLS = new Set([
  "",
  "var(--ink-primary)",
  "var(--ink-secondary)",
  "var(--ink-muted)",
  "currentColor",
]);

const CODE_LINE_START_RE =
  /^(?:\/\/|\/\*|@[A-Z][a-zA-Z0-9_]*\b|#!?\[|(?:public|private|protected|static|final|abstract|class|enum|interface|struct|impl|fn|pub|let|const|var|for|while|if|else|switch|case|default|return|throw|try|catch|import|export|package|def|async|await|match|use|mod|type|local|SELECT|INSERT|UPDATE|DELETE|WITH|CREATE)\b)/;

const PLAIN_UPPER_OR_NUM_RE = /^[A-Z0-9_.\-+%×\s/()²—–-]+$/;

function extractPlainText(children: React.ReactNode): string | null {
  if (typeof children === "string") return children;
  if (typeof children === "number") return String(children);
  if (Array.isArray(children)) {
    let out = "";
    for (const child of children) {
      if (child === null || child === undefined || typeof child === "boolean") {
        continue;
      }
      if (typeof child === "string") {
        out += child;
      } else if (typeof child === "number") {
        out += String(child);
      } else {
        // Contains React elements (e.g. custom <tspan>); leave untouched.
        return null;
      }
    }
    return out;
  }
  return null;
}

function isMonospaceTextProps(props: Record<string, unknown>): boolean {
  const style = props.style as React.CSSProperties | undefined;
  const styleFamily = typeof style?.fontFamily === "string" ? style.fontFamily : "";
  const attrFamily = typeof props.fontFamily === "string" ? props.fontFamily : "";
  const combined = `${styleFamily} ${attrFamily}`.toLowerCase();
  return combined.includes("mono");
}

function isNeutralFill(fill: unknown): boolean {
  if (typeof fill !== "string") return true;
  return NEUTRAL_FILLS.has(fill.trim());
}

function hasPreservedSpacing(text: string): boolean {
  return /^ | {2,}|\t/.test(text);
}

/**
 * Conservatively identifies monospace SVG `<text>` lines that contain source
 * code rather than chart ticks, bar labels, or English prose notes.
 */
export function looksLikeSvgCodeLine(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (PLAIN_UPPER_OR_NUM_RE.test(t)) return false;

  // Explicit compiler diagnostic / CLI prose lines should keep their own tone
  if (/^(?:error(?:\[E\d+\])?:|warning:|Compiling |Finished:|javac |\d+\s*·\s*)/.test(t)) {
    return false;
  }

  // Starts with a language keyword, annotation, comment, or Rust attribute
  if (CODE_LINE_START_RE.test(t)) {
    // Reject English sentences starting with "default when..." or "if you..."
    if (/^(?:default|if|for|while|case|return|try|catch|use|type|class)\s+[a-z]+\s+[a-z]+\s+[a-z]+/i.test(t) && !/[;{}()=<>]/.test(t)) {
      return false;
    }
    return true;
  }

  // Ends with a statement semicolon (optionally followed by a // comment)
  if (/;\s*(?:\/\/.*)?$/.test(t)) return true;

  // Contains code block braces `{` or `}`
  if (/[{}]/.test(t)) return true;

  // Contains a `//` inline code comment
  if (/\/\//.test(t)) return true;

  // Contains Rust path/arrow/macro syntax or typed signatures
  if (/::|->|=>|\b[a-z_]\w*!\s*[(\[{]/.test(t)) return true;

  // Method/constructor call with no prose noise (e.g. `metrics.tick()`, `s.add(new Point(1, 2))`)
  if (/^[A-Za-z_][\w.<>]*\([^)]*\)[;,]?$/.test(t)) return true;

  return false;
}

function collectSvgCodeLines(node: React.ReactNode, out: string[]): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const child of node) collectSvgCodeLines(child, out);
    return;
  }
  if (!React.isValidElement(node)) return;

  const props = node.props as Record<string, unknown>;
  if (node.type === "text" && isMonospaceTextProps(props)) {
    const text = extractPlainText(props.children as React.ReactNode);
    if (text && looksLikeSvgCodeLine(text)) {
      out.push(text);
    }
    return;
  }

  if (props.children !== undefined) {
    collectSvgCodeLines(props.children as React.ReactNode, out);
  }
}

function enhanceNodeInsideSvg(
  node: React.ReactNode,
  lang: SupportedLanguage,
): React.ReactNode {
  if (!node || typeof node !== "object") return node;
  if (Array.isArray(node)) {
    let changed = false;
    const mapped = node.map((child) => {
      const next = enhanceNodeInsideSvg(child, lang);
      if (next !== child) changed = true;
      return next;
    });
    return changed ? mapped : node;
  }
  if (!React.isValidElement(node)) return node;

  const props = node.props as Record<string, unknown>;

  if (node.type === "text" && isMonospaceTextProps(props)) {
    const text = extractPlainText(props.children as React.ReactNode);
    if (!text) return node;

    const preserveSpace = hasPreservedSpacing(text);
    const isCode = looksLikeSvgCodeLine(text);
    const canColorize = isCode && isNeutralFill(props.fill);

    if (!preserveSpace && !canColorize) {
      return node;
    }

    const existingStyle = (props.style as React.CSSProperties | undefined) ?? {};
    const nextStyle: React.CSSProperties =
      preserveSpace || canColorize
        ? { ...existingStyle, whiteSpace: "pre" }
        : existingStyle;

    if (!canColorize) {
      return React.cloneElement(
        node as React.ReactElement<Record<string, unknown>>,
        { style: nextStyle },
      );
    }

    const tokens = tokenizeCode(text, lang);
    const tspans = tokens.map((tok, idx) =>
      tok.kind === "plain" ? (
        <React.Fragment key={idx}>{tok.value}</React.Fragment>
      ) : (
        <tspan
          key={idx}
          fill={SYNTAX_TOKEN_VAR[tok.kind]}
          fontWeight={tok.kind === "keyword" ? 500 : undefined}
          fontStyle={tok.kind === "comment" ? "italic" : undefined}
        >
          {tok.value}
        </tspan>
      ),
    );

    return React.cloneElement(
      node as React.ReactElement<Record<string, unknown>>,
      { style: nextStyle },
      ...tspans,
    );
  }

  if (props.children !== undefined) {
    const nextChildren = enhanceNodeInsideSvg(
      props.children as React.ReactNode,
      lang,
    );
    if (nextChildren !== props.children) {
      return cloneWithChildren(
        node as React.ReactElement<Record<string, unknown>>,
        nextChildren,
      );
    }
  }

  return node;
}

/**
 * Walks React children inside `<SimulationFrame>` and automatically preserves
 * indentation + applies semantic syntax highlighting to code-bearing monospace
 * `<text>` elements inside `<svg>` simulations.
 */
export function enhanceSvgCodeChildren(
  children: React.ReactNode,
): React.ReactNode {
  if (!children || typeof children !== "object") return children;
  if (Array.isArray(children)) {
    let changed = false;
    const mapped = children.map((child) => {
      const next = enhanceSvgCodeChildren(child);
      if (next !== child) changed = true;
      return next;
    });
    return changed ? mapped : children;
  }
  if (!React.isValidElement(children)) return children;

  const props = children.props as Record<string, unknown>;

  if (children.type === "svg") {
    const codeLines: string[] = [];
    collectSvgCodeLines(props.children as React.ReactNode, codeLines);
    const lang: SupportedLanguage =
      codeLines.length > 0 ? detectLanguage(codeLines.join("\n")) : "generic";
    const nextChildren = enhanceNodeInsideSvg(
      props.children as React.ReactNode,
      lang,
    );
    if (nextChildren !== props.children) {
      return cloneWithChildren(
        children as React.ReactElement<Record<string, unknown>>,
        nextChildren,
      );
    }
    return children;
  }

  if (props.children !== undefined) {
    const nextChildren = enhanceSvgCodeChildren(
      props.children as React.ReactNode,
    );
    if (nextChildren !== props.children) {
      return cloneWithChildren(
        children as React.ReactElement<Record<string, unknown>>,
        nextChildren,
      );
    }
  }

  return children;
}

function cloneWithChildren(
  element: React.ReactElement<Record<string, unknown>>,
  nextChildren: React.ReactNode,
): React.ReactElement<Record<string, unknown>> {
  if (Array.isArray(nextChildren)) {
    return React.cloneElement(element, undefined, ...nextChildren);
  }
  return React.cloneElement(element, undefined, nextChildren);
}
function toRootX(
  x: number,
  y: number,
  relMatrix: DOMMatrix | null,
): number {
  if (!relMatrix) return x;
  return relMatrix.a * x + relMatrix.c * y + relMatrix.e;
}

/**
 * Prevents monospace/code `<text>` elements inside simulation SVGs from
 * clipping past their `viewBox` right edge or an enclosing panel `<rect>`.
 */
export function fitOverflowingSvgTexts(container: HTMLElement): void {
  const svgs = container.querySelectorAll("svg");
  for (const svg of svgs) {
    const vb = svg.viewBox?.baseVal;
    if (!vb || vb.width <= 0 || vb.height <= 0) continue;

    const svgCtm = typeof svg.getCTM === "function" ? svg.getCTM() : null;
    const ctmDet = svgCtm ? svgCtm.a * svgCtm.d - svgCtm.b * svgCtm.c : 0;
    const invSvgCtm = svgCtm && Math.abs(ctmDet) > 1e-6 ? svgCtm.inverse() : null;
    const viewBoxRight = vb.x + vb.width - 4;

    const texts = svg.querySelectorAll("text");
    for (const textEl of texts) {
      if (typeof textEl.getBBox !== "function") continue;

      // Reset any previous adjustment so re-renders measure the authored size.
      if (textEl.dataset.alFitted === "1") {
        textEl.style.fontSize = "";
        textEl.removeAttribute("textLength");
        textEl.removeAttribute("lengthAdjust");
        delete textEl.dataset.alFitted;
      }

      let bbox: DOMRect;
      try {
        bbox = textEl.getBBox();
      } catch {
        continue;
      }
      if (bbox.width <= 0) continue;

      const elCtm = typeof textEl.getCTM === "function" ? textEl.getCTM() : null;
      const relMatrix = invSvgCtm && elCtm ? invSvgCtm.multiply(elCtm) : null;

      const rootLeft = toRootX(bbox.x, bbox.y, relMatrix);
      const rootRight = toRootX(bbox.x + bbox.width, bbox.y, relMatrix);
      const rootWidth = rootRight - rootLeft;
      if (rootWidth <= 0) continue;

      let maxRootRight = viewBoxRight;

      // Check if a sibling background panel <rect> inside the same <g> bounds this text
      const parent = textEl.parentElement;
      if (parent && parent.tagName.toLowerCase() === "g") {
        for (const sibling of parent.children) {
          if (sibling.tagName.toLowerCase() !== "rect") continue;
          const rX = Number(sibling.getAttribute("x") ?? "0");
          const rY = Number(sibling.getAttribute("y") ?? "0");
          const rW = Number(sibling.getAttribute("width") ?? "0");
          const rH = Number(sibling.getAttribute("height") ?? "0");
          // Only treat large container panels (not chart bars or tiny pills) as text bounds
          if (rW < 180 || rH < 40) continue;
          if (
            bbox.x >= rX &&
            bbox.x < rX + rW &&
            bbox.y >= rY &&
            bbox.y + bbox.height <= rY + rH + 6
          ) {
            const rectRootRight = toRootX(rX + rW - 8, bbox.y, relMatrix);
            if (rectRootRight < maxRootRight) {
              maxRootRight = rectRootRight;
            }
          }
        }
      }

      if (rootRight <= maxRootRight) continue;

      const availRoot = maxRootRight - rootLeft;
      if (availRoot < 16) continue;

      const ratio = availRoot / rootWidth;
      const attrFs = Number.parseFloat(textEl.getAttribute("font-size") ?? "");
      const computedFs = Number.parseFloat(getComputedStyle(textEl).fontSize);
      const origFs = Number.isFinite(attrFs) && attrFs > 0 ? attrFs : computedFs;

      textEl.dataset.alFitted = "1";
      if (Number.isFinite(origFs) && origFs > 0) {
        const nextFs = Math.max(origFs * 0.76, origFs * ratio * 0.985);
        textEl.style.fontSize = `${nextFs.toFixed(2)}px`;
      }

      // Final guard if still slightly overflowing at min font size
      try {
        const nextBox = textEl.getBBox();
        const nextRight = toRootX(nextBox.x + nextBox.width, nextBox.y, relMatrix);
        if (nextRight > maxRootRight) {
          const scaleX = relMatrix ? Math.hypot(relMatrix.a, relMatrix.b) || 1 : 1;
          const localAvail = availRoot / scaleX;
          if (localAvail > 24) {
            textEl.setAttribute("textLength", localAvail.toFixed(1));
            textEl.setAttribute("lengthAdjust", "spacingAndGlyphs");
          }
        }
      } catch {
        // Ignore measurement errors in detached DOM
      }
    }
  }
}
