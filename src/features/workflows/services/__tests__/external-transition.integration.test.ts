import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const { requestsRegistry } =
    await import("../../__tests__/requests-module-fixture");
  return requestsRegistry();
});

import { z } from "zod";
import { prisma } from "@/shared/lib/prisma";
import { outcomeOf } from "../../__tests__/invoice-world-fixture";
import { codeOf } from "../../__tests__/paid-invoice-world-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  contextOf,
  createRequest,
  createWorld,
  historyOf,
  inJobOf,
  inRequestOf,
  jobContextOf,
  statusOf,
  withApprove,
  type RequestRow,
  type World,
} from "../../__tests__/transition-world-fixture";
import { applyTransition, externalActor, runSystemTransition } from "../../api";
import type { TransitionInput } from "../../contracts/transition.schemas";

type Overrides = Parameters<typeof withApprove>[0];

const acceptance = {
  input: {
    schema: z.object({
      signedBy: z.string().trim().min(1),
      note: z.string().optional(),
    }),
    form: "custom",
    keep: ["signedBy"],
  },
} satisfies Overrides;

let world: World;
let request: RequestRow;
let neighbour: RequestRow;
let foreign: RequestRow;

beforeEach(async () => {
  probe.reset();
  world = await createWorld();
  request = await createRequest(world.orgA, world.anna, "submitted");
  neighbour = await createRequest(world.orgA, world.anna, "submitted");
  foreign = await createRequest(world.orgB, world.celina, "submitted");
});

afterAll(async () => {
  await prisma.$disconnect();
});

function withExternalApprove(overrides: Overrides = {}) {
  return withApprove({
    permission: null,
    external: true,
    refuse: undefined,
    ...overrides,
  });
}

function approval(
  { id }: RequestRow,
  changes: Partial<TransitionInput> = {},
): TransitionInput {
  return {
    recordId: id,
    transition: "approve",
    from: "submitted",
    ...changes,
  };
}

function applyHere(
  input: TransitionInput,
  overrides: Overrides = {},
  actorOf = () => externalActor({ organizationId: world.orgA }),
) {
  return prisma.$transaction(async (tx) =>
    applyTransition(tx, withExternalApprove(overrides), actorOf(), input),
  );
}

function apply(...given: Parameters<typeof applyHere>) {
  return inRequestOf({ organizationId: world.orgA }, () => applyHere(...given));
}

async function expectNothingChanged(): Promise<void> {
  expect(await statusOf(request)).toBe("submitted");
  expect(await statusOf(neighbour)).toBe("submitted");
  expect(await statusOf(foreign)).toBe("submitted");
  expect(await historyOf(world.orgA)).toEqual([]);
  expect(await historyOf(world.orgB)).toEqual([]);
}

describe("a person from outside inside the scope of the organization", () => {
  it("changes only this record and leaves one row without a person", async () => {
    const change = await apply(approval(request));

    const history = await historyOf(world.orgA);
    expect(history).toStrictEqual([
      {
        id: expect.any(String),
        workflow: "requests.sample",
        recordId: request.id,
        transition: "approve",
        fromStatus: "submitted",
        toStatus: "approved",
        reason: null,
        source: "external",
        actorUserId: null,
        serviceMode: false,
        impersonatedBy: null,
      },
    ]);
    expect(change).toStrictEqual({
      workflow: "requests.sample",
      recordId: request.id,
      statusChangeId: history[0]?.id,
      transition: "approve",
      from: "submitted",
      to: "approved",
    });
    expect(await statusOf(request)).toBe("approved");
    expect(await statusOf(neighbour)).toBe("submitted");
    expect(await statusOf(foreign)).toBe("submitted");
    expect(await historyOf(world.orgB)).toEqual([]);
  });

  it.each([
    ["a signed-in person", false],
    ["a job", true],
  ])("stays nameless when the actor is made from %s", async (_who, isJob) => {
    const source = isJob
      ? jobContextOf(world.orgA, {
          actorUserId: world.anna,
          serviceMode: true,
        })
      : contextOf(world.anna, world.orgA, {
          serviceMode: true,
          impersonatedBy: world.support,
        });

    await apply(approval(request), {}, () => externalActor(source));

    expect(await historyOf(world.orgA)).toMatchObject([
      {
        source: "external",
        actorUserId: null,
        serviceMode: false,
        impersonatedBy: null,
      },
    ]);
  });

  it("leaves the reason in the history", async () => {
    await apply(approval(request, { reason: "Good price" }), {
      reason: "required",
    });

    expect(await historyOf(world.orgA)).toMatchObject([
      { toStatus: "approved", reason: "Good price" },
    ]);
  });

  it("is given to the hooks as nobody, with the record and the cleaned values", async () => {
    const before = await prisma.invitation.findUniqueOrThrow({
      where: { id: request.id },
    });
    const refuse = vi.fn(() => null);
    const check = vi.fn(async (..._given: unknown[]) => null);
    const onTransition = vi.fn(async (..._given: unknown[]) => undefined);

    const change = await apply(
      approval(request, {
        values: { signedBy: " Jan ", note: "Thanks", extra: 1 },
      }),
      { ...acceptance, refuse, check, onTransition },
    );

    expect(refuse.mock.calls).toStrictEqual([[before, { userId: null }]]);
    expect(check.mock.calls).toStrictEqual([
      [
        expect.anything(),
        {
          record: before,
          input: { signedBy: "Jan", note: "Thanks" },
          organizationId: world.orgA,
          userId: null,
        },
      ],
    ]);
    expect(onTransition.mock.calls).toStrictEqual([
      [
        expect.anything(),
        change,
        { organizationId: world.orgA, actorUserId: null },
        { signedBy: "Jan", note: "Thanks" },
      ],
    ]);
    expect(
      await prisma.statusChange.findMany({
        where: { organizationId: world.orgA },
        select: { keptValues: true },
      }),
    ).toStrictEqual([{ keptValues: { signedBy: "Jan" } }]);
  });

  it("changes the status once for a double call", async () => {
    const outcomes = await Promise.all([
      codeOf(apply(approval(request))),
      codeOf(apply(approval(request))),
    ]);

    expect(outcomes.toSorted()).toEqual(["done", "workflows.status-changed"]);
    expect(await historyOf(world.orgA)).toHaveLength(1);
  });
});

