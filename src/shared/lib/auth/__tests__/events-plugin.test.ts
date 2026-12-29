import { APIError } from "better-auth/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockLogger, emitEvent } = vi.hoisted(() => ({
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
  emitEvent: vi.fn(),
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/shared/lib/events/emit-event", () => ({ emitEvent }));

import { EventError } from "@/shared/lib/events/define-events";
import { eventsPlugin } from "../events-plugin";

type HookContext = Record<string, unknown>;

interface Hook {
  matcher: (context: { path?: string }) => boolean;
  handler: (ctx: HookContext) => Promise<unknown>;
}

interface EmittedEvent {
  organizationId: unknown;
  actorUserId: unknown;
  serviceMode: unknown;
  name: unknown;
  payload: unknown;
}

const UPDATE_ROLE = "/organization/update-member-role";
const DELETE_ORG = "/organization/delete";

const SESSION = {
  user: { id: "user-actor", email: "actor@a.example" },
  session: { id: "session-1", activeOrganizationId: "org-active" },
};

const invitation = {
  id: "inv-1",
  organizationId: "org-invitation",
  email: "nowy@a.example",
  role: "member",
  status: "pending",
  inviterId: "user-actor",
};

const member = {
  id: "mem-1",
  organizationId: "org-member",
  userId: "user-member",
  role: "admin",
};

function hooksOf(kind: "before" | "after"): Hook[] {
  const hooks = eventsPlugin.hooks as unknown as Partial<
    Record<"before" | "after", Hook[]>
  >;
  return hooks[kind] ?? [];
}

function matching(kind: "before" | "after", path: string | undefined): Hook[] {
  return hooksOf(kind).filter((hook) => hook.matcher({ path }));
}

function findOneReturning(row: unknown) {
  return vi.fn(async () => row);
}

async function runBefore(
  body: unknown,
  findOne: ReturnType<typeof vi.fn>,
  path: string = UPDATE_ROLE,
): Promise<unknown[]> {
  const results: unknown[] = [];
  for (const hook of matching("before", path)) {
    results.push(
      await hook.handler({
        path,
        body,
        headers: new Headers(),
        context: { adapter: { findOne } },
      }),
    );
  }
  return results;
}

function previousRoleIn(result: unknown): unknown {
  if (typeof result !== "object" || result === null) {
    return undefined;
  }
  const { context } = result as { context?: Record<string, unknown> };
  return context?.previousMemberRole;
}

async function runAfter(input: {
  path: string;
  returned: unknown;
  session?: unknown;
  merged?: HookContext;
}): Promise<unknown[]> {
  const results: unknown[] = [];
  for (const hook of matching("after", input.path)) {
    results.push(
      await hook.handler({
        path: input.path,
        body: {},
        headers: new Headers(),
        ...input.merged,
        context:
          input.session === undefined
            ? { returned: input.returned }
            : { returned: input.returned, session: input.session },
      }),
    );
  }
  return results;
}

// WHY: better-auth merges the `context` a before hook returns into the endpoint context the
// after hooks receive; this mirrors that hand-over without running a whole auth instance.
async function runUpdateRolePipeline(input: {
  bodyMemberId: string;
  storedRow: unknown;
  returned: unknown;
}): Promise<unknown[]> {
  const findOne = findOneReturning(input.storedRow);
  const merged: HookContext = {};
  for (const result of await runBefore(
    { memberId: input.bodyMemberId, role: "admin" },
    findOne,
  )) {
    const context = (result as { context?: HookContext } | undefined)?.context;
    Object.assign(merged, context);
  }
  return runAfter({
    path: UPDATE_ROLE,
    returned: input.returned,
    session: SESSION,
    merged,
  });
}

