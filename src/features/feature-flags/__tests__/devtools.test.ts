// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { moduleDevtoolsTabs } from "@/devtools.generated";
import { createDevtoolsTabRegistry } from "@/features/devtools/contracts/devtools-tabs";
import { devtoolsTabs } from "../devtools";

describe("the dev console tab of the flags", () => {
  it("shows the questions about flags", () => {
    expect(devtoolsTabs).toStrictEqual([
      {
        id: "feature-flags.flags",
        priority: 55,
        label: "Flags",
        labelKey: "feature-flags.devtools-tab",
        kinds: ["feature-flags.question"],
        component: expect.any(Function),
      },
    ]);
  });

  it("is registered in the console, and its component loads", async () => {
    const tab = createDevtoolsTabRegistry(moduleDevtoolsTabs).find(
      ({ module }) => module === "feature-flags",
    );

    expect(tab?.id).toBe("feature-flags.flags");
    expect(typeof (await tab?.component())?.default).toBe("function");
  });

  it("is listed as experimental", () => {
    const { devtoolsTabs: listed } = JSON.parse(
      readFileSync(path.join(__dirname, "../extension-points.json"), "utf8"),
    ) as { devtoolsTabs?: unknown };

    expect(listed).toStrictEqual({
      "feature-flags.flags": {
        stability: "experimental",
        description: expect.stringMatching(/\S \S/),
      },
    });
  });
});
