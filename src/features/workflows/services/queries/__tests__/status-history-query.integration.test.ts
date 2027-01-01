import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/modules.data.generated", async (importOriginal) => {
  const { modules } =
    await importOriginal<typeof import("@/modules.data.generated")>();
  const { requestsModule } =
    await import("../../../__tests__/requests-module-fixture");
  const others = modules.filter(({ key }) => key !== "requests");
  return {
    modules: [...others, { ...requestsModule, roles: ["owner", "admin"] }],
  };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next-intl/server", async () => {
  const { serverIntl } =
    await import("../../../__tests__/request-intl-fixture");
  return serverIntl;
});
vi.mock("@/i18n/routing", () => ({
  redirect: ({ href }: { href: string }) => {
    throw new Error(`NEXT_REDIRECT ${href}`);
  },
}));
vi.mock("@/shared/lib/auth", async () => {
  const { probe } = await import("../../../__tests__/requests-module-fixture");
  return { auth: { api: { getSession: async () => probe.session } } };
});

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { paymentWorkflow } from "../../../__tests__/payment-workflow-fixture";
import { requestWorkflow } from "../../../__tests__/request-workflow-fixture";
import { signIn } from "../../../__tests__/requests-command-fixture";
import { probe } from "../../../__tests__/requests-module-fixture";
import {
  contextOf,
  createRequest,
  createWorld,
  inJobOf,
  inRequestOf,
  jobContextOf,
  type World,
} from "../../../__tests__/transition-world-fixture";
import { applyTransition, startWorkflow } from "../../../api";
import { getStatusHistoryQuery } from "../../../server";

const RECORD_ID = "01a27925-0900-7000-8000-000000000001";
const OTHER_RECORD_ID = "01a27925-0900-7000-8000-000000000002";

let world: World;

beforeEach(async () => {
  probe.reset();
  world = await createWorld();
  await prisma.user.update({
    where: { id: world.anna },
    data: { name: "Anna" },
  });
  await prisma.user.update({
    where: { id: world.support },
    data: { name: "Hidden Helper" },
  });
  signIn(world.anna, world);
});

afterAll(async () => {
  await prisma.$disconnect();
});

function add(
  change: Partial<Prisma.StatusChangeUncheckedCreateInput> = {},
): Promise<{ id: string }> {
  return prisma.statusChange.create({
    data: {
      organizationId: world.orgA,
      workflow: "requests.sample",
      recordId: RECORD_ID,
      toStatus: "submitted",
      actorUserId: world.anna,
      ...change,
    },
    select: { id: true },
  });
}

async function addMany(count: number): Promise<void> {
  await prisma.statusChange.createMany({
    data: Array.from({ length: count }, (_, index) => ({
      organizationId: world.orgA,
      workflow: "requests.sample",
      recordId: RECORD_ID,
      toStatus: "submitted",
      reason: `change ${index + 1}`,
      createdAt: new Date(Date.UTC(2027, 0, 5, 15, 0, index)),
    })),
  });
}

function history(recordId = RECORD_ID) {
  return getStatusHistoryQuery(requestWorkflow, recordId);
}

async function onlyRow() {
  const { rows } = await history();
  expect(rows).toHaveLength(1);
  return rows[0];
}

describe("the rows of a history", () => {
  it("show who changed what, when and why, and nothing more", async () => {
    const createdAt = new Date("2027-01-05T15:00:00.000Z");
    const { id } = await add({
      transition: "cancel",
      fromStatus: "submitted",
      toStatus: "cancelled",
      reason: "Duplicate",
      createdAt,
    });

    expect(await history()).toStrictEqual({
      rows: [
        {
          id,
          transition: "cancel",
          fromStatus: "submitted",
          toStatus: "cancelled",
          reason: "Duplicate",
          createdAt: new Date("2027-01-05T15:00:00.000Z"),
          actor: { kind: "user", name: "Anna" },
          support: false,
        },
      ],
      limited: false,
    });
  });

  it("start with the row of a new record", async () => {
    const context = contextOf(world.anna, world.orgA);
    const { id } = await createRequest(world.orgA, world.anna, "draft");
    await inRequestOf(context, () =>
      prisma.$transaction((tx) =>
        startWorkflow(tx, requestWorkflow, context, id),
      ),
    );

    expect(await history(id)).toMatchObject({
      rows: [
        {
          transition: null,
          fromStatus: null,
          toStatus: "draft",
          reason: null,
          actor: { kind: "user", name: "Anna" },
          support: false,
        },
      ],
      limited: false,
    });
  });

  it("keep the raw name of a status and a transition that are no longer declared", async () => {
    await add({
      transition: "reopen",
      fromStatus: "constructor",
      toStatus: "old",
    });

    expect(await onlyRow()).toMatchObject({
      transition: "reopen",
      fromStatus: "constructor",
      toStatus: "old",
    });
  });
});

