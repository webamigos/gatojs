import { AsyncLocalStorage } from "node:async_hooks";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", async () => {
  const { waitingConfig } =
    await import("../../__tests__/waiting-access-fixture");
  return {
    default: { ...waitingConfig, security: { requestTenantGuard: "error" } },
  };
});
vi.mock("@/server-registry.generated", async () =>
  (await import("../../__tests__/digest-registry-fixture")).digestRegistry(),
);
vi.mock("@/modules.data.generated", async () => {
  const { waitingModules } =
    await import("../../__tests__/waiting-access-fixture");
  return { modules: waitingModules };
});
vi.mock("next-intl/server", () => {
  throw new Error("the worker has no next-intl/server");
});

import { untilWaitingOrSettled } from "@/features/users/__tests__/lock-interleave-fixture";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { createJobRegistry, createJobEnqueuer } from "@/shared/lib/jobs";
import { createMemoryJobRuntime } from "@/shared/lib/jobs/testing";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { createUser } from "@/test/integration/database";
import { captureLogs, type LogCapture } from "@/test/logs";
import { withInvoiceApprove } from "../../__tests__/invoice-workflow-fixture";
import { mailQueue } from "../../__tests__/digest-registry-fixture";
import { takeMails } from "../../__tests__/queued-mails-fixture";
import {
  remindedInvoices,
  runDigest,
} from "../../__tests__/digest-world-fixture";
import {
  lastSentOf,
  saveSetting,
} from "../../__tests__/mail-setting-rows-fixture";
import {
  createInvoiceWorld,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { orderWorkflow } from "../../__tests__/order-workflow-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import { contextOf, inJobOf } from "../../__tests__/transition-world-fixture";
import {
  invoices,
  orders,
  registerEverything,
  registerOnly,
} from "../../__tests__/waiting-registry-fixture";
import {
  minuteOf,
  seedMany,
  seedRecord,
} from "../../__tests__/waiting-rows-fixture";
import { waitingRecords } from "../waiting-records";

const MONDAY_10 = "2027-03-01T10:00:00.000Z";
const TUESDAY = "2027-03-02T07:00:00.000Z";
const WEDNESDAY = "2027-03-03T07:00:00.000Z";
const THURSDAY = "2027-03-04T07:00:00.000Z";
const FRIDAY = "2027-03-05T07:00:00.000Z";
const SATURDAY = "2027-03-06T07:00:00.000Z";

const EVERYBODY = [
  "fin@example.com",
  "head2@example.com",
  "head@example.com",
  "ola@example.com",
];

let world: InvoiceWorld;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(MONDAY_10) });
  probe.reset();
  mailQueue.reset();
  registerOnly({ invoices: [invoices()] });
  world = await createInvoiceWorld();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function run(
  at: string,
  options: { timezone?: string; enqueuedAt?: string } = {},
): Promise<{ sent: number }> {
  return runDigest({ organizationId: world.orgA, at, ...options });
}

async function recipients(): Promise<string[]> {
  return (await takeMails()).map(({ to }) => to);
}

async function mailedAt(
  at: string,
  options: { timezone?: string; enqueuedAt?: string } = {},
): Promise<string[]> {
  await run(at, options);
  return recipients();
}

function submit(amount: string, since = MONDAY_10, author = world.anna) {
  return seedRecord(author, { amount, since });
}

function subjectsTo(
  mails: Awaited<ReturnType<typeof takeMails>>,
): Record<string, string> {
  return Object.fromEntries(mails.map(({ to, subject }) => [to, subject]));
}

function onlyMembers(...people: OrgContext[]) {
  return prisma.member.deleteMany({
    where: {
      organizationId: world.orgA,
      userId: { notIn: people.map(({ userId }) => userId) },
    },
  });
}