describe("a change of a person from outside that is refused", () => {
  it.each<[string, Overrides, string]>([
    ["refuse", { refuse: () => "requests.expired" }, "requests.expired"],
    ["check", { check: async () => "requests.outdated" }, "requests.outdated"],
    ["a missing reason", { reason: "required" }, "workflows.reason-required"],
    ["missing values", acceptance, "workflows.input-invalid"],
  ])("by %s changes nothing", async (_what, rule, code) => {
    const onTransition = vi.fn(async () => undefined);

    await expect(
      apply(approval(request), { ...rule, onTransition }),
    ).rejects.toMatchObject({ name: "DomainError", code });

    expect(onTransition).not.toHaveBeenCalled();
    await expectNothingChanged();
  });

  it("is undone when the hook throws", async () => {
    const onTransition = async () => {
      throw new Error("the order was not created");
    };

    await expect(apply(approval(request), { onTransition })).rejects.toThrow(
      "the order was not created",
    );
    await expectNothingChanged();
  });

  it.each(["submit", "cancel"])(
    "because %s is not external changes nothing",
    async (transition) => {
      const draft = await createRequest(world.orgA, world.anna, "draft");

      await expect(
        apply(
          approval(draft, { transition, from: "draft", reason: "Duplicate" }),
        ),
      ).rejects.toMatchObject({ code: "workflows.transition-not-allowed" });

      expect(await statusOf(draft)).toBe("draft");
      await expectNothingChanged();
    },
  );
});

describe("two organizations", () => {
  it("do not find each other's records", async () => {
    await expect(apply(approval(foreign))).rejects.toMatchObject({
      name: "DomainError",
      code: "workflows.record-not-found",
    });
    await expectNothingChanged();
  });

  it.each<[string, () => string, () => RequestRow]>([
    ["its own record", () => world.orgA, () => request],
    ["a record of the scope", () => world.orgA, () => foreign],
  ])(
    "do not lend their scope to the actor of the other one for %s",
    async (_what, organizationOf, recordOf) => {
      await expect(
        inRequestOf({ organizationId: world.orgB }, () =>
          applyHere(approval(recordOf()), {}, () =>
            externalActor({ organizationId: organizationOf() }),
          ),
        ),
      ).rejects.toThrow("inside the scope of its organization");
      await expectNothingChanged();
    },
  );
});

describe("a caller that is no person from outside", () => {
  it("changes nothing outside of a request", async () => {
    await expect(applyHere(approval(request))).rejects.toThrow(
      "inside the scope of its organization",
    );
    await expectNothingChanged();
  });

  it("changes nothing with an actor that a request sent", async () => {
    const forged = { organizationId: world.orgA, external: true };

    await expect(
      apply(approval(request), {}, () => forged as never),
    ).rejects.toThrow("needs the context of a person");
    await expectNothingChanged();
  });

  it.each([false, true])(
    "changes nothing as an owner with service mode %s",
    async (serviceMode) => {
      const owner = contextOf(world.basia, world.orgA, { serviceMode });

      expect(
        await outcomeOf(owner, approval(request), withExternalApprove()),
      ).toBe("workflows.transition-not-allowed");

      await expectNothingChanged();
      expect(probe.audits).toEqual([]);
    },
  );

  it("changes nothing as a job", async () => {
    const ctx = jobContextOf(world.orgA, { actorUserId: world.basia });
    const announce = vi.fn();

    await expect(
      inJobOf(ctx, () =>
        runSystemTransition(
          withExternalApprove(),
          ctx,
          approval(request),
          announce,
        ),
      ),
    ).rejects.toMatchObject({ code: "workflows.transition-not-allowed" });

    expect(announce).not.toHaveBeenCalled();
    await expectNothingChanged();
    expect(probe.audits).toEqual([]);
  });
});