describe("the actor of a history row", () => {
  it("never carries the email or the id of a person", async () => {
    await add();

    const text = JSON.stringify(await history());

    expect(text).toContain("Anna");
    expect(text).not.toContain("@example.com");
    expect(text).not.toContain(world.anna);
  });

  it("is a deleted account after the user is deleted, and not the system", async () => {
    const context = contextOf(world.basia, world.orgA);
    const { id } = await createRequest(world.orgA, world.anna, "draft");
    await inRequestOf(context, () =>
      prisma.$transaction((tx) =>
        applyTransition(tx, requestWorkflow, context, {
          recordId: id,
          transition: "submit",
          from: "draft",
        }),
      ),
    );
    await prisma.user.delete({ where: { id: world.basia } });

    const { rows } = await history(id);

    expect(rows.map(({ actor }) => actor)).toStrictEqual([{ kind: "deleted" }]);
  });

  it.each(["with a user", "without a user"])(
    "is the system for a job %s",
    async (origin) => {
      const { id, organizationId } = await createRequest(
        world.orgA,
        world.basia,
        "draft",
      );
      const job = jobContextOf(organizationId, {
        actorUserId: origin === "with a user" ? world.anna : null,
      });
      await inJobOf(job, () =>
        prisma.$transaction((tx) =>
          applyTransition(tx, requestWorkflow, job, {
            recordId: id,
            transition: "submit",
            from: "draft",
          }),
        ),
      );

      const { rows } = await history(id);

      expect(
        rows.map(({ actor, support }) => ({ actor, support })),
      ).toStrictEqual([{ actor: { kind: "system" }, support: false }]);
    },
  );
});

describe("a change made by a person from outside", () => {
  it("names nobody and is neither a deleted account nor support", async () => {
    await add({ source: "external", actorUserId: null });

    expect(await onlyRow()).toStrictEqual({
      id: expect.any(String),
      transition: null,
      fromStatus: null,
      toStatus: "submitted",
      reason: null,
      createdAt: expect.any(Date),
      actor: { kind: "external" },
      support: false,
    });
  });
});

describe("a change made by support", () => {
  it("in an impersonated session shows the user and hides who impersonated", async () => {
    await add({ impersonatedBy: world.support });

    const row = await onlyRow();

    expect(row).toStrictEqual({
      id: expect.any(String),
      transition: null,
      fromStatus: null,
      toStatus: "submitted",
      reason: null,
      createdAt: expect.any(Date),
      actor: { kind: "user", name: "Anna" },
      support: true,
    });
    const text = JSON.stringify(row);
    expect(text).not.toContain(world.support);
    expect(text).not.toContain("Hidden Helper");
  });

  it("in service mode is marked and does not say who it was", async () => {
    await add({ serviceMode: true, actorUserId: world.support });

    const row = await onlyRow();

    expect(row).toStrictEqual({
      id: expect.any(String),
      transition: null,
      fromStatus: null,
      toStatus: "submitted",
      reason: null,
      createdAt: expect.any(Date),
      actor: { kind: "support" },
      support: true,
    });
    const text = JSON.stringify(row);
    expect(text).not.toContain(world.support);
    expect(text).not.toContain("Hidden Helper");
    expect(text).not.toContain("support@example.com");
  });

  it("through a job started in service mode is the system, marked as support", async () => {
    await add({
      source: "system",
      serviceMode: true,
      actorUserId: world.support,
    });

    const { actor, support } = (await onlyRow()) ?? {};

    expect({ actor, support }).toStrictEqual({
      actor: { kind: "system" },
      support: true,
    });
  });
});

describe("an imported row", () => {
  it.each(["J. Smith", null])(
    "has the author %j as text and does not say who ran the import",
    async (author) => {
      await add({
        source: "import",
        importedAuthor: author,
        createdAt: new Date("2020-01-05T00:00:00.000Z"),
      });

      const row = await onlyRow();

      expect(row).toStrictEqual({
        id: expect.any(String),
        transition: null,
        fromStatus: null,
        toStatus: "submitted",
        reason: null,
        createdAt: new Date("2020-01-05T00:00:00.000Z"),
        actor: { kind: "system" },
        support: false,
        imported: { author },
      });
      const text = JSON.stringify(row);
      expect(text).not.toContain("Anna");
      expect(text).not.toContain(world.anna);
    },
  );
});