describe("the mail about new records", () => {
  it("goes once to everybody who can decide, and not to the author", async () => {
    await submit("12000");

    expect(await run(TUESDAY)).toEqual({ sent: 4 });

    const mails = await takeMails();
    expect(subjectsTo(mails)).toEqual({
      "fin@example.com": "1 rekord czeka na Ciebie",
      "head2@example.com": "1 rekord czeka na Ciebie",
      "head@example.com": "1 rekord czeka na Ciebie",
      "ola@example.com": "1 rekord czeka na Ciebie",
    });
    expect(mails).toHaveLength(4);
    expect(mails.map(({ organizationId }) => organizationId)).toEqual([
      world.orgA,
      world.orgA,
      world.orgA,
      world.orgA,
    ]);
  });

  it("counts for each person only the records of this person", async () => {
    await submit("12000");
    await submit("500");
    await submit("600", MONDAY_10, world.head);

    await run(TUESDAY);

    expect(subjectsTo(await takeMails())).toEqual({
      "fin@example.com": "1 rekord czeka na Ciebie",
      "head2@example.com": "3 rekordy czekają na Ciebie",
      "head@example.com": "2 rekordy czekają na Ciebie",
      "ola@example.com": "3 rekordy czekają na Ciebie",
    });
  });

  it("is not sent again on the next day when nothing is new", async () => {
    await submit("12000");
    await run(TUESDAY);
    await takeMails();

    expect(await run(WEDNESDAY)).toEqual({ sent: 0 });
    expect(await recipients()).toEqual([]);
  });

  it("covers the whole time in which the worker was down, in one mail", async () => {
    await saveSetting(world.head, {
      enabled: true,
      lastSentAt: "2027-03-01T06:59:00.000Z",
    });
    await onlyMembers(world.head);
    await submit("100", "2027-03-01T06:00:00.000Z");
    await submit("200", "2027-03-01T12:00:00.000Z");
    await submit("300", "2027-03-03T12:00:00.000Z");
    await submit("400", "2027-03-05T06:58:00.000Z");

    expect(await run(FRIDAY, { enqueuedAt: TUESDAY })).toEqual({ sent: 1 });

    expect(subjectsTo(await takeMails())).toEqual({
      "head@example.com": "3 rekordy czekają na Ciebie",
    });
    expect(await mailedAt(SATURDAY)).toEqual([]);
  });

  it("goes to a new member with all the records that already wait", async () => {
    await submit("12000");
    await run(TUESDAY);
    await takeMails();
    const { id: userId } = await createUser({ email: "nina@example.com" });
    await prisma.member.create({
      data: { organizationId: world.orgA, userId, role: "finance" },
    });
    await submit("13000", "2027-02-20T10:00:00.000Z");

    await run(SATURDAY);

    expect(subjectsTo(await takeMails())).toEqual({
      "nina@example.com": "2 rekordy czekają na Ciebie",
    });
  });

  it("is sent at most once an hour with an hourly schedule, and only with something new", async () => {
    await onlyMembers(world.head);
    await submit("100");
    await submit("200", "2027-03-02T08:30:00.000Z");

    expect(await run("2027-03-02T07:00:00.000Z")).toEqual({ sent: 1 });
    expect(await run("2027-03-02T08:00:00.000Z")).toEqual({ sent: 0 });
    expect(await run("2027-03-02T09:00:00.000Z")).toEqual({ sent: 1 });
    expect(await run("2027-03-02T10:00:00.000Z")).toEqual({ sent: 0 });
    expect(await recipients()).toEqual([
      "head@example.com",
      "head@example.com",
    ]);
  });

  it("is not sent when no workflow is registered or its module is not in the project", async () => {
    await seedRecord(world.anna, {
      amount: "7",
      since: MONDAY_10,
      status: "open",
    });
    registerOnly({});
    expect(await run(TUESDAY)).toEqual({ sent: 0 });

    registerOnly({
      removed: [
        orders({
          workflow: {
            ...orderWorkflow,
            key: "removed.order",
            module: "removed",
          },
        }),
      ],
    });
    expect(await run(TUESDAY)).toEqual({ sent: 0 });
    expect(await recipients()).toEqual([]);
  });
});

