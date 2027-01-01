import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/modules.data.generated", async () => {
  const { moduleNamed } = await import("../../__tests__/share-links-fixture");
  return { modules: [moduleNamed("share-links"), moduleNamed("quotes")] };
});
vi.mock("@/server-registry.generated", async () => {
  const { quoteTarget, targetsOf } =
    await import("../../__tests__/share-links-fixture");
  return {
    gatoConfig: {},
    env: { APP_URL: "https://app.example.com" },
    moduleShareTargets: [targetsOf("quotes", quoteTarget)],
  };
});

import { ORG_A } from "../../__tests__/share-links-fixture";
import { createShareLink } from "../../api";
import type { ShareLinkTransaction } from "../share-link-record";

const NOW = new Date("2027-03-01T10:00:00.000Z");
const PERSON = "0190a000-0000-7000-8000-0000000000c1";
const RECORD = "0190a000-0000-7000-8000-0000000000d1";

const untouchedDatabase = new Proxy(
  {},
  {
    get(_target, property) {
      throw new Error(`the database was asked: ${String(property)}`);
    },
  },
) as ShareLinkTransaction;

function create(overrides: { target?: string; expiresAt?: Date }) {
  return createShareLink(
    untouchedDatabase,
    { organizationId: ORG_A, userId: PERSON },
    {
      target: "quotes.version",
      targetId: RECORD,
      expiresAt: new Date("2027-04-01T00:00:00.000Z"),
      ...overrides,
    },
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  return () => vi.useRealTimers();
});

describe("a new link", () => {
  it.each([
    ["in the past", new Date("2027-02-28T10:00:00.000Z")],
    ["a millisecond ago", new Date("2027-03-01T09:59:59.999Z")],
    ["at this moment", new Date("2027-03-01T10:00:00.000Z")],
    ["that is not a date", new Date("tomorrow")],
    ["in 11 years", new Date("2038-03-01T10:00:00.000Z")],
    ["a millisecond after 10 years", new Date("2037-03-01T10:00:00.001Z")],
  ])(
    "is refused with an end %s, before the database",
    async (_label, expiresAt) => {
      await expect(create({ expiresAt })).rejects.toMatchObject({
        name: "ShareLinkError",
        message:
          "A share link must end in the future, at most 10 years from now",
      });
    },
  );

  it.each([
    ["in a millisecond", new Date("2027-03-01T10:00:00.001Z")],
    ["in exactly 10 years", new Date("2037-03-01T10:00:00.000Z")],
  ])("goes to the database with an end %s", async (_label, expiresAt) => {
    await expect(create({ expiresAt })).rejects.toThrow(
      "the database was asked",
    );
  });

  it.each(["quotes.versions", "documents.file", ""])(
    "is refused for the unknown target %j, before the database",
    async (target) => {
      await expect(create({ target })).rejects.toMatchObject({
        name: "ShareLinkError",
        message: expect.stringContaining(target),
      });
    },
  );
});

describe("the lock around the count of working links", () => {
  it.each([
    [RECORD, "share-links:0190a000-0000-7000-8000-0000000000d1"],
    [
      "0190a000-0000-7000-8000-0000000000d2",
      "share-links:0190a000-0000-7000-8000-0000000000d2",
    ],
  ])("of the record %s has its own name", async (targetId, name) => {
    const locks: unknown[] = [];
    const database = {
      $executeRaw: async ({ values }: { values: unknown[] }) => {
        locks.push(values);
        throw new Error("the lock was asked for");
      },
    } as unknown as ShareLinkTransaction;

    await expect(
      createShareLink(
        database,
        { organizationId: ORG_A, userId: PERSON },
        {
          target: "quotes.version",
          targetId,
          expiresAt: new Date("2027-04-01T00:00:00.000Z"),
        },
      ),
    ).rejects.toThrow("the lock was asked for");
    expect(locks).toEqual([[name, ORG_A]]);
  });
});