async function runDeletePipeline(input: {
  body: unknown;
  storedRow: unknown;
  returned: unknown;
  session?: unknown;
}): Promise<{ results: unknown[]; findOne: ReturnType<typeof vi.fn> }> {
  const findOne = findOneReturning(input.storedRow);
  const merged: HookContext = {};
  for (const result of await runBefore(input.body, findOne, DELETE_ORG)) {
    const context = (result as { context?: HookContext } | undefined)?.context;
    Object.assign(merged, context);
  }
  const results = await runAfter({
    path: DELETE_ORG,
    returned: input.returned,
    session: input.session ?? SESSION,
    merged: { ...merged, body: input.body },
  });
  return { results, findOne };
}

function deletedOrganizationIn(result: unknown): unknown {
  if (typeof result !== "object" || result === null) {
    return undefined;
  }
  const { context } = result as { context?: Record<string, unknown> };
  return context?.deletedOrganization;
}

function emitted(): EmittedEvent[] {
  return emitEvent.mock.calls.map(([origin, name, payload]) => {
    const { organizationId, actorUserId, serviceMode, ...rest } = origin as {
      organizationId: unknown;
      actorUserId: unknown;
      serviceMode?: unknown;
    };
    expect(rest).toEqual({});
    return {
      organizationId,
      actorUserId,
      serviceMode: serviceMode ?? false,
      name,
      payload,
    };
  });
}

function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  emitEvent.mockReset();
  emitEvent.mockResolvedValue(undefined);
  mockLogger.error.mockReset();
});

describe("eventsPlugin: identity and matchers", () => {
  it("has the id gato-events", () => {
    expect(eventsPlugin.id).toBe("gato-events");
  });

  it("has exactly one before hook for /organization/update-member-role", () => {
    expect(matching("before", UPDATE_ROLE)).toHaveLength(1);
  });

  it("has exactly one before hook for /organization/delete", () => {
    expect(matching("before", DELETE_ORG)).toHaveLength(1);
  });

  it("the before hook for /organization/delete is not the one for /organization/update-member-role", () => {
    const [deleteHook] = matching("before", DELETE_ORG);
    const [updateRoleHook] = matching("before", UPDATE_ROLE);

    expect(deleteHook.matcher({ path: UPDATE_ROLE })).toBe(false);
    expect(updateRoleHook.matcher({ path: DELETE_ORG })).toBe(false);
  });

  it.each([
    "/organization/create",
    "/organization/invite-member",
    "/organization/cancel-invitation",
    "/organization/accept-invitation",
    "/organization/remove-member",
    "/organization/leave",
    "/organization/set-active",
    "/organization/update",
    "/organization/delete-role",
    "/organization/delete/",
    "/organization/delete-team",
    "/admin/remove-user",
    "/sign-up/email",
    undefined,
  ])("has no before hook for %s", (path) => {
    expect(matching("before", path)).toHaveLength(0);
  });

  it.each([
    "/organization/create",
    "/organization/invite-member",
    "/organization/cancel-invitation",
    "/organization/accept-invitation",
    UPDATE_ROLE,
    "/organization/remove-member",
    "/organization/leave",
    DELETE_ORG,
  ])("has exactly one after hook for %s", (path) => {
    expect(matching("after", path)).toHaveLength(1);
  });

  it.each([
    "/organization/update",
    "/organization/delete-role",
    "/organization/set-active",
    "/organization/reject-invitation",
    "/organization/list-members",
    "/sign-up/email",
    "/admin/set-role",
    undefined,
  ])("has no after hook for %s", (path) => {
    expect(matching("after", path)).toHaveLength(0);
  });
});