describe("the minute before the run", () => {
  beforeEach(async () => {
    await onlyMembers(world.head);
  });

  it("is left to the next mail, because a change may still be saved", async () => {
    await submit("100", "2027-03-02T06:59:30.000Z");

    expect(await mailedAt(TUESDAY)).toEqual([]);
    expect(await lastSentOf(world.head)).toBeNull();
    expect(await mailedAt(WEDNESDAY)).toEqual(["head@example.com"]);
    expect(await mailedAt(THURSDAY)).toEqual([]);
  });

  it("is not lost when another record is in this mail", async () => {
    await submit("100", "2027-03-02T06:59:30.000Z");
    await submit("200");

    await run(TUESDAY);
    expect(subjectsTo(await takeMails())).toEqual({
      "head@example.com": "1 rekord czeka na Ciebie",
    });
    expect(await lastSentOf(world.head)).toBe("2027-03-02T06:59:00.000Z");

    await run(WEDNESDAY);
    expect(subjectsTo(await takeMails())).toEqual({
      "head@example.com": "1 rekord czeka na Ciebie",
    });
  });

  it("finds a record that was still being saved during the run", async () => {
    await submit("200");
    await run(TUESDAY);
    await takeMails();

    await submit("100", "2027-03-02T06:59:59.000Z");

    expect(await mailedAt(WEDNESDAY)).toEqual(["head@example.com"]);
  });

  it.each([
    ["exactly 60 seconds before the run", "2027-03-02T06:59:00.000Z", 1, 0],
    ["59.999 seconds before the run", "2027-03-02T06:59:00.001Z", 0, 1],
  ])(
    "has an edge that belongs to one mail: %s",
    async (_name, since, first, second) => {
      await submit("100", since);

      expect(await run(TUESDAY)).toEqual({ sent: first });
      expect(await run(WEDNESDAY)).toEqual({ sent: second });
      expect(await run(THURSDAY)).toEqual({ sent: 0 });
    },
  );

  it("has an edge that belongs to one mail also with the microseconds of the database", async () => {
    await submit("200");
    const { id } = await submit("100", "2027-03-02T06:59:00.000Z");
    await withoutTenantScope(
      "a since with microseconds",
      () =>
        prisma.$executeRaw`
        UPDATE invitations
           SET created_at = created_at + interval '400 microseconds'
         WHERE id = ${id}::uuid`,
    );

    await run(TUESDAY);
    await run(WEDNESDAY);
    await run(THURSDAY);

    const links = (await takeMails()).filter(({ html }) =>
      html.includes(`/invoices/${id}`),
    );
    expect(links).toHaveLength(1);
  });
});

describe("the date of the last mail", () => {
  it("is one minute before the run for the people who got a mail, and stays empty for the others", async () => {
    await submit("12000");

    await run(TUESDAY);

    expect(await lastSentOf(world.head)).toBe("2027-03-02T06:59:00.000Z");
    expect(await lastSentOf(world.fin)).toBe("2027-03-02T06:59:00.000Z");
    expect(await lastSentOf(world.anna)).toBeNull();
  });

  it("does not move on a day without a mail", async () => {
    await submit("12000");
    await run(TUESDAY);

    await run(WEDNESDAY);

    expect(await lastSentOf(world.head)).toBe("2027-03-02T06:59:00.000Z");
  });

  it("moves with the next mail", async () => {
    await submit("12000");
    await run(TUESDAY);
    await submit("13000", "2027-03-02T12:00:00.000Z");

    await run(WEDNESDAY);

    expect(await lastSentOf(world.head)).toBe("2027-03-03T06:59:00.000Z");
  });

  it("keeps the older records of a person who turned the mail on again out of the mail", async () => {
    await onlyMembers(world.head);
    await submit("100");
    await submit("200", "2027-03-03T12:00:00.000Z");
    await saveSetting(world.head, {
      enabled: true,
      lastSentAt: "2027-03-03T10:00:00.000Z",
    });

    await run(THURSDAY);

    expect(subjectsTo(await takeMails())).toEqual({
      "head@example.com": "1 rekord czeka na Ciebie",
    });
  });
});

