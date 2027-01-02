import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { updateSettingsCommand } from "../services/commands/update-settings-command";
import { getSettingsQuery } from "../services/queries/get-settings-query";
import {
  audits,
  createQuotesWorld,
  forgetQuoteTraces,
  INVALID_INPUT,
  NEW_VERSION,
  NOW,
  received,
  RECORD_CHANGED,
  recordQuoteTraces,
  SAVED_AT,
  SAVED_VERSION,
  sentEvents,
  signInAs,
  storedQuotes,
  type QuotesWorld,
} from "./quotes-fixture";

let world: QuotesWorld;

function save(fields: object = {}) {
  return updateSettingsCommand({
    version: SAVED_VERSION,
    approvalsOn: true,
    maxDiscountPercent: "10",
    validForDays: 30,
    linkDaysAfterEnd: 90,
    consentText: { en: "I accept", pl: "Akceptuję" },
    ...fields,
  });
}

function seed(
  organizationId: string,
  fields: Partial<Prisma.QuoteSettingsUncheckedCreateInput> = {},
) {
  return withoutTenantScope("test seed", () =>
    prisma.quoteSettings.create({
      data: {
        createdAt: SAVED_AT,
        updatedAt: SAVED_AT,
        maxDiscountPercent: "10",
        consentText: { en: "I accept", pl: "Akceptuję" },
        ...fields,
        organizationId,
      },
    }),
  );
}

async function storedSettings(organizationId: string) {
  return (await storedQuotes(organizationId)).settings;
}

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createQuotesWorld();
  await signInAs(world.olga, world.orgA);
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the settings before the first save", () => {
  it("are the ones of the spec", async () => {
    expect(await getSettingsQuery()).toStrictEqual({
      version: null,
      approvalsOn: true,
      maxDiscountPercent: "0",
      validForDays: 30,
      linkDaysAfterEnd: 90,
      consentText: {},
    });
  });

  it("are saved with an empty version, and the event names what changed", async () => {
    expect(
      await save({
        version: null,
        approvalsOn: false,
        maxDiscountPercent: "12.50",
        consentText: { en: "I agree" },
      }),
    ).toEqual({ success: true });

    expect(await getSettingsQuery()).toEqual({
      version: NEW_VERSION,
      approvalsOn: false,
      maxDiscountPercent: "12.5",
      validForDays: 30,
      linkDaysAfterEnd: 90,
      consentText: { en: "I agree" },
    });
    expect(sentEvents()).toEqual([
      {
        name: "quotes.settings-changed",
        payload: {
          changedFields: ["approvalsOn", "maxDiscountPercent", "consentText"],
        },
      },
    ]);
    expect(JSON.stringify(received)).not.toMatch(/12\.5|I agree/);
  });

  it("refuse a version", async () => {
    expect(await save()).toEqual(RECORD_CHANGED);
    expect(await storedSettings(world.orgA)).toEqual([]);
  });

  it("are saved once by two people at the same moment", async () => {
    const results = await Promise.all([
      save({ version: null, validForDays: 7 }),
      save({ version: null, validForDays: 14 }),
    ]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([RECORD_CHANGED]);
    expect(await storedSettings(world.orgA)).toMatchObject([
      { validForDays: results[0]?.success ? 7 : 14 },
    ]);
  });
});

describe("changed settings", () => {
  beforeEach(async () => {
    await seed(world.orgA);
  });

  it("are in the log with the person who turned the approvals off", async () => {
    expect(await save({ approvalsOn: false })).toEqual({ success: true });

    expect(audits).toEqual([
      expect.objectContaining({
        organizationId: world.orgA,
        actorUserId: world.olga.id,
        action: "quotes.settings-changed",
        entityType: "quotes.settings",
      }),
    ]);
    expect(JSON.stringify(audits)).toContain("approvalsOn");
    expect(sentEvents()).toEqual([
      {
        name: "quotes.settings-changed",
        payload: { changedFields: ["approvalsOn"] },
      },
    ]);
  });

  it("without a change write nothing and succeed", async () => {
    expect(await save({ maxDiscountPercent: "10.00" })).toEqual({
      success: true,
    });
    expect(await getSettingsQuery()).toMatchObject({ version: SAVED_VERSION });
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });

  it.each([null, "2027-03-01T08:59:59.999Z"])(
    "are refused with the old version %j",
    async (version) => {
      const before = await storedQuotes();

      expect(await save({ version, validForDays: 7 })).toEqual(RECORD_CHANGED);

      expect(await storedQuotes()).toEqual(before);
      expect(received).toEqual([]);
      expect(audits).toEqual([]);
    },
  );

  it.each([
    { validForDays: 0 },
    { maxDiscountPercent: "100.01" },
    { consentText: { xx: "text" } },
    { organizationId: "0190a000-0000-7000-8000-0000000000aa" },
  ])("are refused with %o", async (fields) => {
    expect(await save(fields)).toEqual(INVALID_INPUT);
    expect(await storedSettings(world.orgA)).toMatchObject([
      { validForDays: 30, updatedAt: SAVED_AT },
    ]);
  });

  it("do not touch another organization", async () => {
    await seed(world.orgB, { validForDays: 5 });

    await save({ validForDays: 7 });

    expect(await storedSettings(world.orgB)).toMatchObject([
      { validForDays: 5, updatedAt: SAVED_AT },
    ]);
    await signInAs(world.celina, world.orgB);
    expect(await getSettingsQuery()).toMatchObject({ validForDays: 5 });
  });
});
