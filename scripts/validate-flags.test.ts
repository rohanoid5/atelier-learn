import { describe, expect, it } from "vitest";
import { validateFlags } from "./validate-flags";

const flag = {
  description: "A feature",
  kind: "release",
  variants: ["off", "on"],
  defaults: { dev: "on", beta: "off", stable: "off" },
  removeBy: "0.10.0",
};

describe("validateFlags", () => {
  it("fails a release flag once the app reaches its removeBy version", () => {
    expect(validateFlags({ "my-flag": flag }, "0.9.0")).toEqual([]);
    expect(validateFlags({ "my-flag": flag }, "0.10.0")[0]?.message).toMatch(/due for removal/);
    expect(validateFlags({ "my-flag": { ...flag, removeBy: undefined } }, "0.9.0")).toHaveLength(1);
    expect(
      validateFlags({ "my-flag": { ...flag, kind: "debug", removeBy: undefined } }, "9.0.0"),
    ).toEqual([]);
  });

  it("rejects defaults that are not variants", () => {
    const defaults = { dev: "on", beta: "maybe", stable: "off" };
    expect(validateFlags({ "my-flag": { ...flag, defaults } }, "0.9.0")[0]?.message).toMatch(/beta/);
  });
});