describe("the reminder", () => {
  beforeEach(() => {
    registerOnly({ invoices: [remindedInvoices(3)] });
  });

  it("comes once, on the third day after the record was submitted", async () => {
    await submit("12000");

    expect(await mailedAt(TUESDAY)).toEqual(EVERYBODY);
    expect(await mailedAt(WEDNESDAY)).toEqual([]);
    expect(await mailedAt(THURSDAY)).toEqual(EVERYBODY);
    expect(await mailedAt(FRIDAY)).toEqual([]);
    expect(await mailedAt(SATURDAY)).toEqual([]);
  });

  it("comes later when the worker was down on its day", async () => {
    await submit("12000");
    await run(TUESDAY);
    await takeMails();

    expect(await mailedAt(FRIDAY, { enqueuedAt: THURSDAY })).toEqual(EVERYBODY);
    expect(await mailedAt(SATURDAY)).toEqual([]);
  });

  it("comes once with an hourly schedule, also around midnight", async () => {
    await onlyMembers(world.head);
    await submit("100");
    expect(await mailedAt("2027-03-02T07:00:00.000Z")).toEqual([
      "head@example.com",
    ]);

    expect(await mailedAt("2027-03-03T22:00:02.000Z")).toEqual([]);
    expect(await mailedAt("2027-03-03T23:00:02.000Z")).toEqual([
      "head@example.com",
    ]);
    expect(await mailedAt("2027-03-04T00:00:02.000Z")).toEqual([]);
    expect(await mailedAt("2027-03-04T01:00:02.000Z")).toEqual([]);
  });

  it("follows a changed number of days", async () => {
    await submit("12000");
    await run(TUESDAY);
    await takeMails();
    registerOnly({ invoices: [remindedInvoices(5)] });

    expect(await mailedAt(FRIDAY)).toEqual([]);
    expect(await mailedAt(SATURDAY)).toEqual(EVERYBODY);
  });

  it.each([
    [
      "late in the evening in New York",
      "America/New_York",
      "2027-03-02T04:30:00.000Z",
      [
        ["2027-03-02T13:00:00.000Z", 1],
        ["2027-03-03T13:00:00.000Z", 0],
        ["2027-03-04T13:00:00.000Z", 1],
        ["2027-03-05T13:00:00.000Z", 0],
      ],
    ],
    [
      "in the week in which New York changes the clock",
      "America/New_York",
      "2027-03-13T04:30:00.000Z",
      [
        ["2027-03-13T13:00:00.000Z", 1],
        ["2027-03-14T12:00:00.000Z", 0],
        ["2027-03-15T12:00:00.000Z", 1],
        ["2027-03-16T12:00:00.000Z", 0],
      ],
    ],
    [
      "in the week in which Warsaw changes the clock",
      "Europe/Warsaw",
      "2027-03-26T22:30:00.000Z",
      [
        ["2027-03-27T07:00:00.000Z", 1],
        ["2027-03-28T06:00:00.000Z", 0],
        ["2027-03-29T06:00:00.000Z", 1],
        ["2027-03-30T06:00:00.000Z", 0],
      ],
    ],
  ] as const)(
    "counts the days of the organization: %s",
    async (_name, timezone, since, runs) => {
      await onlyMembers(world.head);
      await submit("100", since);

      for (const [at, sent] of runs) {
        expect({ at, ...(await run(at, { timezone })) }).toEqual({ at, sent });
      }
    },
  );
});

