import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockLogger, emitEvent } = vi.hoisted(() => ({
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
  emitEvent: vi.fn(),
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/shared/lib/events/emit-event", () => ({ emitEvent }));
vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import {
  runInOrganizationScope,
  runInRequestOrganization,
} from "@/shared/lib/tenant-scope";
import { currentOrganizationScope } from "@/shared/lib/tenant-scope/organization-scope";
import { currentRequestOrganization } from "@/shared/lib/tenant-scope/request-organization";
import { emitPasswordReset, eventsPlugin } from "../events-plugin";

interface Hook {
  matcher: (context: { path?: string }) => boolean;
  handler: (ctx: Record<string, unknown>) => Promise<unknown>;
}

const ACCEPT = "/organization/accept-invitation";
const ORG_A = { organizationId: "org-a" };
const ACCEPTED = {
  invitation: {
    id: "inv-1",
    organizationId: "org-b",
    email: "new@b.example",
    role: "member",
    status: "accepted",
    inviterId: "user-inviter",
  },
  member: {
    id: "mem-1",
    organizationId: "org-c",
    userId: "user-actor",
    role: "member",
  },
};

let scopes: unknown[];

function recordScope(name: string): void {
  scopes.push([name, currentRequestOrganization()]);
}

async function runAfter(path: string, returned: unknown): Promise<void> {
  const hooks = eventsPlugin.hooks.after as unknown as Hook[];
  for (const hook of hooks.filter(({ matcher }) => matcher({ path }))) {
    await hook.handler({
      path,
      body: {},
      headers: new Headers(),
      context: {
        returned,
        session: {
          user: { id: "user-actor", email: "actor@a.example" },
          session: { id: "session-1", activeOrganizationId: "org-a" },
        },
      },
    });
  }
}

beforeEach(() => {
  scopes = [];
  emitEvent.mockReset();
  emitEvent.mockImplementation(async (_origin, name: string) => {
    recordScope(name);
  });
  mockLogger.error.mockReset();
});

describe("an auth event of an organization", () => {
  it("is emitted in the scope of its own organization, not of the caller", async () => {
    await runInRequestOrganization(ORG_A, async () => {
      await runAfter(ACCEPT, ACCEPTED);
      recordScope("after the call");
    });

    expect(scopes).toEqual([
      ["users.invitation-accepted", "org-b"],
      ["organizations.member-added", "org-c"],
      ["after the call", "org-a"],
    ]);
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("is emitted in the scope of its own organization when the caller has none", async () => {
    await runAfter(ACCEPT, ACCEPTED);
    recordScope("after the call");

    expect(scopes).toEqual([
      ["users.invitation-accepted", "org-b"],
      ["organizations.member-added", "org-c"],
      ["after the call", undefined],
    ]);
  });

  it("is still emitted from a job of the same organization", async () => {
    const jobScopes: unknown[] = [];
    emitEvent.mockImplementation(async (_origin, name: string) => {
      jobScopes.push([name, currentOrganizationScope()]);
    });

    await runInOrganizationScope("org-b", () =>
      runAfter("/organization/invite-member", ACCEPTED.invitation),
    );

    expect(jobScopes).toEqual([["users.invited", "org-b"]]);
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("logs a failed emit, resolves and still emits the next event in its organization", async () => {
    const boom = new Error("subscriber down");
    emitEvent.mockImplementationOnce(async (_origin, name: string) => {
      recordScope(name);
      throw boom;
    });

    await expect(
      runInRequestOrganization(ORG_A, () => runAfter(ACCEPT, ACCEPTED)),
    ).resolves.toBeUndefined();

    expect(scopes).toEqual([
      ["users.invitation-accepted", "org-b"],
      ["organizations.member-added", "org-c"],
    ]);
    expect(mockLogger.error.mock.calls).toEqual([
      [
        "Auth event failed",
        {
          path: "/organization/accept-invitation",
          event: "users.invitation-accepted",
          organizationId: "org-b",
          error: boom,
        },
      ],
    ]);
  });
});

describe("an account event without an organization", () => {
  const PASSWORD_CHANGED = [
    { organizationId: null, actorUserId: "user-1", impersonatedBy: null },
    "account.password-changed",
    { userId: "user-1", method: "reset", otherSessionsRevoked: true },
  ];

  it("is emitted once with its origin, in the scope of the caller", async () => {
    await runInRequestOrganization(ORG_A, () => emitPasswordReset("user-1"));

    expect(emitEvent.mock.calls).toEqual([PASSWORD_CHANGED]);
    expect(scopes).toEqual([["account.password-changed", "org-a"]]);
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("is emitted once without a scope when the caller has none", async () => {
    await emitPasswordReset("user-1");

    expect(emitEvent.mock.calls).toEqual([PASSWORD_CHANGED]);
    expect(scopes).toEqual([["account.password-changed", undefined]]);
  });

  it("logs a failed emit and resolves inside the scope of an organization", async () => {
    const boom = new Error("subscriber down");
    emitEvent.mockRejectedValueOnce(boom);

    await expect(
      runInRequestOrganization(ORG_A, () => emitPasswordReset("user-1")),
    ).resolves.toBeUndefined();

    expect(mockLogger.error.mock.calls).toEqual([
      [
        "Auth event failed",
        {
          path: "/reset-password",
          event: "account.password-changed",
          userId: "user-1",
          error: boom,
        },
      ],
    ]);
  });
});