describe("eventsPlugin: before hook on /organization/update-member-role", () => {
  it("reads the stored member by body.memberId and returns its role as previousMemberRole", async () => {
    const findOne = findOneReturning({
      id: "mem-1",
      organizationId: "org-member",
      userId: "user-member",
      role: "member",
    });

    const results = await runBefore(
      { memberId: "mem-1", role: "admin" },
      findOne,
    );

    expect(findOne).toHaveBeenCalledTimes(1);
    expect(findOne).toHaveBeenCalledWith({
      model: "member",
      where: [{ field: "id", value: "mem-1" }],
    });
    expect(results).toEqual([
      {
        context: { previousMemberRole: { memberId: "mem-1", role: "member" } },
      },
    ]);
  });

  it.each([
    ["a numeric memberId", { memberId: 7, role: "admin" }],
    ["an object memberId", { memberId: { id: "mem-1" }, role: "admin" }],
    ["no memberId", { role: "admin" }],
    ["a null body", null],
    ["no body", undefined],
  ])(
    "does no lookup and sets no previous role for %s",
    async (_label, body) => {
      const findOne = findOneReturning({ id: "mem-1", role: "member" });

      const results = await runBefore(body, findOne);

      expect(findOne).not.toHaveBeenCalled();
      expect(results.map(previousRoleIn)).toEqual([undefined]);
    },
  );

  it("sets no previous role when the member is not found", async () => {
    const findOne = findOneReturning(null);

    const results = await runBefore(
      { memberId: "mem-404", role: "admin" },
      findOne,
    );

    expect(findOne).toHaveBeenCalledTimes(1);
    expect(results.map(previousRoleIn)).toEqual([undefined]);
  });
});

describe("eventsPlugin: before hook on /organization/delete", () => {
  it("reads the stored organization by body.organizationId and returns its id and name as deletedOrganization", async () => {
    const findOne = findOneReturning({
      id: "org-a",
      name: "Acme",
      slug: "acme",
    });

    const results = await runBefore(
      { organizationId: "org-a" },
      findOne,
      DELETE_ORG,
    );

    expect(findOne).toHaveBeenCalledTimes(1);
    expect(findOne).toHaveBeenCalledWith({
      model: "organization",
      where: [{ field: "id", value: "org-a" }],
    });
    expect(results).toEqual([
      {
        context: {
          deletedOrganization: { organizationId: "org-a", name: "Acme" },
        },
      },
    ]);
  });

  it("ignores a userId in the body and puts no actor into the context", async () => {
    const findOne = findOneReturning({ id: "org-a", name: "Acme" });

    const results = await runBefore(
      { organizationId: "org-a", userId: "intruder" },
      findOne,
      DELETE_ORG,
    );

    expect(results).toEqual([
      {
        context: {
          deletedOrganization: { organizationId: "org-a", name: "Acme" },
        },
      },
    ]);
  });

  it.each([
    ["a numeric organizationId", { organizationId: 7 }],
    ["an object organizationId", { organizationId: { id: "org-a" } }],
    ["a null organizationId", { organizationId: null }],
    ["no organizationId", { name: "Acme" }],
    ["only a memberId", { memberId: "org-a" }],
    ["a null body", null],
    ["no body", undefined],
    ["a string body", "org-a"],
  ])(
    "does no lookup and sets no deleted organization for %s",
    async (_label, body) => {
      const findOne = findOneReturning({ id: "org-a", name: "Acme" });

      const results = await runBefore(body, findOne, DELETE_ORG);

      expect(findOne).not.toHaveBeenCalled();
      expect(results).toEqual([undefined]);
    },
  );

  it("sets no deleted organization when the organization is not found", async () => {
    const findOne = findOneReturning(null);

    const results = await runBefore(
      { organizationId: "org-404" },
      findOne,
      DELETE_ORG,
    );

    expect(findOne).toHaveBeenCalledTimes(1);
    expect(results).toEqual([undefined]);
    expect(results.map(deletedOrganizationIn)).toEqual([undefined]);
  });
});

