import React, { useEffect, useRef, useState } from "react";
import { DesignStudioId, type DesignStudio } from "@atelier/schema";
import { useDesignSystem } from "../../design-system";
import { loadDraft } from "../../intake/request";
import { SampleLessonCard, type PreviewState } from "./SampleLessonCard";

export const PREVIEW_FRAME_PATH = "/new/preview-frame";

export type PreviewMessage =
  | { type: "atelier:preview-ready"; studio: DesignStudio }
  | { type: "atelier:preview-height"; studio: DesignStudio; height: number }
  | { type: "atelier:preview-state"; state: PreviewState; lockedStudio: DesignStudio }
  | { type: "atelier:preview-change"; patch: Partial<PreviewState> }
  | { type: "atelier:preview-lock"; studio: DesignStudio };

export function isPreviewMessage(data: unknown): data is PreviewMessage {
  return (
    typeof data === "object" &&
    data !== null &&
    typeof (data as { type?: unknown }).type === "string" &&
    (data as { type: string }).type.startsWith("atelier:preview-")
  );
}

export function initialPreviewState(): PreviewState {
  const draft = loadDraft();
  return { topic: draft.topic, weights: draft.weights, baseDelayMs: 100, maxRetries: 3 };
}

/** Chrome-less sample lesson rendered inside an iframe so each studio gets its own :root tokens. */
export function PreviewFramePage() {
  const { design } = useDesignSystem();
  const [state, setState] = useState<PreviewState>(initialPreviewState);
  const [lockedStudio, setLockedStudio] = useState<DesignStudio | null>(null);
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const post = (msg: PreviewMessage) => window.parent.postMessage(msg, window.location.origin);
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || !isPreviewMessage(event.data)) return;
      if (event.data.type === "atelier:preview-state") {
        setState(event.data.state);
        setLockedStudio(event.data.lockedStudio);
      }
    };
    window.addEventListener("message", onMessage);
    post({ type: "atelier:preview-ready", studio: design });
    return () => window.removeEventListener("message", onMessage);
  }, [design]);

  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    const reportHeight = () => {
      const height = Math.ceil(el.getBoundingClientRect().height);
      if (height > 0) {
        window.parent.postMessage(
          { type: "atelier:preview-height", studio: design, height } satisfies PreviewMessage,
          window.location.origin,
        );
      }
    };
    reportHeight();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(reportHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, [design, state]);

  const send = (msg: PreviewMessage) => window.parent.postMessage(msg, window.location.origin);

  return (
    <main ref={mainRef} className="al-intake-frame">
      <SampleLessonCard
        studio={design}
        state={state}
        locked={lockedStudio === design}
        onChange={(patch) => {
          setState((prev) => ({ ...prev, ...patch }));
          send({ type: "atelier:preview-change", patch });
        }}
        onLock={() => send({ type: "atelier:preview-lock", studio: design })}
      />
    </main>
  );
}

export function previewFrameSrc(studio: DesignStudio, mode: "light" | "dark"): string {
  return `${PREVIEW_FRAME_PATH}?design=${DesignStudioId.parse(studio)}&mode=${mode}`;
}