describe("the people who get the mail", () => {
  it("are not the suspended ones, and are again those whose suspension has ended", async () => {
    await submit("12000");
    await prisma.user.update({
      where: { id: world.head.userId },
      data: { banned: true, banExpires: null },
    });
    await prisma.user.update({
      where: { id: world.head2.userId },
      data: { banned: true, banExpires: new Date("2027-03-01T07:00:00.000Z") },
    });
    await prisma.user.update({
      where: { id: world.fin.userId },
      data: { banned: true, banExpires: new Date("2027-03-03T06:00:00.000Z") },
    });

    expect(await mailedAt(TUESDAY)).toEqual([
      "head2@example.com",
      "ola@example.com",
    ]);
    expect(await lastSentOf(world.head)).toBeNull();
    expect(await mailedAt(WEDNESDAY)).toEqual(["fin@example.com"]);
  });

  it("are not those who turned it off, and the page still has their records", async () => {
    await submit("12000");
    await saveSetting(world.head, { enabled: false });

    expect(await mailedAt(TUESDAY)).toEqual([
      "fin@example.com",
      "head2@example.com",
      "ola@example.com",
    ]);
    expect(await lastSentOf(world.head)).toBeNull();
    const { rows } = await inJobOf(world.head, () =>
      waitingRecords(world.head, { limit: 50 }),
    );
    expect(rows.map(({ label }) => label)).toEqual(["FV 12000"]);
  });

  it("have the role of a member, also when they are a global admin", async () => {
    registerEverything();
    await submit("12000");
    await seedRecord(world.anna, {
      amount: "7",
      since: MONDAY_10,
      status: "open",
    });
    await prisma.user.updateMany({
      where: { id: { in: [world.anna.userId, world.fin.userId] } },
      data: { role: "admin" },
    });

    await run(TUESDAY);

    expect(subjectsTo(await takeMails())).toEqual({
      "fin@example.com": "1 rekord czeka na Ciebie",
      "head2@example.com": "1 rekord czeka na Ciebie",
      "head@example.com": "1 rekord czeka na Ciebie",
      "ola@example.com": "2 rekordy czekają na Ciebie",
    });
  });

  it("include an admin, a custom role based on admin or member, and treat an unknown role as a member", async () => {
    registerEverything();
    await onlyMembers(world.anna);
    await submit("12000");
    await seedRecord(world.anna, {
      amount: "7",
      since: MONDAY_10,
      status: "open",
    });
    for (const role of ["admin", "controller", "retired"]) {
      const { id: userId } = await createUser({ email: `${role}@example.com` });
      await prisma.member.create({
        data: { organizationId: world.orgA, userId, role },
      });
    }

    await run(TUESDAY);

    expect(subjectsTo(await takeMails())).toEqual({
      "admin@example.com": "1 rekord czeka na Ciebie",
      "controller@example.com": "1 rekord czeka na Ciebie",
    });
  });

  it("belong to the organization of the job, and hear nothing about another one", async () => {
    await prisma.member.create({
      data: {
        organizationId: world.orgB,
        userId: world.head.userId,
        role: "head",
      },
    });
    await submit("500");
    await submit("600", MONDAY_10, world.neighbour);
    await submit("700", MONDAY_10, world.neighbour);

    expect(await mailedAt(TUESDAY)).toEqual([
      "head2@example.com",
      "head@example.com",
      "ola@example.com",
    ]);
    const headInB = { ...world.head, organizationId: world.orgB };
    expect(await lastSentOf(headInB)).toBeNull();

    await runDigest({ organizationId: world.orgB, at: WEDNESDAY });
    expect(subjectsTo(await takeMails())).toEqual({
      "head@example.com": "2 rekordy czekają na Ciebie",
    });
    expect(await lastSentOf(world.head)).toBe("2027-03-02T06:59:00.000Z");
    expect(await lastSentOf(headInB)).toBe("2027-03-03T06:59:00.000Z");
  });

  it("follow their own setting of this organization", async () => {
    await prisma.member.create({
      data: {
        organizationId: world.orgB,
        userId: world.head.userId,
        role: "head",
      },
    });
    await saveSetting(contextOf(world.head.userId, world.orgB), {
      enabled: false,
    });
    await submit("12000");

    expect(await mailedAt(TUESDAY)).toEqual(EVERYBODY);
  });
});