describe("eventsPlugin: /organization/delete emits organizations.deleted", () => {
  it("a successful delete emits one organizations.deleted in the deleted organization with the session actor and the name read before", async () => {
    const { results } = await runDeletePipeline({
      body: { organizationId: "org-a" },
      storedRow: { id: "org-a", name: "Acme", slug: "acme" },
      returned: { id: "org-a", name: "Acme", slug: "acme" },
      session: {
        user: { id: "u1", email: "u1@a.example" },
        session: { id: "session-u1", activeOrganizationId: "org-a" },
      },
    });

    expect(emitted()).toEqual([
      {
        organizationId: "org-a",
        actorUserId: "u1",
        serviceMode: false,
        name: "organizations.deleted",
        payload: { name: "Acme" },
      },
    ]);
    expect(results).toEqual([undefined]);
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("takes the name from the before hook's read even when the returned row has no name", async () => {
    await runDeletePipeline({
      body: { organizationId: "org-a" },
      storedRow: { id: "org-a", name: "Acme" },
      returned: { id: "org-a", name: "" },
    });

    expect(emitted()).toEqual([
      {
        organizationId: "org-a",
        actorUserId: "user-actor",
        serviceMode: false,
        name: "organizations.deleted",
        payload: { name: "Acme" },
      },
    ]);
  });

  it("emits in the deleted organization, not in the session's active organization", async () => {
    await runDeletePipeline({
      body: { organizationId: "org-a" },
      storedRow: { id: "org-a", name: "Acme" },
      returned: { id: "org-a", name: "Acme" },
    });

    expect(emitted().map((event) => event.organizationId)).toEqual(["org-a"]);
  });

  it("takes the actor from the session, not from a userId in the body", async () => {
    await runDeletePipeline({
      body: { organizationId: "org-a", userId: "intruder" },
      storedRow: { id: "org-a", name: "Acme" },
      returned: { id: "org-a", name: "Acme" },
    });

    expect(emitted()).toEqual([
      {
        organizationId: "org-a",
        actorUserId: "user-actor",
        serviceMode: false,
        name: "organizations.deleted",
        payload: { name: "Acme" },
      },
    ]);
  });

  it("emits nothing when the before hook found no organization", async () => {
    const { results } = await runDeletePipeline({
      body: { organizationId: "org-404" },
      storedRow: null,
      returned: { id: "org-404", name: "Acme" },
    });

    expect(emitEvent).not.toHaveBeenCalled();
    expect(results).toEqual([undefined]);
  });

  it.each([
    ["an APIError", new APIError("FORBIDDEN", { message: "Not a member" })],
    ["null", null],
    ["undefined", undefined],
    ["a row of another organization", { id: "org-b", name: "Other" }],
    ["a row without id", { name: "Acme" }],
  ])(
    "emits nothing and logs nothing when the delete returned %s",
    async (_label, returned) => {
      const { results } = await runDeletePipeline({
        body: { organizationId: "org-a" },
        storedRow: { id: "org-a", name: "Acme" },
        returned,
      });

      expect(emitEvent).not.toHaveBeenCalled();
      expect(mockLogger.error).not.toHaveBeenCalled();
      expect(results).toEqual([undefined]);
    },
  );

  it("an after hook without a deleted organization in the context emits nothing for a well-formed row", async () => {
    const results = await runAfter({
      path: DELETE_ORG,
      returned: { id: "org-a", name: "Acme", slug: "acme" },
      session: SESSION,
    });

    expect(emitEvent).not.toHaveBeenCalled();
    expect(results).toEqual([undefined]);
  });

  it("a rejected emit is logged with path and event and the response is unchanged", async () => {
    const boom = new Error("subscriber failed");
    emitEvent.mockRejectedValueOnce(boom);

    const { results } = await runDeletePipeline({
      body: { organizationId: "org-a" },
      storedRow: { id: "org-a", name: "Acme" },
      returned: { id: "org-a", name: "Acme" },
    });

    expect(results).toEqual([undefined]);
    expect(mockLogger.error.mock.calls).toEqual([
      [
        "Auth event failed",
        {
          path: DELETE_ORG,
          event: "organizations.deleted",
          organizationId: "org-a",
          error: boom,
        },
      ],
    ]);
  });
});

describe("eventsPlugin: after hooks emit core events", () => {
  it("/organization/remove-member emits organizations.member-removed in the member's organization with the session actor", async () => {
    const results = await runAfter({
      path: "/organization/remove-member",
      returned: { member },
      session: SESSION,
    });

    expect(emitted()).toEqual([
      {
        organizationId: "org-member",
        actorUserId: "user-actor",
        serviceMode: false,
        name: "organizations.member-removed",
        payload: { memberId: "mem-1", userId: "user-member", role: "admin" },
      },
    ]);
    expect(results).toEqual([undefined]);
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("/organization/invite-member emits users.invited in the invitation's organization", async () => {
    await runAfter({
      path: "/organization/invite-member",
      returned: invitation,
      session: SESSION,
    });

    expect(emitted()).toEqual([
      {
        organizationId: "org-invitation",
        actorUserId: "user-actor",
        serviceMode: false,
        name: "users.invited",
        payload: {
          invitationId: "inv-1",
          email: "nowy@a.example",
          role: "member",
        },
      },
    ]);
  });

  it("/organization/cancel-invitation emits users.invitation-canceled", async () => {
    await runAfter({
      path: "/organization/cancel-invitation",
      returned: { ...invitation, status: "canceled" },
      session: SESSION,
    });

    expect(emitted()).toEqual([
      {
        organizationId: "org-invitation",
        actorUserId: "user-actor",
        serviceMode: false,
        name: "users.invitation-canceled",
        payload: { invitationId: "inv-1" },
      },
    ]);
  });

  it("/organization/create emits organizations.created for the returned organization", async () => {
    await runAfter({
      path: "/organization/create",
      returned: {
        id: "org-created",
        name: "Acme",
        slug: "acme",
        members: [
          {
            id: "mem-owner",
            organizationId: "org-created",
            userId: "user-actor",
            role: "owner",
          },
        ],
      },
      session: SESSION,
    });

    expect(emitted()).toEqual([
      {
        organizationId: "org-created",
        actorUserId: "user-actor",
        serviceMode: false,
        name: "organizations.created",
        payload: { name: "Acme", slug: "acme", ownerUserId: "user-actor" },
      },
    ]);
  });

  it("/organization/accept-invitation emits users.invitation-accepted then organizations.member-added", async () => {
    await runAfter({
      path: "/organization/accept-invitation",
      returned: { invitation: { ...invitation, status: "accepted" }, member },
      session: SESSION,
    });

    expect(emitted()).toEqual([
      {
        organizationId: "org-invitation",
        actorUserId: "user-actor",
        serviceMode: false,
        name: "users.invitation-accepted",
        payload: { invitationId: "inv-1", userId: "user-member" },
      },
      {
        organizationId: "org-member",
        actorUserId: "user-actor",
        serviceMode: false,
        name: "organizations.member-added",
        payload: { memberId: "mem-1", userId: "user-member", role: "admin" },
      },
    ]);
  });

  it("the second emit starts only after the first one settled", async () => {
    const first = deferred();
    const timeline: string[] = [];
    emitEvent
      .mockImplementationOnce(async (_origin: unknown, name: string) => {
        timeline.push(`${name}:start`);
        await first.promise;
        timeline.push(`${name}:end`);
      })
      .mockImplementationOnce(async (_origin: unknown, name: string) => {
        timeline.push(`${name}:start`);
      });

    const running = runAfter({
      path: "/organization/accept-invitation",
      returned: { invitation, member },
      session: SESSION,
    });
    await new Promise((resolve) => setTimeout(resolve, 5));

    expect(timeline).toEqual(["users.invitation-accepted:start"]);
    first.resolve();
    await running;
    expect(timeline).toEqual([
      "users.invitation-accepted:start",
      "users.invitation-accepted:end",
      "organizations.member-added:start",
    ]);
  });

  it("/organization/leave emits organizations.member-removed in the row's organization, not the active or body one, with the session user as actor", async () => {
    const results = await runAfter({
      path: "/organization/leave",
      returned: {
        id: "mem-b",
        organizationId: "org-b",
        userId: "user-leaving",
        role: "member",
      },
      session: {
        user: { id: "user-leaving", email: "leaving@a.example" },
        session: { id: "session-2", activeOrganizationId: "org-active" },
      },
      merged: { body: { organizationId: "org-body" } },
    });

    expect(emitted()).toEqual([
      {
        organizationId: "org-b",
        actorUserId: "user-leaving",
        serviceMode: false,
        name: "organizations.member-removed",
        payload: { memberId: "mem-b", userId: "user-leaving", role: "member" },
      },
    ]);
    expect(results).toEqual([undefined]);
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("/organization/leave takes the actor from the session even when the row's userId differs", async () => {
    await runAfter({
      path: "/organization/leave",
      returned: {
        id: "mem-b",
        organizationId: "org-b",
        userId: "user-leaving",
        role: "admin",
      },
      session: SESSION,
    });

    expect(emitted()).toEqual([
      {
        organizationId: "org-b",
        actorUserId: "user-actor",
        serviceMode: false,
        name: "organizations.member-removed",
        payload: { memberId: "mem-b", userId: "user-leaving", role: "admin" },
      },
    ]);
  });

  it("/organization/leave with the row wrapped in { member } emits nothing and logs nothing", async () => {
    const results = await runAfter({
      path: "/organization/leave",
      returned: { member },
      session: SESSION,
    });

    expect(emitEvent).not.toHaveBeenCalled();
    expect(mockLogger.error).not.toHaveBeenCalled();
    expect(results).toEqual([undefined]);
  });

  it("without a session the actor is null", async () => {
    await runAfter({
      path: "/organization/remove-member",
      returned: { member },
    });

    expect(emitted()).toEqual([
      {
        organizationId: "org-member",
        actorUserId: null,
        serviceMode: false,
        name: "organizations.member-removed",
        payload: { memberId: "mem-1", userId: "user-member", role: "admin" },
      },
    ]);
  });

  it("/organization/update-member-role emits the role read by the before hook as previousRole", async () => {
    const results = await runUpdateRolePipeline({
      bodyMemberId: "mem-1",
      storedRow: { ...member, role: "member" },
      returned: member,
    });

    expect(emitted()).toEqual([
      {
        organizationId: "org-member",
        actorUserId: "user-actor",
        serviceMode: false,
        name: "organizations.member-role-changed",
        payload: {
          memberId: "mem-1",
          userId: "user-member",
          previousRole: "member",
          role: "admin",
        },
      },
    ]);
    expect(results).toEqual([undefined]);
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it.each([
    "/organization/create",
    "/organization/invite-member",
    "/organization/cancel-invitation",
    "/organization/accept-invitation",
    UPDATE_ROLE,
    "/organization/remove-member",
    "/organization/leave",
    DELETE_ORG,
  ])(
    "%s with an APIError as the returned value emits nothing and logs nothing",
    async (path) => {
      const results = await runAfter({
        path,
        returned: new APIError("BAD_REQUEST", { message: "Member not found" }),
        session: SESSION,
        merged: {
          previousMemberRole: { memberId: "mem-1", role: "member" },
          deletedOrganization: { organizationId: "org-a", name: "Acme" },
        },
      });

      expect(emitEvent).not.toHaveBeenCalled();
      expect(mockLogger.error).not.toHaveBeenCalled();
      expect(results).toEqual([undefined]);
    },
  );
});

describe("eventsPlugin: a failing emit", () => {
  it("a rejected first emit is logged with path, event and error, and the second emit still runs", async () => {
    const boom = new EventError(
      "invalid payload for users.invitation-accepted",
    );
    emitEvent.mockRejectedValueOnce(boom);

    const results = await runAfter({
      path: "/organization/accept-invitation",
      returned: { invitation, member },
      session: SESSION,
    });

    expect(emitted().map((event) => event.name)).toEqual([
      "users.invitation-accepted",
      "organizations.member-added",
    ]);
    expect(mockLogger.error.mock.calls).toEqual([
      [
        "Auth event failed",
        {
          path: "/organization/accept-invitation",
          event: "users.invitation-accepted",
          organizationId: "org-invitation",
          error: boom,
        },
      ],
    ]);
    expect(results).toEqual([undefined]);
  });

  it("an emit that throws synchronously is logged and the next emit still runs", async () => {
    const boom = new Error("bus down");
    emitEvent.mockImplementationOnce(() => {
      throw boom;
    });

    await expect(
      runAfter({
        path: "/organization/accept-invitation",
        returned: { invitation, member },
        session: SESSION,
      }),
    ).resolves.toEqual([undefined]);

    expect(emitEvent).toHaveBeenCalledTimes(2);
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalledWith("Auth event failed", {
      path: "/organization/accept-invitation",
      event: "users.invitation-accepted",
      organizationId: "org-invitation",
      error: boom,
    });
  });

  it("two rejected emits are logged once each, in order", async () => {
    const first = new Error("first");
    const second = new Error("second");
    emitEvent.mockRejectedValueOnce(first).mockRejectedValueOnce(second);

    await runAfter({
      path: "/organization/accept-invitation",
      returned: { invitation, member },
      session: SESSION,
    });

    expect(mockLogger.error.mock.calls).toEqual([
      [
        "Auth event failed",
        {
          path: "/organization/accept-invitation",
          event: "users.invitation-accepted",
          organizationId: "org-invitation",
          error: first,
        },
      ],
      [
        "Auth event failed",
        {
          path: "/organization/accept-invitation",
          event: "organizations.member-added",
          organizationId: "org-member",
          error: second,
        },
      ],
    ]);
  });

  it("an invite whose emit fails (invalid role) is logged without the email and the response is unchanged", async () => {
    const invalid = new EventError("invalid payload for users.invited");
    emitEvent.mockRejectedValueOnce(invalid);

    const results = await runAfter({
      path: "/organization/invite-member",
      returned: { ...invitation, role: "boss" },
      session: SESSION,
    });

    expect(results).toEqual([undefined]);
    expect(mockLogger.error.mock.calls).toEqual([
      [
        "Auth event failed",
        {
          path: "/organization/invite-member",
          event: "users.invited",
          organizationId: "org-invitation",
          error: invalid,
        },
      ],
    ]);
    expect(JSON.stringify(mockLogger.error.mock.calls)).not.toContain(
      "nowy@a.example",
    );
  });
});

describe("eventsPlugin: update-member-role without a known previous role", () => {
  it("a returned member with no previous role emits nothing and logs the skip", async () => {
    const results = await runUpdateRolePipeline({
      bodyMemberId: "mem-1",
      storedRow: null,
      returned: member,
    });

    expect(emitEvent).not.toHaveBeenCalled();
    expect(mockLogger.error.mock.calls).toEqual([
      [
        "Auth event skipped",
        {
          path: UPDATE_ROLE,
          memberId: "mem-1",
          reason: "previous role unknown",
        },
      ],
    ]);
    expect(results).toEqual([undefined]);
  });

  it("a previous role of another member emits nothing and logs the skip", async () => {
    await runAfter({
      path: UPDATE_ROLE,
      returned: member,
      session: SESSION,
      merged: { previousMemberRole: { memberId: "mem-other", role: "member" } },
    });

    expect(emitEvent).not.toHaveBeenCalled();
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalledWith(
      "Auth event skipped",
      expect.objectContaining({
        path: UPDATE_ROLE,
        reason: "previous role unknown",
      }),
    );
  });

  it.each([
    "/organization/create",
    "/organization/invite-member",
    "/organization/accept-invitation",
    "/organization/remove-member",
  ])(
    "%s with a bare member row as the returned value emits nothing and logs no skip",
    async (path) => {
      const results = await runAfter({
        path,
        returned: {
          id: "mem-1",
          organizationId: "org-member",
          userId: "user-member",
          role: "admin",
        },
        session: SESSION,
      });

      expect(emitEvent).not.toHaveBeenCalled();
      expect(mockLogger.error).not.toHaveBeenCalled();
      expect(results).toEqual([undefined]);
    },
  );
});

describe("eventsPlugin: a person who ends their own sessions", () => {
  const OWN_SESSION = {
    user: { id: "u1" },
    session: { impersonatedBy: null },
  };

  it.each([
    ["/revoke-sessions", false],
    ["/revoke-other-sessions", true],
  ])(
    "%s emits account.sessions-revoked for the person with currentSessionKept %s",
    async (path, currentSessionKept) => {
      const results = await runAfter({
        path,
        returned: { status: true },
        session: OWN_SESSION,
      });

      expect(emitEvent.mock.calls).toEqual([
        [
          { organizationId: null, actorUserId: "u1", impersonatedBy: null },
          "account.sessions-revoked",
          { userId: "u1", currentSessionKept },
        ],
      ]);
      expect(results).toEqual([undefined]);
      expect(mockLogger.error).not.toHaveBeenCalled();
    },
  );

  it("takes the person who acts on their behalf from the session", async () => {
    await runAfter({
      path: "/revoke-sessions",
      returned: { status: true },
      session: { user: { id: "u1" }, session: { impersonatedBy: "admin-1" } },
    });

    expect(emitEvent.mock.calls).toEqual([
      [
        { organizationId: null, actorUserId: "u1", impersonatedBy: "admin-1" },
        "account.sessions-revoked",
        { userId: "u1", currentSessionKept: false },
      ],
    ]);
  });

  it.each([
    ["/revoke-sessions", { status: false }],
    ["/revoke-other-sessions", { status: false }],
    ["/revoke-sessions", { status: "true" }],
    ["/revoke-sessions", null],
    ["/revoke-sessions", new APIError("INTERNAL_SERVER_ERROR")],
    ["/revoke-other-sessions", new APIError("UNAUTHORIZED")],
  ])("%s that answered %j emits nothing", async (path, returned) => {
    await runAfter({ path, returned, session: OWN_SESSION });

    expect(emitEvent).not.toHaveBeenCalled();
  });

  it.each(["/revoke-sessions", "/revoke-other-sessions"])(
    "%s without a session read before the change emits nothing",
    async (path) => {
      await runAfter({ path, returned: { status: true } });

      expect(emitEvent).not.toHaveBeenCalled();
    },
  );

  it.each(["/revoke-session", "/sign-out", "/list-sessions"])(
    "%s that ended a session emits nothing",
    async (path) => {
      await runAfter({
        path,
        returned: { status: true },
        session: OWN_SESSION,
      });

      expect(emitEvent).not.toHaveBeenCalled();
    },
  );

  it.each(["/revoke-sessions", "/revoke-other-sessions"])(
    "%s has exactly one after hook",
    (path) => {
      expect(matching("after", path)).toHaveLength(1);
    },
  );

  it("a failing emit is logged and the answer is unchanged", async () => {
    emitEvent.mockRejectedValue(new Error("bus down"));

    const results = await runAfter({
      path: "/revoke-sessions",
      returned: { status: true },
      session: OWN_SESSION,
    });

    expect(results).toEqual([undefined]);
    expect(mockLogger.error).toHaveBeenCalledWith(
      "Auth event failed",
      expect.objectContaining({
        path: "/revoke-sessions",
        event: "account.sessions-revoked",
        userId: "u1",
      }),
    );
  });
});
