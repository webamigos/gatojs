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
  (await import("../../__tests__/expiry-registry-fixture")).expiryRegistry(),
);
vi.mock("@/modules.data.generated", async () => {
  const { waitingModules } =
    await import("../../__tests__/waiting-access-fixture");
  return { modules: waitingModules };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next-intl/server", async () => {
  const { serverIntl } = await import("../../__tests__/request-intl-fixture");
  return serverIntl;
});
vi.mock("@/i18n/routing", () => ({
  redirect: ({ href }: { href: string }) => {
    throw new Error(`NEXT_REDIRECT ${href}`);
  },
}));
vi.mock("@/shared/lib/auth", async () => {
  const { probe } = await import("../../__tests__/requests-module-fixture");
  return { auth: { api: { getSession: async () => probe.session } } };
});

import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { mailQueue } from "../../__tests__/digest-registry-fixture";
import { runDigest } from "../../__tests__/digest-world-fixture";
import { withExpiry } from "../../__tests__/expiring-workflow-fixture";
import {
  expiringInvoices,
  runExpiry,
  statusesIn,
} from "../../__tests__/expiry-world-fixture";
import {
  announced,
  approve,
  createInvoiceWorld,
  outcomeOf,
  rowsOf,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { takeMails } from "../../__tests__/queued-mails-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  inRequestOf,
  type RequestRow,
} from "../../__tests__/transition-world-fixture";
import { registerOnly } from "../../__tests__/waiting-registry-fixture";
import { seedRecord } from "../../__tests__/waiting-rows-fixture";
import { signInTo } from "../../__tests__/waiting-session-fixture";
import { getStatusHistoryQuery } from "../../server";
import { waitingRecords } from "../waiting-records";

const MARCH_1 = "2027-03-01T10:00:00.000Z";
const APRIL_1 = "2027-03-31T22:20:00.000Z";
const APRIL_1_MORNING = "2027-04-01T06:00:00.000Z";

const workflow = withExpiry();

let world: InvoiceWorld;
let big: RequestRow;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(MARCH_1) });
  probe.reset();
  mailQueue.reset();
  announced.length = 0;
  registerOnly({ invoices: [expiringInvoices(workflow)] });
  world = await createInvoiceWorld();
  big = await seedRecord(world.anna, { amount: "12000", since: MARCH_1 });
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function run() {
  return runExpiry({ organizationId: world.orgA, at: APRIL_1 });
}

async function labelsFor(person: OrgContext): Promise<string[]> {
  const { rows } = await inRequestOf(person, () =>
    waitingRecords(person, { limit: 50 }),
  );
  return rows.map(({ label }) => label);
}

describe("a record that has one of two approvals", () => {
  beforeEach(async () => {
    vi.setSystemTime(new Date("2027-03-10T10:00:00.000Z"));
    expect(await approve(world.head, big, workflow)).toBe(
      "submitted -> submitted",
    );
  });

  it("expires as usual, and the approval stays in the history", async () => {
    expect(await run()).toEqual({ expired: 1, refused: 0 });

    expect(await statusesIn(world.orgA)).toEqual({ "12000": "expired" });
    expect(await rowsOf(big)).toEqual([
      {
        transition: "approve",
        fromStatus: "submitted",
        toStatus: "submitted",
        actorUserId: world.head.userId,
        approvalFor: ["invoices.approve-department"],
      },
      {
        transition: "expire",
        fromStatus: "submitted",
        toStatus: "expired",
        actorUserId: null,
        approvalFor: [],
      },
    ]);
  });

  it("has a history that a person can read, newest first", async () => {
    await run();
    signInTo(world.anna);

    const { rows, limited } = await getStatusHistoryQuery(workflow, big.id);

    expect(limited).toBe(false);
    expect(rows).toHaveLength(2);
    expect(rows).toMatchObject([
      {
        transition: "expire",
        fromStatus: "submitted",
        toStatus: "expired",
        reason: null,
        actor: { kind: "system" },
        support: false,
      },
      {
        transition: "approve",
        fromStatus: "submitted",
        toStatus: "submitted",
        actor: { kind: "user", name: "head" },
        support: false,
      },
    ]);
  });
});

describe("an expired record", () => {
  it("is not in the list of anybody who could decide", async () => {
    expect(await labelsFor(world.head)).toEqual(["FV 12000"]);
    expect(await labelsFor(world.fin)).toEqual(["FV 12000"]);

    await run();

    expect(await labelsFor(world.head)).toEqual([]);
    expect(await labelsFor(world.fin)).toEqual([]);
    expect(await labelsFor(world.ola)).toEqual([]);
  });

  it("is not in the next mail, but another record is", async () => {
    await run();

    expect(
      await runDigest({ organizationId: world.orgA, at: APRIL_1_MORNING }),
    ).toEqual({ sent: 0 });
    expect(await takeMails()).toEqual([]);

    await seedRecord(world.anna, {
      amount: "500",
      since: "2027-03-31T10:00:00.000Z",
    });
    await runDigest({ organizationId: world.orgA, at: APRIL_1_MORNING });

    const mails = await takeMails();
    expect(mails.map(({ to }) => to)).toEqual([
      "head2@example.com",
      "head@example.com",
      "ola@example.com",
    ]);
    expect(mails.filter(({ html }) => html.includes("FV 12000"))).toEqual([]);
  });
});

describe("a person who asks for the automatic transition", () => {
  it("is refused, also as the owner and also when the record is overdue", async () => {
    vi.setSystemTime(new Date(APRIL_1));

    expect(
      await outcomeOf(
        world.ola,
        { recordId: big.id, transition: "expire", from: "submitted" },
        workflow,
      ),
    ).toBe("invoices.only-automatic");
    expect(await statusesIn(world.orgA)).toEqual({ "12000": "submitted" });
    expect(await rowsOf(big)).toEqual([]);
  });
});