describe("two runs", () => {
  it("one after the other send one mail", async () => {
    await submit("12000");

    expect(await run(TUESDAY)).toEqual({ sent: 4 });
    expect(await run("2027-03-02T07:00:05.000Z")).toEqual({ sent: 0 });
    expect(await recipients()).toEqual(EVERYBODY);
  });

  it.each([
    ["the first mail of a person", undefined],
    ["a later mail", "2027-03-01T06:59:00.000Z"],
  ])("at the same time send one mail: %s", async (_name, lastSentAt) => {
    await onlyMembers(world.head);
    if (lastSentAt !== undefined) {
      await saveSetting(world.head, { enabled: true, lastSentAt });
    }
    await submit("100");
    const outsideTheJob = AsyncLocalStorage.snapshot();
    let second: Promise<{ sent: number }> | undefined;
    mailQueue.beforeMail = async () => {
      mailQueue.beforeMail = async () => undefined;
      const started = run(TUESDAY);
      second = started;
      await outsideTheJob(() => untilWaitingOrSettled(started));
    };

    const first = await run(TUESDAY);

    expect(second).toBeDefined();
    expect([first.sent, (await second)?.sent].toSorted()).toEqual([0, 1]);
    expect(await recipients()).toEqual(["head@example.com"]);
  });
});

describe("records that could not be read", () => {
  const registerUnnamed = () =>
    registerOnly({
      invoices: [
        invoices({
          describe: ({ id, role }) => {
            if (role === "500") {
              throw new Error("Supplier Kowalski has no name");
            }
            return { label: `FV ${role}`, href: `/invoices/${id}` };
          },
        }),
      ],
    });

  beforeEach(async () => {
    await onlyMembers(world.head);
    registerUnnamed();
  });

  it("do not stop the mail about the others, and the date moves as usual", async () => {
    await submit("500");
    await submit("600");

    expect(await run(TUESDAY)).toEqual({ sent: 1 });
    expect(subjectsTo(await takeMails())).toEqual({
      "head@example.com": "1 rekord czeka na Ciebie",
    });
    expect(await lastSentOf(world.head)).toBe("2027-03-02T06:59:00.000Z");

    registerOnly({ invoices: [invoices()] });
    expect(await mailedAt(WEDNESDAY)).toEqual([]);
    expect(await lastSentOf(world.head)).toBe("2027-03-02T06:59:00.000Z");
  });

  it.each([
    ["stays empty", undefined, null],
    [
      "stays at the last mail",
      "2027-03-01T06:59:00.000Z",
      "2027-03-01T06:59:00.000Z",
    ],
  ])(
    "send no mail when nothing else waits, and the date %s until they can be read",
    async (_name, lastSentAt, kept) => {
      if (lastSentAt !== undefined) {
        await saveSetting(world.head, { enabled: true, lastSentAt });
      }
      await submit("500");

      expect(await run(TUESDAY)).toEqual({ sent: 0 });
      expect(await recipients()).toEqual([]);
      expect(await lastSentOf(world.head)).toBe(kept);

      registerOnly({ invoices: [invoices()] });
      expect(await mailedAt(WEDNESDAY)).toEqual(["head@example.com"]);
      expect(await lastSentOf(world.head)).toBe("2027-03-03T06:59:00.000Z");
    },
  );
});

