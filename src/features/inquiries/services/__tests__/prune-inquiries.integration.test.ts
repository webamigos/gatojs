import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock(
  "next/headers",
  async () => (await import("../../__tests__/next-mocks")).nextHeaders,
);
vi.mock(
  "next-intl/server",
  async () => (await import("../../__tests__/next-mocks")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("../../__tests__/next-mocks")).routingThatRedirects,
);
vi.mock("@/shared/lib/redis/client", async (importOriginal) =>
  (await import("../../__tests__/next-mocks")).withoutRedis(
    await importOriginal<typeof import("@/shared/lib/redis/client")>(),
  ),
);

import { runWhileUncommitted } from "@/features/contacts/__tests__/people-fixture";
import { prisma } from "@/shared/lib/prisma";
import { ORG_A, ORG_B, OTHER_KEY } from "../../__tests__/inquiries-data";
import {
  allowWrites,
  createWorld,
  NOW,
  seedForm,
} from "../../__tests__/inquiries-fixture";
import {
  linkPerson,
  seedCompany,
  seedPerson,
  storedCompany,
  storedPerson,
} from "../../__tests__/inquiry-contact-fixture";
import {
  seedInquiry,
  storedInquiry,
} from "../../__tests__/inquiry-work-fixture";
import {
  historyIds,
  keepFor,
  LONG_AGO,
  reopenAfterDeleteOf,
  runDeclaredPrune,
  runPrune,
  seedChange,
  seedManyDone,
  storedIds,
} from "../../__tests__/prune-fixture";

let formId: string;
let formOfB: string;

