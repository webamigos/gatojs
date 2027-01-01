import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extensionPoints } from "@/extension-points.generated";
import { modules } from "@/modules.data.generated";
import { webhookEventNames } from "@/shared/lib/events/webhook-events";
import { events } from "../events";
import shareLinksModule from "../module";

function readJson(file: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(path.join(__dirname, "..", file), "utf8"),
  ) as Record<string, unknown>;
}

describe("the share-links module", () => {
  it("has no page, no menu and no command", () => {
    expect(shareLinksModule).toMatchObject({
      key: "share-links",
      nav: [],
      routePrefixes: [],
    });
    expect(shareLinksModule).not.toHaveProperty("commands");
  });

  it("labels its two audit actions", () => {
    expect(shareLinksModule).toMatchObject({
      auditActions: [
        { action: "share-links.created", labelKey: "audit-created" },
        { action: "share-links.revoked", labelKey: "audit-revoked" },
      ],
    });
  });

  it("is registered once", () => {
    expect(modules.filter(({ key }) => key === "share-links")).toEqual([
      shareLinksModule,
    ]);
  });
});

describe("the events of share links", () => {
  it.each(["share-links.created", "share-links.revoked"] as const)(
    "%s has the link and its record, never the address",
    (name) => {
      const record = {
        shareLinkId: "link-1",
        target: "quotes.version",
        targetId: "version-1",
      };

      expect(
        events[name].parse({
          ...record,
          url: "https://app.example.com/shared/quotes/abc",
          token: "abc",
          tokenHash: "def",
        }),
      ).toEqual(record);
    },
  );

  it("are described as experimental", () => {
    expect(readJson("extension-points.json").events).toEqual({
      "share-links.created": {
        stability: "experimental",
        description: expect.stringMatching(/\S \S/),
      },
      "share-links.revoked": {
        stability: "experimental",
        description: expect.stringMatching(/\S \S/),
      },
    });
  });

  it("are in the generated catalog and do not go out as webhooks", () => {
    expect(
      extensionPoints.events
        .map(({ key }: { key: string }) => key)
        .filter((key) => key.startsWith("share-links.")),
    ).toEqual(["share-links.created", "share-links.revoked"]);
    expect(
      webhookEventNames(extensionPoints).filter((name) =>
        name.startsWith("share-links."),
      ),
    ).toEqual([]);
  });
});

describe("the texts of share links", () => {
  it.each([
    ["en", "This record already has 10 working links. Close one of them first"],
    [
      "pl",
      "Ten rekord ma już 10 działających linków. Najpierw zamknij jeden z nich",
    ],
  ])("explain in %s the limit of working links", (locale, text) => {
    expect(readJson(`i18n/${locale}.json`)).toMatchObject({
      "audit-created": expect.stringMatching(/\S/),
      "audit-revoked": expect.stringMatching(/\S/),
      errors: { "too-many": text },
    });
  });
});
