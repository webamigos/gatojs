// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetSession,
  mockMemberFindFirst,
  mockOrganizationFindUnique,
  mockLogger,
  sessions,
  scopesOfOwnQueries,
} = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockMemberFindFirst: vi.fn(),
  mockOrganizationFindUnique: vi.fn(),
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
  sessions: new Map<string, unknown>(),
  scopesOfOwnQueries: [] as [string, string | undefined][],
}));

vi.mock("react", async (importOriginal) =>
  (await import("@/test/request-scope")).reactWithRequestScope(
    await importOriginal<object>(),
  ),
);
vi.mock("next/headers", () => ({
  headers: vi.fn(
    async () =>
      (await import("@/test/request-scope")).currentRequestHeaders() ??
      new Headers({ cookie: "session=member-a" }),
  ),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/server-registry.generated", () => ({ gatoConfig: {} }));
vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: { findFirst: mockMemberFindFirst },
    organization: { findUnique: mockOrganizationFindUnique },
  },
}));

import {
  currentRequestOrganization,
  runInRequestOrganization,
} from "@/shared/lib/tenant-scope/request-organization";
import {
  tenantScopeExtension,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope/tenant-scope-extension";
import { hooksOf } from "@/shared/lib/tenant-scope/__tests__/extension-hooks.fixture";
import { withRequest } from "@/test/request-scope";
import { getOrgContext, NoOrganizationError } from "../org-context";
import * as requestAuth from "../request-auth";

const MEMBER_A = "session=member-a";
const MEMBER_B = "session=member-b";
const SERVICE_B = "session=service-b";

const SWITCH_REFUSED =
  "runInRequestOrganization cannot switch the organization. Use withoutTenantScope(reason, …) first.";

function storeSession(
  cookie: string,
  userId: string,
  activeOrganizationId: string | null,
  role = "user",
) {
  sessions.set(cookie, {
    user: { id: userId, role },
    session: { activeOrganizationId },
  });
}

function request<T>(cookie: string, run: () => Promise<T>): Promise<T> {
  return withRequest(run, new Headers({ cookie }));
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = () => undefined as void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function holdFirstMemberLookup(): {
  started: Promise<void>;
  release: () => void;
} {
  const started = deferred();
  const gate = deferred();
  const lookUp = mockMemberFindFirst.getMockImplementation();
  mockMemberFindFirst.mockImplementationOnce(async (args: unknown) => {
    started.resolve();
    await gate.promise;
    return lookUp?.(args);
  });
  return { started: started.promise, release: gate.resolve };
}

function countMembers(organizationId: string, query: () => Promise<unknown>) {
  return hooksOf(tenantScopeExtension).$allModels.$allOperations({
    model: "Member",
    operation: "count",
    args: { where: { organizationId } },
    query,
  });
}

const MEMBERSHIPS = new Map([
  ["u-a@org-a", { role: "admin", organization: { timezone: null } }],
  ["u-a@org-b", { role: "member", organization: { timezone: null } }],
  ["u-b@org-b", { role: "owner", organization: { timezone: null } }],
]);

beforeEach(() => {
  vi.clearAllMocks();
  sessions.clear();
  scopesOfOwnQueries.length = 0;
  mockGetSession.mockReset();
  mockMemberFindFirst.mockReset();
  mockOrganizationFindUnique.mockReset();
  mockGetSession.mockImplementation(async (options: { headers: Headers }) => {
    scopesOfOwnQueries.push(["session", currentRequestOrganization()]);
    return sessions.get(options.headers.get("cookie") ?? "") ?? null;
  });
  mockMemberFindFirst.mockImplementation(
    async ({
      where,
    }: {
      where: { organizationId: string; userId: string };
    }) => {
      scopesOfOwnQueries.push(["member", currentRequestOrganization()]);
      return MEMBERSHIPS.get(`${where.userId}@${where.organizationId}`) ?? null;
    },
  );
  mockOrganizationFindUnique.mockImplementation(
    async ({ where }: { where: { id: string } }) => {
      scopesOfOwnQueries.push(["organization", currentRequestOrganization()]);
      return where.id === "org-gone" ? null : { timezone: null };
    },
  );
  storeSession(MEMBER_A, "u-a", "org-a");
  storeSession(MEMBER_B, "u-b", "org-b");
  storeSession(SERVICE_B, "root", "org-b", "superadmin");
});

describe("the organization of a page render", () => {
  it("is unknown before getOrgContext and the member's organization after it", async () => {
    const seen = await request(MEMBER_A, async () => {
      const before = currentRequestOrganization();
      await getOrgContext();
      return [before, currentRequestOrganization()];
    });

    expect(seen).toEqual([undefined, "org-a"]);
  });

  it("is the entered organization for a superadmin in service mode", async () => {
    const seen = await request(SERVICE_B, async () => {
      const context = await getOrgContext();
      return [context.serviceMode, currentRequestOrganization()];
    });

    expect(seen).toEqual([true, "org-b"]);
  });

  it("stays the same after a second getOrgContext in the same render", async () => {
    const seen = await request(MEMBER_A, async () => {
      await getOrgContext();
      await getOrgContext();
      return currentRequestOrganization();
    });

    expect(seen).toBe("org-a");
  });

  it("is seen by a component that started before the context was known", async () => {
    const contextKnown = deferred();

    const seen = await request(MEMBER_A, async () => {
      const component = contextKnown.promise.then(() =>
        currentRequestOrganization(),
      );
      await getOrgContext();
      contextKnown.resolve();
      return component;
    });

    expect(seen).toBe("org-a");
  });

  it("does not cover the queries of getOrgContext for a member", async () => {
    await request(MEMBER_A, () => getOrgContext());

    expect(scopesOfOwnQueries).toHaveLength(3);
    expect(scopesOfOwnQueries).toEqual(
      expect.arrayContaining([
        ["session", undefined],
        ["member", undefined],
        ["organization", undefined],
      ]),
    );
  });

  it("does not cover the queries of getOrgContext in service mode", async () => {
    await request(SERVICE_B, () => getOrgContext());

    expect(scopesOfOwnQueries).toHaveLength(3);
    expect(scopesOfOwnQueries).toEqual(
      expect.arrayContaining([
        ["session", undefined],
        ["member", undefined],
        ["organization", undefined],
      ]),
    );
  });

  it("refuses a member count of another organization before it reaches the database", async () => {
    const ownQuery = vi.fn(async () => 1);
    const foreignQuery = vi.fn(async () => 7);

    await request(MEMBER_A, async () => {
      await getOrgContext();
      await expect(countMembers("org-a", ownQuery)).resolves.toBe(1);
      await expect(countMembers("org-b", foreignQuery)).rejects.toMatchObject({
        name: "TenantScopeError",
        message:
          "member.count is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).",
      });
    });

    expect(foreignQuery).not.toHaveBeenCalled();
  });
});

describe("a render whose organization context is refused", () => {
  it.each([
    ["the session has no active organization", "u-a", null, "user"],
    ["the user is not a member of the organization", "u-a", "org-z", "user"],
    ["the superadmin has no active organization", "root", null, "superadmin"],
    [
      "the superadmin entered an organization that is gone",
      "root",
      "org-gone",
      "superadmin",
    ],
  ])(
    "has no organization when %s",
    async (_label, userId, organizationId, role) => {
      storeSession("session=refused", userId, organizationId, role);

      const [failure, seen] = await request("session=refused", async () => [
        await getOrgContext().catch((error: unknown) => error),
        currentRequestOrganization(),
      ]);

      expect(failure).toBeInstanceOf(NoOrganizationError);
      expect(seen).toBeUndefined();
    },
  );

  it("has no organization when the visitor is sent to sign-in", async () => {
    const [failure, seen] = await request("session=unknown", async () => [
      await getOrgContext().catch((error: unknown) => error),
      currentRequestOrganization(),
    ]);

    expect(failure).toMatchObject({ message: "NEXT_REDIRECT" });
    expect(seen).toBeUndefined();
  });

  it("has no organization when the membership lookup fails", async () => {
    mockMemberFindFirst.mockRejectedValueOnce(new Error("database down"));

    const [failure, seen] = await request(MEMBER_A, async () => [
      await getOrgContext().catch((error: unknown) => error),
      currentRequestOrganization(),
    ]);

    expect(failure).toMatchObject({ message: "database down" });
    expect(seen).toBeUndefined();
  });

  it("has no organization when the lookup of the entered organization fails", async () => {
    mockOrganizationFindUnique.mockRejectedValueOnce(
      new Error("database down"),
    );

    const [failure, seen] = await request(SERVICE_B, async () => [
      await getOrgContext().catch((error: unknown) => error),
      currentRequestOrganization(),
    ]);

    expect(failure).toMatchObject({ message: "database down" });
    expect(seen).toBeUndefined();
  });
});

describe("the organization of a render after forgetRequestAuth", () => {
  it("is unknown until the next getOrgContext gives the new one", async () => {
    const seen = await request(MEMBER_A, async () => {
      await getOrgContext();
      const first = currentRequestOrganization();
      storeSession(MEMBER_A, "u-a", "org-b");
      requestAuth.forgetRequestAuth();
      const forgotten = currentRequestOrganization();
      await getOrgContext();
      return [first, forgotten, currentRequestOrganization()];
    });

    expect(seen).toEqual(["org-a", undefined, "org-b"]);
  });

  it("stays unknown when the next getOrgContext is refused", async () => {
    const seen = await request(MEMBER_A, async () => {
      await getOrgContext();
      const first = currentRequestOrganization();
      storeSession(MEMBER_A, "u-a", null);
      requestAuth.forgetRequestAuth();
      await getOrgContext().catch(() => undefined);
      return [first, currentRequestOrganization()];
    });

    expect(seen).toEqual(["org-a", undefined]);
  });

  it.each([
    ["a member", MEMBER_A, "org-a"],
    ["a superadmin in service mode", SERVICE_B, "org-b"],
  ])(
    "ignores a getOrgContext of %s that started before it",
    async (_label, cookie, organizationId) => {
      const held = holdFirstMemberLookup();

      const [late, seen, fresh] = await request(cookie, async () => {
        const pending = getOrgContext();
        await held.started;
        requestAuth.forgetRequestAuth();
        held.release();
        const context = await pending;
        const afterLate = currentRequestOrganization();
        await getOrgContext();
        return [context, afterLate, currentRequestOrganization()];
      });

      expect(late).toMatchObject({ organizationId });
      expect(seen).toBeUndefined();
      expect(fresh).toBe(organizationId);
    },
  );

  it("keeps the new organization when a getOrgContext started earlier resolves last", async () => {
    const held = holdFirstMemberLookup();

    const [late, seen] = await request(MEMBER_A, async () => {
      const pending = getOrgContext();
      await held.started;
      storeSession(MEMBER_A, "u-a", "org-b");
      requestAuth.forgetRequestAuth();
      await getOrgContext();
      held.release();
      return [await pending, currentRequestOrganization()];
    });

    expect(late).toMatchObject({ organizationId: "org-a" });
    expect(seen).toBe("org-b");
  });

  it("is not lost by a parallel render that forgets its own", async () => {
    const known = deferred();
    const forgotten = deferred();

    const [seenByA, seenByB] = await Promise.all([
      request(MEMBER_A, async () => {
        await getOrgContext();
        known.resolve();
        await forgotten.promise;
        return currentRequestOrganization();
      }),
      request(MEMBER_B, async () => {
        await known.promise;
        await getOrgContext();
        requestAuth.forgetRequestAuth();
        forgotten.resolve();
        return currentRequestOrganization();
      }),
    ]);

    expect(seenByA).toBe("org-a");
    expect(seenByB).toBeUndefined();
  });
});

describe("the organization of parallel renders", () => {
  it("is each render's own while both are open", async () => {
    const aKnown = deferred();
    const bKnown = deferred();

    const [seenByA, seenByB] = await Promise.all([
      request(MEMBER_A, async () => {
        await getOrgContext();
        aKnown.resolve();
        await bKnown.promise;
        return currentRequestOrganization();
      }),
      request(MEMBER_B, async () => {
        await aKnown.promise;
        const before = currentRequestOrganization();
        await getOrgContext();
        bKnown.resolve();
        return [before, currentRequestOrganization()];
      }),
    ]);

    expect(seenByA).toBe("org-a");
    expect(seenByB).toEqual([undefined, "org-b"]);
    expect(currentRequestOrganization()).toBeUndefined();
  });

  it("is unknown in the next render of the same user", async () => {
    const first = await request(MEMBER_A, async () => {
      await getOrgContext();
      return currentRequestOrganization();
    });
    const next = await request(MEMBER_A, async () =>
      currentRequestOrganization(),
    );

    expect([first, next]).toEqual(["org-a", undefined]);
  });

  it("is unknown after getOrgContext outside a render, as in an action or a route handler", async () => {
    const context = await getOrgContext();

    expect(context).toMatchObject({ organizationId: "org-a" });
    expect(currentRequestOrganization()).toBeUndefined();
  });
});

describe("a wrapped function inside a render", () => {
  it("runs for the render's organization and leaves it in place", async () => {
    const seen = await request(MEMBER_A, async () => {
      await getOrgContext();
      const before = currentRequestOrganization();
      const inside = await runInRequestOrganization(
        { organizationId: "org-a" },
        async () => currentRequestOrganization(),
      );
      return [before, inside, currentRequestOrganization()];
    });

    expect(seen).toEqual(["org-a", "org-a", "org-a"]);
  });

  it("refuses to switch to another organization", async () => {
    const fn = vi.fn(async () => "x");

    await request(MEMBER_A, async () => {
      await getOrgContext();
      await expect(
        runInRequestOrganization({ organizationId: "org-b" }, fn),
      ).rejects.toThrow(new Error(SWITCH_REFUSED));
    });

    expect(fn).not.toHaveBeenCalled();
  });

  it("does not see the render's organization inside an exit, and the render has it back after", async () => {
    const seen = await request(MEMBER_A, async () => {
      await getOrgContext();
      const inside = await withoutTenantScope("compare", async () =>
        currentRequestOrganization(),
      );
      return [inside, currentRequestOrganization()];
    });

    expect(seen).toEqual([undefined, "org-a"]);
  });
});

describe("rememberRequestOrganization", () => {
  it("sets the organization for the current generation", async () => {
    const seen = await request(MEMBER_A, async () => {
      requestAuth.rememberRequestOrganization(
        requestAuth.requestAuthGeneration(),
        "org-a",
      );
      return currentRequestOrganization();
    });

    expect(seen).toBe("org-a");
  });

  it("ignores a generation that was forgotten", async () => {
    const seen = await request(MEMBER_A, async () => {
      const stale = requestAuth.requestAuthGeneration();
      requestAuth.forgetRequestAuth();
      requestAuth.rememberRequestOrganization(stale, "org-a");
      const afterStale = currentRequestOrganization();
      requestAuth.rememberRequestOrganization(
        requestAuth.requestAuthGeneration(),
        "org-b",
      );
      requestAuth.rememberRequestOrganization(stale, "org-a");
      return [afterStale, currentRequestOrganization()];
    });

    expect(seen).toEqual([undefined, "org-b"]);
  });

  it("ignores the generation of another request", async () => {
    const other = await request(MEMBER_B, async () =>
      requestAuth.requestAuthGeneration(),
    );

    const seen = await request(MEMBER_A, async () => {
      requestAuth.rememberRequestOrganization(other, "org-b");
      return currentRequestOrganization();
    });

    expect(seen).toBeUndefined();
  });

  it("keeps nothing outside a request", () => {
    requestAuth.rememberRequestOrganization(
      requestAuth.requestAuthGeneration(),
      "org-a",
    );

    expect(currentRequestOrganization()).toBeUndefined();
  });
});