function seed(status: string, statusSince: string, fields: object = {}) {
  return seedInquiry(ORG_A, formId, {
    status,
    statusSince: new Date(statusSince),
    ...fields,
  });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  await createWorld();
  formId = await seedForm(ORG_A);
  formOfB = await seedForm(ORG_B, { key: OTHER_KEY });
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("an inquiry after its time", () => {
  it.each([
    ["done for 12 months and 1 day", "done", "2026-02-28T10:00:00.000Z"],
    ["done for 12 months and 1 second", "done", "2026-03-01T09:59:59.000Z"],
    ["spam for 31 days", "spam", "2027-01-29T10:00:00.000Z"],
    ["spam for 30 days and 1 second", "spam", "2027-01-30T09:59:59.000Z"],
  ])("is deleted when it is %s", async (_label, status, since) => {
    await seed(status, since);

    expect(await runPrune(ORG_A)).toEqual({ deleted: 1 });

    expect(await storedIds()).toEqual([]);
  });

  it.each([
    ["done for 11 months", "done", "2026-04-01T10:00:00.000Z"],
    ["done for 12 months to the second", "done", "2026-03-01T10:00:00.000Z"],
    ["spam for 29 days", "spam", "2027-01-31T10:00:00.000Z"],
    ["spam for 30 days to the second", "spam", "2027-01-30T10:00:00.000Z"],
    ["in progress for 2 years", "in_progress", "2025-03-01T10:00:00.000Z"],
    ["new for 2 years", "new", "2025-03-01T10:00:00.000Z"],
  ])("stays when it is %s", async (_label, status, since) => {
    const id = await seed(status, since);
    const before = await storedInquiry(id);

    expect(await runPrune(ORG_A)).toEqual({ deleted: 0 });

    expect(await storedInquiry(id)).toEqual(before);
  });

  it("counts from the last change of the status, not from the day it came", async () => {
    const old = { createdAt: new Date("2024-01-01T10:00:00.000Z") };
    const kept = [
      await seed("done", "2027-02-28T10:00:00.000Z", old),
      await seed("spam", "2027-02-28T10:00:00.000Z", old),
    ];
    await seed("done", "2026-02-01T10:00:00.000Z", { createdAt: NOW });

    expect(await runPrune(ORG_A)).toEqual({ deleted: 1 });

    expect(await storedIds()).toEqual(kept.toSorted());
  });
});

describe("the time set by the organization", () => {
  it("is 24 months only in A", async () => {
    await keepFor(ORG_A, 24);
    const since = { status: "done", statusSince: LONG_AGO };
    const own = await seedInquiry(ORG_A, formId, since);
    await seedInquiry(ORG_B, formOfB, since);

    expect(await runPrune(ORG_A)).toEqual({ deleted: 0 });
    expect(await runPrune(ORG_B)).toEqual({ deleted: 1 });

    expect(await storedIds()).toEqual([own]);
  });

  it("of 1 month does not change the 30 days of spam", async () => {
    await keepFor(ORG_A, 1);
    await seed("done", "2027-01-31T10:00:00.000Z");
    const spam = await seed("spam", "2027-01-31T10:00:00.000Z");
    const fresh = await seed("done", "2027-02-02T10:00:00.000Z");

    expect(await runPrune(ORG_A)).toEqual({ deleted: 1 });

    expect(await storedIds()).toEqual([spam, fresh].toSorted());
  });
});

describe("what goes with a deleted inquiry", () => {
  it("is its own history, and nothing of others", async () => {
    const old = await seed("done", "2026-02-01T10:00:00.000Z", {
      id: "0190a000-0000-7000-8000-000000000001",
    });
    const fresh = await seed("done", "2027-02-01T10:00:00.000Z", {
      id: "0190a000-0000-7000-8000-000000000002",
    });
    await seedChange(ORG_A, old);
    await seedChange(ORG_A, old);
    await seedChange(ORG_A, old, "orders.order");
    await seedChange(ORG_A, fresh);

    expect(await runPrune(ORG_A)).toEqual({ deleted: 1 });

    expect(await historyIds()).toEqual([
      ["orders.order", old],
      ["inquiries.inquiry", fresh],
    ]);
  });

  it("is not its person or its company", async () => {
    const personId = await seedPerson(ORG_A, { lastName: "Nowak" });
    const companyId = await seedCompany(ORG_A, "Northwind");
    await linkPerson(ORG_A, companyId, personId);
    const before = [
      await storedPerson(personId),
      await storedCompany(companyId),
    ];
    await seed("done", "2026-02-01T10:00:00.000Z", { personId, companyId });

    expect(await runPrune(ORG_A)).toEqual({ deleted: 1 });

    expect([
      await storedPerson(personId),
      await storedCompany(companyId),
    ]).toEqual(before);
  });
});

describe("another organization", () => {
  it("keeps its old inquiries and their history", async () => {
    const foreign = await seedInquiry(ORG_B, formOfB, {
      status: "done",
      statusSince: LONG_AGO,
    });
    await seedChange(ORG_B, foreign);
    await seed("done", "2026-02-01T10:00:00.000Z");

    expect(await runPrune(ORG_A)).toEqual({ deleted: 1 });

    expect(await storedIds()).toEqual([foreign]);
    expect(await historyIds()).toEqual([["inquiries.inquiry", foreign]]);
  });
});

describe("an inquiry opened again while the job runs", () => {
  it("stays with its history when it was opened after it was read", async () => {
    const [first = "", second = ""] = await seedManyDone(ORG_A, formId, 2);
    await reopenAfterDeleteOf(first, second);

    expect(await runPrune(ORG_A)).toEqual({ deleted: 1 });

    expect(await storedIds()).toEqual([second]);
    expect(await historyIds()).toEqual([["inquiries.inquiry", second]]);
    expect(await storedInquiry(second)).toMatchObject({
      status: "in_progress",
    });
  });

  it("stays when the change is saved while the job waits for it", async () => {
    const [id = ""] = await seedManyDone(ORG_A, formId, 1);

    const result = await runWhileUncommitted(
      async (tx) => {
        await tx.inquiry.updateMany({
          where: { id },
          data: { status: "in_progress" },
        });
      },
      () => runPrune(ORG_A),
    );

    expect(result).toEqual({ deleted: 0 });
    expect(await storedIds()).toEqual([id]);
    expect(await historyIds()).toEqual([["inquiries.inquiry", id]]);
  });
});

describe("the job", () => {
  it("is the one that the module declares", async () => {
    await seed("done", "2026-02-01T10:00:00.000Z");

    await runDeclaredPrune(ORG_A);

    expect(await storedIds()).toEqual([]);
  });

  it("started twice at the same moment deletes an inquiry once", async () => {
    await seed("done", "2026-02-01T10:00:00.000Z");

    const runs = await Promise.all([runPrune(ORG_A), runPrune(ORG_A)]);

    expect(runs).toContainEqual({ deleted: 1 });
    expect(runs).toContainEqual({ deleted: 0 });
  });
});