describe("the work of a run", () => {
  const askedFor: (string | null)[] = [];

  beforeEach(() => {
    askedFor.length = 0;
    registerOnly({
      invoices: [
        invoices({
          where: ({ userId }) => {
            askedFor.push(userId);
            return {};
          },
        }),
      ],
    });
  });

  it("reads no records for a person who turned the mail off", async () => {
    await onlyMembers(world.head, world.head2);
    await saveSetting(world.head, {
      enabled: false,
      lastSentAt: "2027-02-01T06:59:00.000Z",
    });
    await submit("500");

    expect(await run(TUESDAY)).toEqual({ sent: 1 });

    expect(askedFor).toEqual([world.head2.userId]);
    expect(await recipients()).toEqual(["head2@example.com"]);
    expect(await lastSentOf(world.head)).toBe("2027-02-01T06:59:00.000Z");
  });

  it("goes through the members in the order of their ids, not of their rows", async () => {
    await onlyMembers();
    for (const [id, { userId }] of [
      ["0190a000-0000-7000-8000-000000000003", world.head],
      ["0190a000-0000-7000-8000-000000000001", world.head2],
      ["0190a000-0000-7000-8000-000000000002", world.ola],
    ] as const) {
      await prisma.member.create({
        data: { id, organizationId: world.orgA, userId, role: "head" },
      });
    }

    await run(TUESDAY);

    expect(askedFor).toEqual([
      world.head2.userId,
      world.ola.userId,
      world.head.userId,
    ]);
  });

  it("ends between two people when the worker stops, and the next run goes on", async () => {
    await onlyMembers(world.head, world.head2);
    await submit("500");
    const worker = new AbortController();
    mailQueue.beforeMail = async () => {
      worker.abort(new Error("the worker stops"));
    };

    await expect(
      runDigest({
        organizationId: world.orgA,
        at: TUESDAY,
        signal: worker.signal,
      }),
    ).rejects.toThrow("the worker stops");

    const before = await recipients();
    expect(before).toHaveLength(1);
    mailQueue.reset();
    const after = await mailedAt(WEDNESDAY);
    expect(after).toHaveLength(1);
    expect([...before, ...after].toSorted()).toEqual([
      "head2@example.com",
      "head@example.com",
    ]);
  });
});

describe("a failure for one person", () => {
  it("ends the job with the number of failed and of all mails", async () => {
    await onlyMembers(world.head, world.head2, world.ola);
    await submit("500");
    mailQueue.failsFor.add("head@example.com");

    await expect(run(TUESDAY)).rejects.toMatchObject({
      message: "1 of 3 waiting digests were not sent",
    });
  });

  it.each([
    ["head@example.com", () => world.head],
    ["ola@example.com", () => world.ola],
  ])(
    "leaves the others with their mail, and the next run reaches only %s",
    async (failing, person) => {
      await submit("12000");
      mailQueue.failsFor.add(failing);

      await expect(run(TUESDAY)).rejects.toThrow();

      expect(await recipients()).toEqual(
        {
          "head@example.com": [
            "fin@example.com",
            "head2@example.com",
            "ola@example.com",
          ],
          "ola@example.com": [
            "fin@example.com",
            "head2@example.com",
            "head@example.com",
          ],
        }[failing],
      );
      expect(await lastSentOf(person())).toBeNull();

      mailQueue.failsFor.clear();
      expect(await run("2027-03-02T07:01:00.000Z")).toEqual({ sent: 1 });
      expect(await recipients()).toEqual([failing]);
      expect(await lastSentOf(person())).toBe("2027-03-02T07:00:00.000Z");
    },
  );

  it("keeps the date of the last mail that this person got", async () => {
    await submit("12000");
    await run(TUESDAY);
    await takeMails();
    await submit("13000", "2027-03-02T12:00:00.000Z");
    mailQueue.failsFor.add("head@example.com");

    await expect(run(WEDNESDAY)).rejects.toThrow();

    expect(await lastSentOf(world.head)).toBe("2027-03-02T06:59:00.000Z");
    expect(await lastSentOf(world.fin)).toBe("2027-03-03T06:59:00.000Z");
  });

  it("does not stop the others when the records of this person cannot be read", async () => {
    registerOnly({
      invoices: [
        invoices({
          where: ({ userId }) =>
            userId === world.head.userId ? { id: "not-an-id" } : {},
        }),
      ],
    });
    await submit("12000");

    await expect(run(TUESDAY)).rejects.toThrow();

    expect(await recipients()).toEqual([
      "fin@example.com",
      "head2@example.com",
      "ola@example.com",
    ]);
  });

  it("is tried again by the job, and nobody gets two mails", async () => {
    const { jobs, schedules } = await import("../../jobs");
    vi.setSystemTime(new Date(TUESDAY));
    await submit("12000");
    mailQueue.failsOnceFor.add("head@example.com");
    const registry = createJobRegistry({
      jobs: [{ module: "workflows", value: jobs }],
      schedules: [{ module: "workflows", value: schedules }],
    });
    const runtime = createMemoryJobRuntime({
      registry,
      timezone: "Europe/Warsaw",
    });
    const enqueue = createJobEnqueuer({
      registry: () => registry,
      runtimes: () => [runtime],
    });

    await enqueue(
      { organizationId: world.orgA, actorUserId: null, serviceMode: false },
      "workflows.waiting-digest",
      {},
    );

    expect(await runtime.drain()).toMatchObject([
      { job: "workflows.waiting-digest", status: "completed", attempts: 2 },
    ]);
    expect(await recipients()).toEqual(EVERYBODY);
  });
});

