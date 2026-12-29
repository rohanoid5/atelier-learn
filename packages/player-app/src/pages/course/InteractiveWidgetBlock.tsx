import React, { Component, Suspense, useEffect, useState } from "react";
import type { CourseManifest, WidgetParamSpec } from "@atelier/schema";
import {
  ParameterBar,
  ParameterBarExtension,
  SimulationFrame,
  type ParameterItem,
} from "@atelier/ui-primitives";
import {
  loadCourseWidget,
  type CourseWidgetComponent,
} from "../../runtime/courseRegistry";
import { useCourseRuntime } from "../../runtime/CourseRuntimeContext";
import { useFlag } from "../../flags";
import { ExperimentLab } from "./ExperimentLab";

type InteractiveWidgetBlockData = Extract<
  CourseManifest["nodes"][number]["blocks"][number],
  { kind: "interactive-widget" }
>;

interface ErrorBoundaryProps {
  widgetName: string;
  fallback: React.ReactNode;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

class WidgetErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override render() {
    if (this.state.error) {
      return (
        <div className="al-widget-error" role="alert">
          <div className="al-widget-error__head">
            Widget error in <code>{this.props.widgetName}</code>:{" "}
            {this.state.error.message}
          </div>
          {this.props.fallback}
        </div>
      );
    }
    return this.props.children;
  }
}

function humanizeParam(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();
}

function FallbackSimulation({
  slug,
  widgetComponent,
  caption,
  initialParams,
  paramSpecs,
  params,
  setParam,
  resetParams,
  statusMessage,
}: {
  slug: string;
  widgetComponent: string;
  caption: string;
  initialParams: Record<string, number>;
  paramSpecs?: Record<string, WidgetParamSpec>;
  params: Record<string, number>;
  setParam: (name: string, value: number) => void;
  resetParams: () => void;
  statusMessage: string;
}) {
  const keys = Object.keys(initialParams);
  const items: ParameterItem[] = keys.map((key) => {
    const initial = initialParams[key] ?? 0;
    const value = params[key] ?? initial;
    const spec = paramSpecs?.[key];
    const isFloat = !Number.isInteger(initial);
    const step = spec?.step ?? (isFloat ? 0.1 : initial >= 100 ? 10 : 1);
    const max = spec?.max ?? Math.max(10, Math.abs(initial) * 4 || 100);
    const min = spec?.min ?? (initial < 0 ? initial * 4 : 0);
    return {
      id: `${widgetComponent}-${key}`,
      label: spec?.label ?? humanizeParam(key),
      value,
      min,
      max,
      step,
      unit: spec?.unit,
      precision: spec?.precision,
      showSlider: true,
      onChange: (next) => setParam(key, next),
    };
  });

  return (
    <SimulationFrame
      title={widgetComponent}
      subtitle={`courses/${slug}/widgets/${widgetComponent}.tsx`}
      caption={caption}
      onReset={resetParams}
      controls={
        items.length > 0 ? (
          <ParameterBar
            parameters={items}
            readouts={keys.map((k) => ({
              label: humanizeParam(k),
              value: String(params[k] ?? initialParams[k] ?? 0),
              tone: "accent",
            }))}
          />
        ) : undefined
      }
    >
      <div className="al-widget-fallback">
        <div className="al-widget-fallback__meta">{statusMessage}</div>
        <div className="al-widget-fallback__bars" aria-label="Live parameter telemetry">
          {keys.map((key) => {
            const initial = initialParams[key] ?? 0;
            const current = params[key] ?? initial;
            const max = Math.max(10, Math.abs(initial) * 4 || 100);
            const pct = Math.min(100, Math.max(4, Math.round((Math.abs(current) / max) * 100)));
            return (
              <div key={key} className="al-widget-fallback__row">
                <span className="al-widget-fallback__key">{humanizeParam(key)}</span>
                <span className="al-widget-fallback__track">
                  <span
                    className="al-widget-fallback__fill"
                    style={{ width: `${pct}%` }}
                  />
                </span>
                <span className="al-widget-fallback__val">{current}</span>
              </div>
            );
          })}
        </div>
      </div>
    </SimulationFrame>
  );
}

export function InteractiveWidgetBlock({
  nodeId,
  blockKey,
  block,
}: {
  nodeId: string;
  blockKey: string;
  block: InteractiveWidgetBlockData;
}) {
  const { manifest, chapterId, getNodeParams, setNodeParam, resetNodeParams } =
    useCourseRuntime();
  const slug = manifest.request.slug;
  const experiments = useFlag("guided-workshops") === "on";
  const params = getNodeParams(nodeId);

  const [loadState, setLoadState] = useState<
    | { status: "loading" }
    | { status: "ready"; Component: CourseWidgetComponent }
    | { status: "missing" }
    | { status: "error"; message: string }
  >({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    setLoadState({ status: "loading" });
    void loadCourseWidget(slug, block.widgetComponent, chapterId)
      .then((Component) => {
        if (cancelled) return;
        if (Component) {
          setLoadState({ status: "ready", Component });
        } else {
          setLoadState({ status: "missing" });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadState({
          status: "error",
          message: err instanceof Error ? err.message : String(err),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [slug, chapterId, block.widgetComponent]);

  const setParam = (name: string, value: number) =>
    setNodeParam(nodeId, name, value);
  const resetParams = () => resetNodeParams(nodeId);

  const fallback = (
    <FallbackSimulation
      slug={slug}
      widgetComponent={block.widgetComponent}
      caption={block.caption}
      initialParams={block.initialParams}
      paramSpecs={block.paramSpecs}
      params={params}
      setParam={setParam}
      resetParams={resetParams}
      statusMessage={
        loadState.status === "error"
          ? `Failed to load widget module: ${loadState.message}`
          : `Live parameter telemetry synchronized with prose. Author export "${block.widgetComponent}" in courses/${slug}/widgets/ to replace this fallback.`
      }
    />
  );

  if (loadState.status === "loading") {
    return (
      <SimulationFrame
        title={block.widgetComponent}
        subtitle="Loading interactive simulation…"
        caption={block.caption}
      >
        <div className="al-widget-loading">Loading {block.widgetComponent}…</div>
      </SimulationFrame>
    );
  }

  if (loadState.status !== "ready") {
    return fallback;
  }

  const LoadedWidget = loadState.Component;

  return (
    <WidgetErrorBoundary widgetName={block.widgetComponent} fallback={fallback}>
      <Suspense
        fallback={
          <SimulationFrame
            title={block.widgetComponent}
            subtitle="Hydrating simulation…"
            caption={block.caption}
          >
            <div className="al-widget-loading">Hydrating {block.widgetComponent}…</div>
          </SimulationFrame>
        }
      >
        <ParameterBarExtension.Provider value={experiments
          ? (props) => <ExperimentLab {...props} nodeId={nodeId} blockKey={blockKey} />
          : null}>
          <LoadedWidget
            params={params}
            setParam={setParam}
            resetParams={resetParams}
            initialParams={block.initialParams}
            caption={block.caption}
            nodeId={nodeId}
            slug={slug}
          />
        </ParameterBarExtension.Provider>
      </Suspense>
    </WidgetErrorBoundary>
  );
}