describe("the length and the order of a history", () => {
  it("is newest first, also when the rows were written in another order", async () => {
    await add({
      reason: "second",
      createdAt: new Date("2027-01-05T15:00:01.000Z"),
    });
    await add({
      reason: "third",
      createdAt: new Date("2027-01-05T15:00:02.000Z"),
    });
    await add({
      reason: "first",
      createdAt: new Date("2027-01-05T15:00:00.000Z"),
    });

    const { rows } = await history();

    expect(rows.map(({ reason }) => reason)).toEqual([
      "third",
      "second",
      "first",
    ]);
  });

  it("puts the higher id first when two changes have the same time", async () => {
    const createdAt = new Date("2027-01-05T15:00:00.000Z");
    await add({
      id: "01a27925-0900-7000-8000-0000000000e2",
      reason: "middle",
      createdAt,
    });
    await add({
      id: "01a27925-0900-7000-8000-0000000000e3",
      reason: "last",
      createdAt,
    });
    await add({
      id: "01a27925-0900-7000-8000-0000000000e1",
      reason: "first",
      createdAt,
    });

    const { rows } = await history();

    expect(rows.map(({ reason }) => reason)).toEqual([
      "last",
      "middle",
      "first",
    ]);
  });

  it("is limited to the newest 100 of 101 changes", async () => {
    await addMany(101);

    const { rows, limited } = await history();

    expect(limited).toBe(true);
    expect(rows).toHaveLength(100);
    expect(rows[0]?.reason).toBe("change 101");
    expect(rows[99]?.reason).toBe("change 2");
  });

  it("is not limited with exactly 100 changes, whatever its neighbours have", async () => {
    await addMany(100);
    await add({ recordId: OTHER_RECORD_ID });
    await add({ workflow: "requests.payment" });
    await add({ organizationId: world.orgB });

    const { rows, limited } = await history();

    expect(limited).toBe(false);
    expect(rows).toHaveLength(100);
    expect(rows[0]?.reason).toBe("change 100");
    expect(rows[99]?.reason).toBe("change 1");
  });

  it("is empty for a record without changes", async () => {
    expect(await history()).toStrictEqual({ rows: [], limited: false });
  });
});

describe("the isolation of a history", () => {
  beforeEach(async () => {
    await add({ reason: "own" });
    await add({ reason: "other record", recordId: OTHER_RECORD_ID });
    await add({ reason: "other workflow", workflow: "requests.payment" });
    await add({
      reason: "other organization",
      organizationId: world.orgB,
      actorUserId: world.celina,
    });
  });

  it("keeps records, workflows and organizations with one record id apart", async () => {
    const requests = await history();
    const payments = await getStatusHistoryQuery(paymentWorkflow, RECORD_ID);

    expect(requests.rows.map(({ reason }) => reason)).toEqual(["own"]);
    expect(payments.rows.map(({ reason }) => reason)).toEqual([
      "other workflow",
    ]);
  });

  it("has no rows for a record of another organization", async () => {
    const { id } = await createRequest(world.orgB, world.celina, "draft");
    await add({
      recordId: id,
      organizationId: world.orgB,
      actorUserId: world.celina,
    });

    expect(await history(id)).toStrictEqual({ rows: [], limited: false });
  });

  it("holds for a superadmin in service mode", async () => {
    signIn(world.support, world, { role: "superadmin" });

    const { rows } = await history();

    expect(rows.map(({ reason }) => reason)).toEqual(["own"]);
  });

  it.each([undefined, null, "", "nope", `${RECORD_ID}0`])(
    "is empty for the record id %j",
    async (recordId) => {
      expect(
        await getStatusHistoryQuery(
          requestWorkflow,
          recordId as unknown as string,
        ),
      ).toStrictEqual({ rows: [], limited: false });
    },
  );
});

describe("the access to a history", () => {
  beforeEach(async () => {
    await add();
  });

  it("is a page that does not exist for a member without the module", async () => {
    signIn(world.basia, world);

    await expect(history()).rejects.toMatchObject({
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });
  });

  it.each([undefined, "", "nope"])(
    "is checked before the record id %j",
    async (recordId) => {
      const read = () =>
        getStatusHistoryQuery(requestWorkflow, recordId as unknown as string);
      signIn(world.basia, world);
      await expect(read()).rejects.toMatchObject({
        digest: "NEXT_HTTP_ERROR_FALLBACK;404",
      });

      probe.session = null;
      await expect(read()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    },
  );

  it("sends a visitor without a session to the sign-in page", async () => {
    probe.session = null;

    await expect(history()).rejects.toThrow("NEXT_REDIRECT /sign-in");
  });

  it("is refused to a person who is not a member of the active organization", async () => {
    signIn(world.celina, world);

    await expect(history()).rejects.toThrow("NEXT_REDIRECT /no-organization");
  });
});