describe("the log of a run", () => {
  let logs: LogCapture;

  beforeEach(async () => {
    await onlyMembers(world.head);
    logs = captureLogs();
  });

  afterEach(() => {
    logs.restore();
  });

  function entriesWith(code: string) {
    return logs.records.filter(({ attributes }) => attributes?.code === code);
  }

  it.each([
    [
      "mail.invalid-recipient",
      () =>
        prisma.user.update({
          where: { id: world.head.userId },
          data: { email: "head@intranet" },
        }),
    ],
    [
      "mail.queue-failed",
      async () => mailQueue.failsFor.add("head@example.com"),
    ],
  ])(
    "has the reason %s of a refused mail, without an address or a name",
    async (reason, prepare) => {
      await prepare();
      await submit("500");

      await expect(run(TUESDAY)).rejects.toThrow();

      const entries = entriesWith("WORKFLOW_DIGEST_FAILED");
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        level: "error",
        message: "A waiting digest was not sent",
        attributes: {
          userId: world.head.userId,
          err: "DigestNotQueuedError",
        },
      });
      expect(Object.values(entries[0]?.attributes ?? {})).toContain(reason);
      expect(JSON.stringify(entries)).not.toMatch(
        /head@|intranet|example\.com|FV 500/,
      );
    },
  );

  function registerRefusing(): void {
    registerOnly({
      invoices: [
        invoices({
          workflow: withInvoiceApprove({
            refuse: ({ email }) =>
              email === "shown@example.com" ? null : "invoices.hidden",
          }),
        }),
      ],
    });
  }

  function seedHidden(count: number, shownAt?: number) {
    return seedMany(world.anna, count, (index) => ({
      amount: "500",
      since: minuteOf("2027-03-01", index),
      email: index === shownAt ? "shown@example.com" : "hidden@example.com",
    }));
  }

  it.each([
    ["no earlier mail", undefined, null],
    ["an earlier mail", "2027-02-28T06:59:00.000Z", "2027-02-28T06:59:00.000Z"],
  ])(
    "warns once when the 500 records that were read leave nothing for a person with %s",
    async (_name, lastSentAt, kept) => {
      if (lastSentAt !== undefined) {
        await saveSetting(world.head, { enabled: true, lastSentAt });
      }
      registerRefusing();
      await seedHidden(501);

      expect(await run(TUESDAY)).toEqual({ sent: 0 });

      expect(entriesWith("WORKFLOW_DIGEST_LIMIT_REACHED")).toMatchObject([
        {
          level: "warn",
          message: "The records that were read leave nothing for a person",
          attributes: {
            organizationId: world.orgA,
            userId: world.head.userId,
          },
        },
      ]);
      expect(await recipients()).toEqual([]);
      expect(await lastSentOf(world.head)).toBe(kept);
    },
  );

  it("has no such warning when a mail goes out", async () => {
    registerRefusing();
    await seedHidden(501, 3);

    expect(await run(TUESDAY)).toEqual({ sent: 1 });

    expect(entriesWith("WORKFLOW_DIGEST_LIMIT_REACHED")).toEqual([]);
  });

  it("has no such warning when all records were read", async () => {
    registerRefusing();
    await seedHidden(499);

    expect(await run(TUESDAY)).toEqual({ sent: 0 });

    expect(entriesWith("WORKFLOW_DIGEST_LIMIT_REACHED")).toEqual([]);
  });
});
