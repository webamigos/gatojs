import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extensionPoints } from "@/extension-points.generated";
import { modules } from "@/modules.data.generated";
import { webhookEventNames } from "@/shared/lib/events/webhook-events";
import featureFlagsModule from "../module";

type Catalog = Record<
  string,
  Record<string, { stability: string; description: string; webhook?: boolean }>
>;

function catalog(): Catalog {
  return JSON.parse(
    readFileSync(path.join(__dirname, "../extension-points.json"), "utf8"),
  ) as Catalog;
}

const COMMANDS = [
  "feature-flags.remove-flag-values",
  "feature-flags.set-app-value",
  "feature-flags.set-organization-value",
];

describe("the feature-flags module", () => {
  it("declares the three commands", () => {
    const { commands }: { commands?: readonly string[] } = featureFlagsModule;

    expect([...(commands ?? [])].sort()).toEqual(COMMANDS);
  });

  it("labels its audit action", () => {
    expect(featureFlagsModule).toMatchObject({
      auditActions: [
        { action: "feature-flag.changed", labelKey: "audit-changed" },
      ],
    });
  });

  it("has one entry in the menu, and it leads to the page of the flags", () => {
    expect(featureFlagsModule.nav).toEqual([
      {
        id: "feature-flags.admin",
        href: "/admin/flags",
        labelKey: "nav",
        icon: "flag",
        order: 96,
      },
    ]);
  });

  it("owns the pages under /admin/flags, for global admins only", () => {
    expect(featureFlagsModule).toMatchObject({
      routePrefixes: ["/admin/flags"],
      adminOnly: true,
    });
  });

  it("is registered with its commands", () => {
    expect(modules.filter(({ key }) => key === "feature-flags")).toEqual([
      featureFlagsModule,
    ]);
  });
});

describe("the extension points of feature-flags", () => {
  it("describe each command as experimental", () => {
    const { commands = {} } = catalog();

    expect(Object.keys(commands).sort()).toEqual(COMMANDS);
    for (const { stability, description } of Object.values(commands)) {
      expect(stability).toBe("experimental");
      expect(description).toMatch(/\S \S/);
    }
  });

  it("describe the event as experimental", () => {
    expect(catalog().events).toEqual({
      "feature-flags.changed": {
        stability: "experimental",
        description: expect.stringMatching(/\S \S/),
      },
    });
  });

  it("are in the generated catalog, and the event does not go out as a webhook", () => {
    expect(
      extensionPoints.events
        .map(({ key }: { key: string }) => key)
        .filter((key) => key.startsWith("feature-flags.")),
    ).toEqual(["feature-flags.changed"]);
    expect(webhookEventNames(extensionPoints)).not.toContain(
      "feature-flags.changed",
    );
  });
});
