import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extensionPoints } from "@/extension-points.generated";
import { modules } from "@/modules.data.generated";
import { webhookEventNames } from "@/shared/lib/events/webhook-events";
import { emittedByCallers, events } from "../events";
import shareLinksModule from "../module";

function readJson(file: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(path.join(__dirname, "..", file), "utf8"),
  ) as Record<string, unknown>;
}

describe("the share-links module", () => {
  it("has no page and no menu, and one command that closes a link", () => {
    expect(shareLinksModule).toMatchObject({
      key: "share-links",
      nav: [],
      routePrefixes: [],
      commands: ["share-links.revoke"],
    });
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
  it.each([
    "share-links.created",
    "share-links.revoked",
    "share-links.opened",
  ] as const)("%s has the link and its record, never the address", (name) => {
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
  });

  it("leave the opening to the module and the others to callers", () => {
    expect(emittedByCallers).toEqual([
      "share-links.created",
      "share-links.revoked",
    ]);
  });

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
      "share-links.opened": {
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
    ).toEqual([
      "share-links.created",
      "share-links.opened",
      "share-links.revoked",
    ]);
    expect(
      webhookEventNames(extensionPoints).filter((name) =>
        name.startsWith("share-links."),
      ),
    ).toEqual([]);
  });
});

describe("the command of share links", () => {
  it("is in the generated catalog as experimental", () => {
    expect(
      extensionPoints.commands.filter(
        ({ module }: { module: string }) => module === "share-links",
      ),
    ).toEqual([
      {
        key: "share-links.revoke",
        module: "share-links",
        stability: "experimental",
        description: expect.stringMatching(/\S \S/),
      },
    ]);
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

  it.each([
    ["en", "The link could not be closed. Try again"],
    ["pl", "Nie udało się zamknąć linku. Spróbuj ponownie"],
  ])("explain in %s a link that was not closed", (locale, text) => {
    expect(readJson(`i18n/${locale}.json`)).toMatchObject({
      errors: { "close-failed": text },
    });
  });
});
