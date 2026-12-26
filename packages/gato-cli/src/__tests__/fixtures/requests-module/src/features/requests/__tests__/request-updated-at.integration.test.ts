import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { applyTransition, runTransition } from "@/features/workflows/api";
import type { StatusTransition } from "@/features/workflows/contracts/transition.schemas";
import { defineWorkflow } from "@/features/workflows/define-workflow";
import { availableTransitions } from "@/features/workflows/server";
import { getOrgContext, type OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import {
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import {
  createWorld,
  historyOf,
  seedRequest,
  signInAs,
  statusOf,
  type World,
} from "./requests-fixture";

const CREATED_AT = new Date("2026-01-10T10:00:00.000Z");
const OLDEST_ACCEPTED_EDIT = new Date("2026-06-01T00:00:00.000Z");
const OLD_EDIT = "2026-05-31T23:59:59.000Z";
const FRESH_EDIT = "2026-06-01T00:00:01.000Z";

const seenByRefuse: string[] = [];

const editedLatelyWorkflow = defineWorkflow({
  key: "requests.edited-lately",
  model: "Request",
  field: "status",
  initial: "draft",
  statuses: {
    draft: { labelKey: "status-draft", badge: "secondary" },
    submitted: { labelKey: "status-submitted", badge: "info" },
    cancelled: { labelKey: "status-cancelled", badge: "destructive" },
  },
  transitions: {
    submit: {
      from: ["draft"],
      to: "submitted",
      permission: "requests.submit",
      labelKey: "transition-submit",
      refuse: ({ updatedAt }) => {
        seenByRefuse.push(updatedAt.toISOString());
        return updatedAt < OLDEST_ACCEPTED_EDIT
          ? "requests.not-edited-lately"
          : null;
      },
    },
    cancel: {
      from: ["draft"],
      to: "cancelled",
      permission: "requests.cancel",
      labelKey: "transition-cancel",
    },
  },
});

let world: World;
let context: OrgContext;
const announced: StatusTransition[] = [];

async function draftEditedAt(updatedAt: string): Promise<string> {
  const id = await seedRequest({
    organizationId: world.orgA,
    number: "REQ/1/01/2026",
    createdById: world.basia.id,
    createdAt: CREATED_AT,
  });
  await withoutTenantScope(
    "test seed",
    () =>
      prisma.$executeRaw`UPDATE requests SET updated_at = ${updatedAt}::timestamptz WHERE id = ${id}::uuid`,
  );
  return id;
}

async function updatedAtOf(id: string): Promise<Date> {
  const { updatedAt } = await withoutTenantScope("test assertion", () =>
    prisma.request.findUniqueOrThrow({
      where: { id },
      select: { updatedAt: true },
    }),
  );
  return updatedAt;
}

function submission(recordId: string) {
  return { recordId, transition: "submit", from: "draft" };
}

function applySubmit(recordId: string) {
  return runInRequestOrganization(context, () =>
    prisma.$transaction((tx) =>
      applyTransition(tx, editedLatelyWorkflow, context, submission(recordId)),
    ),
  );
}

function runSubmit(recordId: string) {
  return runInRequestOrganization(context, () =>
    runTransition(
      editedLatelyWorkflow,
      context,
      submission(recordId),
      async (_tx, change) => {
        announced.push(change);
      },
    ),
  );
}

async function listedTransitions(id: string): Promise<string[]> {
  const listed = await runInRequestOrganization(context, async () =>
    availableTransitions(
      editedLatelyWorkflow,
      context,
      await prisma.request.findFirstOrThrow({
        where: { id, organizationId: context.organizationId },
      }),
    ),
  );
  return listed.map(({ name }) => name);
}

beforeEach(async () => {
  world = await createWorld();
  await signInAs(world.anna, world.orgA);
  context = await getOrgContext();
  seenByRefuse.length = 0;
  announced.length = 0;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe.each([
  ["applyTransition", applySubmit],
  ["runTransition", runSubmit],
])("a rule on the last edit of a request in %s", (_engine, submit) => {
  it("refuses an old request, which keeps its status and its date", async () => {
    const request = await draftEditedAt(OLD_EDIT);

    await expect(submit(request)).rejects.toMatchObject({
      code: "requests.not-edited-lately",
    });

    expect(seenByRefuse).toEqual(["2026-05-31T23:59:59.000Z"]);
    expect(await statusOf(request)).toBe("draft");
    expect(await historyOf(request)).toEqual([]);
    expect(await updatedAtOf(request)).toEqual(
      new Date("2026-05-31T23:59:59.000Z"),
    );
    expect(announced).toEqual([]);
  });

  it("accepts a fresh request, shows the rule the date before the change and saves a newer one", async () => {
    const request = await draftEditedAt(FRESH_EDIT);
    const start = Date.now();

    await submit(request);

    expect(seenByRefuse).toEqual(["2026-06-01T00:00:01.000Z"]);
    expect(await statusOf(request)).toBe("submitted");
    expect(await historyOf(request)).toMatchObject([
      { workflow: "requests.edited-lately", toStatus: "submitted" },
    ]);
    expect((await updatedAtOf(request)).getTime()).toBeGreaterThanOrEqual(
      start,
    );
  });
});

describe("the listed transitions and the engine", () => {
  it("both refuse to submit an old request", async () => {
    const request = await draftEditedAt(OLD_EDIT);

    expect(await listedTransitions(request)).toEqual(["cancel"]);
    await expect(runSubmit(request)).rejects.toMatchObject({
      code: "requests.not-edited-lately",
    });
  });

  it("both let a fresh request be submitted", async () => {
    const request = await draftEditedAt(FRESH_EDIT);

    expect(await listedTransitions(request)).toEqual(["submit", "cancel"]);
    expect(await runSubmit(request)).toMatchObject({ success: true });
  });
});
