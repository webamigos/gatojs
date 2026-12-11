import { describe, expect, it } from "vitest";
import { hintRow, moduleRow, providerBadges } from "../modules";
import { moduleSnapshot, translatorFor } from "./fixtures";

const en = translatorFor("en", "modules");

describe("moduleRow edges", () => {
  it("has no badge at all for a compatible module with a declared range", () => {
    const row = moduleRow(
      moduleSnapshot({ compatible: true, requiresCore: ">=0.61.0" }),
      en,
    );

    expect(row.badges).toEqual([]);
  });

  it("has no badge for a compatible module without a range", () => {
    const row = moduleRow(
      moduleSnapshot({ compatible: true, requiresCore: null }),
      en,
    );

    expect(row.badges).toEqual([]);
  });
});

describe("moduleRow without a range", () => {
  it("has no badge for an incompatible module that declares no range", () => {
    const row = moduleRow(
      moduleSnapshot({ compatible: false, requiresCore: null }),
      en,
    );

    expect(row.badges).toEqual([]);
  });
});

describe("hintRow edges", () => {
  it("joins two ids with a comma and a space", () => {
    const row = hintRow(
      {
        kind: "same-priority-contribution",
        slot: "app.root",
        priority: 1000,
        ids: ["a", "b"],
      },
      en,
    );

    expect(row).toEqual({
      severity: "warning",
      text: "Contributions to app.root share priority 1000: a, b",
    });
  });

  it("words the core-too-old hint exactly", () => {
    const row = hintRow(
      {
        kind: "core-too-old",
        module: "uploads",
        requiresCore: ">=0.61.0",
        core: "0.60.0",
      },
      en,
    );

    expect(row.text).toBe(
      "uploads needs core >=0.61.0, but this app runs core 0.60.0",
    );
  });
});

describe("providerBadges edges", () => {
  it("returns neutral badges with literal labels", () => {
    const badges = providerBadges(
      { mail: "console", storage: "local", redis: false, database: true },
      en,
    );

    expect(badges).toEqual([
      { label: "mail: console", tone: "neutral" },
      { label: "storage: local", tone: "neutral" },
      { label: "redis: not configured", tone: "neutral" },
    ]);
  });

  it("keeps redis neutral when configured", () => {
    const badges = providerBadges(
      { mail: "smtp", storage: "s3", redis: true, database: true },
      en,
    );

    expect(badges[2]).toEqual({ label: "redis: configured", tone: "neutral" });
  });
});
