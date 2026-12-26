import { afterEach, describe, expect, it } from "vitest";
import { setPlatformOverridesForTest } from "../platform/runtime";
import {
  EMPTY_FLAG_STATE,
  getFlag,
  initializeFlags,
  loadWebFlagState,
  resolveFlag,
  setFlagOverride,
  type FlagDefinition,
} from "./index";

const labsFlag: FlagDefinition = {
  description: "",
  kind: "release",
  variants: ["off", "on"],
  defaults: { dev: "on", beta: "off", stable: "off" },
  labs: true,
  addedIn: "0.1.0",
};

describe("feature flags", () => {
  afterEach(() => {
    setPlatformOverridesForTest(null);
    window.localStorage.clear();
    initializeFlags("stable", EMPTY_FLAG_STATE);
  });

  it("resolves override, then Labs, then the channel default", () => {
    const resolve = (overrides: Record<string, string>, labs: string[]) =>
      resolveFlag("x", labsFlag, "stable", { overrides, labs });

    expect(resolve({}, [])).toEqual({ value: "off", source: "default" });
    expect(resolve({}, ["x"])).toEqual({ value: "on", source: "labs" });
    expect(resolve({ x: "off" }, ["x"])).toEqual({ value: "off", source: "override" });
    expect(resolve({ x: "renamed" }, [])).toEqual({ value: "off", source: "default" });
    expect(resolveFlag("x", { ...labsFlag, labs: false }, "stable", { overrides: {}, labs: ["x"] }).value)
      .toBe("off");
  });

  it("saves browser overrides, and lets the URL win without saving it", async () => {
    initializeFlags("stable", EMPTY_FLAG_STATE);
    await setFlagOverride("onboarding", "on");
    expect(getFlag("onboarding")).toBe("on");
    expect(loadWebFlagState("").overrides).toEqual({ onboarding: "on" });
    expect(loadWebFlagState("?ff_onboarding=off").overrides).toEqual({ onboarding: "off" });
    expect(loadWebFlagState("").overrides).toEqual({ onboarding: "on" });
  });

  it("ignores saved and URL flags in exported static sites", async () => {
    await setFlagOverride("onboarding", "on");
    setPlatformOverridesForTest({ appTarget: "static-site" });
    expect(loadWebFlagState("?ff_onboarding=on")).toEqual(EMPTY_FLAG_STATE);
  });
});
