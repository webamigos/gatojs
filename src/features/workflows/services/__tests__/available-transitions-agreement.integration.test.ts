import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: {
      approver: {
        base: "member",
        label: { en: "Approver", pl: "Akceptujący" },
        permissions: ["organizations.manage-settings"],
      },
    },
  },
}));
vi.mock("next-intl/server", async () => {
  const { serverIntl } = await import("../../__tests__/request-intl-fixture");
  return serverIntl;
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));

import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { runInOrganizationScope } from "@/shared/lib/tenant-scope";
import { DomainError } from "@/shared/utils/error-handling";
import { requestWorkflow } from "../../__tests__/request-workflow-fixture";
import {
  contextOf,
  createRequest,
  createWorld,
  inRequestOf,
  withApprove,
  type RequestRow,
  type World,
} from "../../__tests__/transition-world-fixture";
import { applyTransition } from "../../api";
import { availableTransitions } from "../../server";

type RequestWorkflow = typeof requestWorkflow;

interface Case {
  organization?: "orgA" | "orgB";
  creator?: "anna" | "basia" | "celina";
  status?: string;
  actor?: "anna" | "basia";
  context?: Partial<OrgContext>;
  workflow?: RequestWorkflow;
  expected: string[];
}

const MEMBER = { orgRole: "member", memberRole: "member" } as const;
const SUPPORT_ID = "01a27925-0900-7000-8000-0000000000ff";

let world: World;

beforeEach(async () => {
  world = await createWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

class Accepted extends Error {
  name = "Accepted";
}

async function engineAccepts(
  workflow: RequestWorkflow,
  context: OrgContext,
  recordId: string,
  from: string,
  transition: string,
): Promise<boolean> {
  try {
    return await prisma.$transaction(async (tx) => {
      await applyTransition(tx, workflow, context, {
        recordId,
        transition,
        from,
        reason: "Checked",
      });
      throw new Accepted();
    });
  } catch (error) {
    if (error instanceof Accepted) {
      return true;
    }
    if (error instanceof DomainError) {
      return false;
    }
    throw error;
  }
}

function loadRecord({ id, organizationId }: RequestRow) {
  return runInOrganizationScope(organizationId, () =>
    prisma.invitation.findFirstOrThrow({ where: { id, organizationId } }),
  );
}

describe("the listed transitions and the engine", () => {
  it.each([
    [
      "a submitted request of someone else",
      { expected: ["approve", "cancel"] },
    ],
    ["an own submitted request", { creator: "anna", expected: ["cancel"] }],
    ["a draft", { status: "draft", expected: ["submit", "cancel"] }],
    ["an approved request", { status: "approved", expected: ["cancel"] }],
    ["a cancelled request", { status: "cancelled", expected: [] }],
    ["a status that is not declared", { status: "old", expected: [] }],
    [
      "a member and a submitted request",
      { actor: "basia", creator: "anna", context: MEMBER, expected: [] },
    ],
    [
      "a member and a draft",
      {
        actor: "basia",
        status: "draft",
        context: MEMBER,
        expected: ["submit"],
      },
    ],
    [
      "a project role with the permission",
      {
        actor: "basia",
        creator: "anna",
        context: { orgRole: "member", memberRole: "approver" },
        expected: ["approve", "cancel"],
      },
    ],
    [
      "an impersonated session and a blocked transition",
      {
        context: { impersonatedBy: SUPPORT_ID },
        workflow: withApprove({ blockedWhenImpersonating: true }),
        expected: ["cancel"],
      },
    ],
    [
      "an impersonated session and nothing blocked",
      {
        context: { impersonatedBy: SUPPORT_ID },
        expected: ["approve", "cancel"],
      },
    ],
    [
      "a refusal with an empty code",
      { workflow: withApprove({ refuse: () => "" }), expected: ["cancel"] },
    ],
    [
      "a record of another organization",
      { organization: "orgB", creator: "celina", expected: [] },
    ],
  ] satisfies [string, Case][])(
    "agree on %s",
    async (
      _case,
      {
        organization = "orgA",
        creator = "basia",
        status = "submitted",
        actor = "anna",
        context: overrides,
        workflow = requestWorkflow,
        expected,
      }: Case,
    ) => {
      const row = await createRequest(
        world[organization],
        world[creator],
        status,
      );
      const record = await loadRecord(row);
      const context = contextOf(world[actor], world.orgA, overrides);

      const listed = await inRequestOf(context, () =>
        availableTransitions(workflow, context, record),
      );
      const accepted: string[] = [];
      for (const transition of ["submit", "approve", "cancel"]) {
        const isAccepted = await inRequestOf(context, () =>
          engineAccepts(workflow, context, row.id, status, transition),
        );
        if (isAccepted) {
          accepted.push(transition);
        }
      }

      expect(listed.map(({ name }) => name)).toEqual(expected);
      expect(accepted).toEqual(expected);
    },
  );
});
