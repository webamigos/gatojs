import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  envRows,
  hintRow,
  moduleRow,
  providerBadges,
  snapshotHeader,
} from "../modules";
import { devtoolsSnapshot, moduleSnapshot, translatorFor } from "./fixtures";

const en = translatorFor("en", "modules");
const pl = translatorFor("pl", "modules");

describe("moduleRow", () => {
  it("shows version and enabled for an enabled module", () => {
    const row = moduleRow(moduleSnapshot(), en);

    expect(row).toMatchObject({
      title: "uploads",
      subtitle: "v1.2.3 · enabled",
    });
  });

  it("shows disabled for a module that is not enabled", () => {
    const row = moduleRow(moduleSnapshot({ enabled: false }), en);

    expect(row.subtitle).toBe("v1.2.3 · disabled");
  });

  it("shows project module for a module without a version", () => {
    const row = moduleRow(
      moduleSnapshot({ key: "orders", version: null, requiresCore: null }),
      en,
    );

    expect(row).toMatchObject({
      title: "orders",
      subtitle: "project module · enabled",
    });
  });

  it("badges an incompatible module with the core range it needs", () => {
    const row = moduleRow(
      moduleSnapshot({ compatible: false, requiresCore: ">=0.61.0" }),
      en,
    );

    expect(row.badges).toContainEqual({
      label: "needs core >=0.61.0",
      tone: "warning",
    });
  });

  it("has no core badge for a compatible module that declares a range", () => {
    const row = moduleRow(
      moduleSnapshot({ compatible: true, requiresCore: ">=0.61.0" }),
      en,
    );

    expect(row.badges.map((badge) => badge.label)).not.toContain(
      "needs core >=0.61.0",
    );
    expect(
      row.badges.some((badge) => badge.label.startsWith("needs core")),
    ).toBe(false);
  });

  it("translates the row into Polish", () => {
    const row = moduleRow(
      moduleSnapshot({ enabled: false, compatible: false }),
      pl,
    );

    expect(row.subtitle).toBe("v1.2.3 · wyłączony");
    expect(row.badges).toContainEqual({
      label: "wymaga rdzenia >=0.61.0",
      tone: "warning",
    });
  });

  test.prop([fc.boolean(), fc.boolean(), fc.nat(40), fc.nat(40)])(
    "reflects enabled and compatible exactly",
    (enabled, compatible, minor, patch) => {
      const range = `>=0.${minor}.${patch}`;
      const row = moduleRow(
        moduleSnapshot({ enabled, compatible, requiresCore: range }),
        en,
      );

      expect(
        row.subtitle.endsWith(enabled ? " · enabled" : " · disabled"),
      ).toBe(true);
      expect(
        row.badges.some((badge) => badge.label === `needs core ${range}`),
      ).toBe(!compatible);
    },
  );
});

describe("envRows", () => {
  it("shows set or not set and nothing else but the name", () => {
    const rows = envRows(
      [
        { name: "API_KEY_PEPPER", present: true },
        { name: "STORAGE_BUCKET", present: false },
      ],
      en,
    );

    expect(rows).toEqual([
      { name: "API_KEY_PEPPER", status: "set" },
      { name: "STORAGE_BUCKET", status: "not set" },
    ]);
  });

  it("translates the status into Polish", () => {
    const rows = envRows(
      [
        { name: "A", present: true },
        { name: "B", present: false },
      ],
      pl,
    );

    expect(rows.map((row) => row.status)).toEqual([
      "ustawiona",
      "nie ustawiona",
    ]);
  });

  it("returns no rows for no variables", () => {
    expect(envRows([], en)).toEqual([]);
  });

  test.prop([
    fc.array(
      fc.record({
        name: fc.stringMatching(/^[A-Z][A-Z_]{2,12}$/),
        present: fc.boolean(),
      }),
      { maxLength: 8 },
    ),
  ])("keeps the order and the names, one row per variable", (env) => {
    const rows = envRows(env, en);

    expect(rows.map((row) => row.name)).toEqual(env.map((item) => item.name));
    expect(rows.map((row) => row.status)).toEqual(
      env.map((item) => (item.present ? "set" : "not set")),
    );
  });
});

describe("snapshotHeader", () => {
  it("shows core version, gato format and target", () => {
    expect(snapshotHeader(devtoolsSnapshot(), en)).toBe(
      "core 0.61.4 · gatoFormat 14 · local (development)",
    );
  });

  it("follows the snapshot values", () => {
    const header = snapshotHeader(
      devtoolsSnapshot({
        core: { version: "0.70.1", gatoFormat: 15 },
        target: { targetEnv: "staging", nodeEnv: "production" },
      }),
      en,
    );

    expect(header).toBe("core 0.70.1 · gatoFormat 15 · staging (production)");
  });
});

describe("providerBadges", () => {
  it("shows the provider names and redis as not configured", () => {
    const labels = providerBadges(
      { mail: "console", storage: "local", redis: false, database: true },
      en,
    ).map((badge) => badge.label);

    expect(labels).toEqual(
      expect.arrayContaining([
        "mail: console",
        "storage: local",
        "redis: not configured",
      ]),
    );
  });

  it("shows redis as configured without any address", () => {
    const labels = providerBadges(
      { mail: "smtp", storage: "s3", redis: true, database: true },
      en,
    ).map((badge) => badge.label);

    expect(labels).toEqual(
      expect.arrayContaining([
        "mail: smtp",
        "storage: s3",
        "redis: configured",
      ]),
    );
    expect(labels).not.toContain("redis: not configured");
  });

  it("renders text for redis in Polish", () => {
    const labels = providerBadges(
      { mail: "console", storage: "local", redis: false, database: true },
      pl,
    ).map((badge) => badge.label);

    expect(labels).toContain("redis: nie skonfigurowano");
  });
});

describe("hintRow", () => {
  it("warns about same-priority contributions with their ids", () => {
    const row = hintRow(
      {
        kind: "same-priority-contribution",
        slot: "app.root",
        priority: 1000,
        ids: ["devtools.console", "legal.cookie-banner"],
      },
      en,
    );

    expect(row.severity).toBe("warning");
    expect(row.text).toContain("app.root");
    expect(row.text).toContain("1000");
    expect(row.text).toContain("devtools.console");
    expect(row.text).toContain("legal.cookie-banner");
  });

  it("warns that a module needs a newer core", () => {
    const row = hintRow(
      {
        kind: "core-too-old",
        module: "uploads",
        requiresCore: ">=0.61.0",
        core: "0.60.0",
      },
      en,
    );

    expect(row.severity).toBe("warning");
    expect(row.text).toContain("uploads");
    expect(row.text).toContain(">=0.61.0");
    expect(row.text).toContain("0.60.0");
  });
});
