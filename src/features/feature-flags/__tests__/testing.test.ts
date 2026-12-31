import { beforeEach, describe, expect, it, vi } from "vitest";

const { findMany } = vi.hoisted(() => ({ findMany: vi.fn() }));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    featureFlagValue: { findMany },
    featureFlagOrganizationValue: { findMany },
  },
}));

vi.mock("@/server-registry.generated", async () => {
  const flags = await import("./flags-fixture");
  return {
    gatoConfig: {},
    moduleFlags: [
      { module: "projects", value: [flags.aiSummary, flags.pdfExport] },
    ],
  };
});

import { isFlagEnabled } from "../api";
import { setFlagsForTest } from "../testing";
import { aiSummary, pdfExport } from "./flags-fixture";

beforeEach(() => {
  findMany.mockRejectedValue(new Error("a unit test has no database"));
});

describe("flags set for a test", () => {
  it("have the given values for every organization without a database", async () => {
    setFlagsForTest({
      "projects.ai-summary": true,
      "projects.pdf-export": false,
    });

    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(true);
    expect(await isFlagEnabled(aiSummary, null)).toBe(true);
    expect(await isFlagEnabled(pdfExport, "org-a")).toBe(false);
    expect(await isFlagEnabled(pdfExport, null)).toBe(false);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("are gone in the next test, which gets the defaults", async () => {
    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(false);
    expect(await isFlagEnabled(pdfExport, "org-a")).toBe(true);
  });

  it("leave the default of a flag that is not set", async () => {
    setFlagsForTest({ "projects.ai-summary": true });

    expect(await isFlagEnabled(pdfExport, "org-a")).toBe(true);
  });

  it("are refused when no flag has the key", async () => {
    expect(() =>
      setFlagsForTest({
        "projects.ai-summary": true,
        "projects.ai-sumary": true,
      }),
    ).toThrow("projects.ai-sumary");
    expect(await isFlagEnabled(aiSummary, "org-a")).toBe(false);
  });
});
