import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import type { OrgContext } from "@/shared/lib/auth/org-context";
import { runInJobScope } from "@/shared/lib/jobs/job-scope";
import { createTestJobContext } from "@/shared/lib/jobs/testing";
import {
  runInOrganizationScope,
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import { applyTransition, externalActor } from "../../api";
import type { TransitionInput } from "../../contracts/transition.schemas";
import {
  defineWorkflow,
  type WorkflowTransaction,
} from "../../define-workflow";

const ORGANIZATION_ID = "01a27925-0900-7000-8000-00000000000a";
const OTHER_ORGANIZATION_ID = "01a27925-0900-7000-8000-00000000000b";
const RECORD_ID = "01a27925-0900-7000-8000-000000000001";

const NEEDS_A_PERSON = "needs the context of a person";
const NEEDS_THE_SCOPE = "inside the scope of its organization";
const NOT_ALLOWED = "workflows.transition-not-allowed";

const offerWorkflow = defineWorkflow({
  key: "requests.offer",
  model: "Invitation",
  field: "status",
  initial: "sent",
  statuses: {
    sent: { labelKey: "status-sent", badge: "info" },
    accepted: { labelKey: "status-accepted", badge: "success" },
    cancelled: { labelKey: "status-cancelled", badge: "destructive" },
  },
  transitions: {
    accept: {
      from: ["sent"],
      to: "accepted",
      permission: null,
      external: true,
      labelKey: "transition-accept",
    },
    "record-acceptance": {
      from: ["sent"],
      to: "accepted",
      permission: null,
      labelKey: "transition-record-acceptance",
    },
    cancel: {
      from: ["sent"],
      to: "cancelled",
      permission: "organizations.manage-settings",
      labelKey: "transition-cancel",
    },
  },
});

const owner: OrgContext = {
  userId: "01a27925-0900-7000-8000-0000000000a1",
  organizationId: ORGANIZATION_ID,
  orgRole: "owner",
  memberRole: "owner",
  userRole: "user",
  serviceMode: false,
  impersonatedBy: null,
  timezone: "Europe/Warsaw",
};

const job = {
  ...createTestJobContext({
    organizationId: ORGANIZATION_ID,
    actorUserId: owner.userId,
  }),
  organizationId: ORGANIZATION_ID,
};

type Actor = Parameters<typeof applyTransition>[2];
type Work = () => Promise<unknown>;

const inRequest = (work: Work) =>
  runInRequestOrganization({ organizationId: ORGANIZATION_ID }, work);

const inJob = (work: Work) =>
  runInOrganizationScope(ORGANIZATION_ID, () => runInJobScope(work));

async function attempt(
  actorOf: () => unknown,
  transition: string,
  runIn: (work: Work) => Promise<unknown> = inRequest,
) {
  const touched: string[] = [];
  const database = new Proxy(
    {},
    {
      get(_target, name) {
        touched.push(String(name));
        throw new Error("the database was reached");
      },
    },
  ) as WorkflowTransaction;
  const input: TransitionInput = {
    recordId: RECORD_ID,
    transition,
    from: "sent",
  };
  const refused: unknown = await runIn(async () =>
    applyTransition(database, offerWorkflow, actorOf() as Actor, input),
  ).catch((error: unknown) => error);
  return { refused, touched };
}

const customer = () => externalActor({ organizationId: ORGANIZATION_ID });

function expectRefusal(
  { refused, touched }: Awaited<ReturnType<typeof attempt>>,
  code: string,
): void {
  expect(refused).toMatchObject({ name: "DomainError", code });
  expect(touched).toEqual([]);
}

function expectMistake(
  { refused, touched }: Awaited<ReturnType<typeof attempt>>,
  message: string,
): void {
  expect(refused).toBeInstanceOf(Error);
  expect((refused as Error).message).toContain(message);
  expect(refused).not.toHaveProperty("code");
  expect(touched).toEqual([]);
}

describe("the actor of a person from outside", () => {
  it("cannot be moved to another organization", () => {
    const actor = customer();

    expect(Object.isFrozen(actor)).toBe(true);
    expect(() =>
      Object.assign(actor, { organizationId: OTHER_ORGANIZATION_ID }),
    ).toThrow(TypeError);
    expect(actor.organizationId).toBe("01a27925-0900-7000-8000-00000000000a");
  });

  it("is recognised by another copy of the module", async () => {
    vi.resetModules();
    const copy = await import("../../api");
    expect(copy.externalActor).not.toBe(externalActor);
    const actorOfTheCopy = () =>
      copy.externalActor({ organizationId: ORGANIZATION_ID });

    expectRefusal(await attempt(actorOfTheCopy, "cancel"), NOT_ALLOWED);
  });

  it("has a mark with a name of its own, which other code cannot share by chance", () => {
    expect(Object.getOwnPropertySymbols(customer())).toEqual([
      Symbol.for("gatojs.workflows.external-actor"),
    ]);
  });

  it.each(["record-acceptance", "cancel", "missing"])(
    "cannot use the transition %s, which is not external",
    async (transition) => {
      expectRefusal(await attempt(customer, transition), NOT_ALLOWED);
    },
  );

  it.each<[string, (work: Work) => Promise<unknown>]>([
    ["in no scope", (work) => work()],
    [
      "in the scope of another organization",
      (work) =>
        runInRequestOrganization(
          { organizationId: OTHER_ORGANIZATION_ID },
          work,
        ),
    ],
    ["in a job of its organization", inJob],
    [
      "where a request left the scope on purpose",
      (work) =>
        inRequest(() => withoutTenantScope("a test of the scope", work)),
    ],
  ])("does not work %s", async (_where, runIn) => {
    expectMistake(await attempt(customer, "accept", runIn), NEEDS_THE_SCOPE);
  });

  it("does not take a missing organization for a missing scope", async () => {
    const nowhere = () => externalActor({ organizationId: undefined as never });

    expectMistake(
      await attempt(nowhere, "accept", (work) => work()),
      NEEDS_THE_SCOPE,
    );
  });
});

describe("an external transition", () => {
  it.each<[string, Partial<OrgContext>]>([
    ["an owner", {}],
    ["a member", { orgRole: "member", memberRole: "member" }],
    [
      "a superadmin in service mode",
      { userRole: "superadmin", serviceMode: true },
    ],
  ])("is refused to %s", async (_who, overrides) => {
    expectRefusal(
      await attempt(() => ({ ...owner, ...overrides }), "accept"),
      NOT_ALLOWED,
    );
  });

  it("is refused to a person who says to be from outside", async () => {
    expectRefusal(
      await attempt(() => ({ ...owner, external: true }), "accept"),
      NOT_ALLOWED,
    );
  });

  it("is refused to a job", async () => {
    expectRefusal(await attempt(() => job, "accept", inJob), NOT_ALLOWED);
  });
});

describe("an object that is no actor", () => {
  const organizationId = ORGANIZATION_ID;

  describe.each(["accept", "record-acceptance"])("for %s", (transition) => {
    it.each<[string, () => unknown]>([
      ["made by hand", () => ({ organizationId, external: true })],
      ["with a service mode", () => ({ organizationId, serviceMode: false })],
      ["with a null user", () => ({ ...owner, userId: null })],
      ["with a number as the user", () => ({ ...owner, userId: 7 })],
      ["read from JSON", () => JSON.parse(JSON.stringify(customer()))],
    ])("is a mistake when it is %s", async (_what, forged) => {
      expectMistake(await attempt(forged, transition), NEEDS_A_PERSON);
    });
  });

  test.prop([
    fc
      .dictionary(
        fc.oneof(
          fc.string(),
          fc.constantFrom("external", "userId", "source", "kind"),
        ),
        fc.jsonValue(),
      )
      .filter(
        (fields) =>
          typeof fields.userId !== "string" && !Object.hasOwn(fields, "jobId"),
      ),
  ])("is a mistake whatever JSON a request sends", async (fields) => {
    expectMistake(
      await attempt(() => ({ ...fields, organizationId }), "accept"),
      NEEDS_A_PERSON,
    );
  });
});
