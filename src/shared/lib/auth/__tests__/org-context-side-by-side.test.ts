// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetSession, mockLogger, started, rows, gates } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
  started: [] as { query: string; where: unknown }[],
  rows: {} as Record<"member" | "organization", () => unknown>,
  gates: {} as Record<"member" | "organization", Promise<void>>,
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ cookie: "session=abc" })),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn((args: unknown) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { args });
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/server-registry.generated", () => ({ gatoConfig: {} }));
vi.mock("@/shared/lib/prisma", () => {
  // WHY: a Prisma query runs only when it is awaited, so a query that is created but not awaited
  // must not count as started.
  const lazyQuery =
    (model: "member" | "organization") =>
    ({ where }: { where: unknown }): PromiseLike<unknown> => ({
      then: (onFulfilled, onRejected) => {
        started.push({ query: model, where });
        return gates[model]
          .then(() => rows[model]())
          .then(onFulfilled, onRejected);
      },
    });
  return {
    prisma: {
      member: { findFirst: lazyQuery("member") },
      organization: { findUnique: lazyQuery("organization") },
    },
  };
});

import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { getOrgContext, NoOrganizationError } from "../org-context";

const unhandled: unknown[] = [];
const recordUnhandled = (reason: unknown) => {
  unhandled.push(reason);
};

function eventLoopTurn(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

function hold(model: "member" | "organization"): () => void {
  let release = () => undefined as void;
  gates[model] = new Promise<void>((resolve) => {
    release = resolve;
  });
  return release;
}

function fail(message: string): () => never {
  return () => {
    throw new Error(message);
  };
}

function signIn(input: {
  userId: string;
  organizationId: string | null;
  role?: string;
}): void {
  mockGetSession.mockResolvedValue({
    user: { id: input.userId, role: input.role ?? "user" },
    session: { activeOrganizationId: input.organizationId },
  });
}

beforeEach(() => {
  started.length = 0;
  unhandled.length = 0;
  gates.member = Promise.resolve();
  gates.organization = Promise.resolve();
  rows.member = () => ({
    role: "admin",
    organization: { timezone: "Europe/Warsaw" },
  });
  rows.organization = () => ({ timezone: "Europe/Warsaw" });
  signIn({ userId: "u-ann", organizationId: "org-acme" });
  process.on("unhandledRejection", recordUnhandled);
});

afterEach(() => {
  process.off("unhandledRejection", recordUnhandled);
  removeDevtoolsSink();
});

describe("the membership and the organization timezone", () => {
  it.each(["member", "organization"] as const)(
    "are both being read while the %s row is still on its way",
    async (heldModel) => {
      const release = hold(heldModel);

      const context = getOrgContext();
      await eventLoopTurn();
      const startedWhileHeld = [...started];
      release();

      await expect(context).resolves.toEqual({
        userId: "u-ann",
        organizationId: "org-acme",
        orgRole: "admin",
        memberRole: "admin",
        userRole: "user",
        serviceMode: false,
        impersonatedBy: null,
        timezone: "Europe/Warsaw",
      });
      expect(startedWhileHeld).toHaveLength(2);
      expect(startedWhileHeld).toEqual(
        expect.arrayContaining([
          {
            query: "member",
            where: { organizationId: "org-acme", userId: "u-ann" },
          },
          { query: "organization", where: { id: "org-acme" } },
        ]),
      );
    },
  );

  it("reject the context when the timezone fails before the member row arrives, with no unhandled rejection", async () => {
    const releaseMember = hold("member");
    rows.organization = fail("timezone read failed");

    const outcome = getOrgContext().catch((error: unknown) => error);
    await eventLoopTurn();
    releaseMember();

    expect(await outcome).toMatchObject({ message: "timezone read failed" });
    await eventLoopTurn();
    expect(unhandled).toEqual([]);
  });

  it("reject the context when the member read fails and the timezone fails after it, with no unhandled rejection", async () => {
    const releaseOrganization = hold("organization");
    rows.member = fail("member read failed");
    rows.organization = fail("timezone read failed");

    const outcome = getOrgContext().catch((error: unknown) => error);
    await eventLoopTurn();
    releaseOrganization();

    expect(await outcome).toMatchObject({ message: "member read failed" });
    await eventLoopTurn();
    expect(unhandled).toEqual([]);
  });
});

describe("a user who is not a member of the active organization", () => {
  it.each(["user", "admin"])(
    "with the global role %s is refused, and the timezone is not in the error, a log or the dev console",
    async (role) => {
      const recorded: unknown[] = [];
      installDevtoolsSink(
        {
          record(kind, data) {
            recorded.push({ kind, data });
          },
        },
        () => undefined,
      );
      signIn({ userId: "u-ann", organizationId: "org-beta", role });
      rows.member = () => null;
      rows.organization = () => ({ timezone: "America/New_York" });

      const failure = await getOrgContext().catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(NoOrganizationError);
      const { message, stack, cause } = failure as Error;
      const visible = JSON.stringify([
        { ...(failure as Error), message, stack, cause },
        recorded,
        mockLogger.error.mock.calls,
        mockLogger.warn.mock.calls,
        mockLogger.info.mock.calls,
        mockLogger.debug.mock.calls,
      ]);
      expect(recorded).toHaveLength(1);
      expect(visible).toContain("no-organization");
      expect(visible).not.toContain("America/New_York");
    },
  );
});

describe("an organization deleted between the two reads", () => {
  it.each(["user", "superadmin"])(
    "is refused for a %s whose member row was still read",
    async (role) => {
      signIn({ userId: "u-ann", organizationId: "org-acme", role });
      rows.organization = () => null;

      await expect(getOrgContext()).rejects.toBeInstanceOf(NoOrganizationError);
    },
  );
});

describe("nothing to look up", () => {
  it("without a session redirects to sign-in and reads no member and no organization", async () => {
    mockGetSession.mockResolvedValue(null);

    await expect(getOrgContext()).rejects.toMatchObject({
      message: "NEXT_REDIRECT",
      args: { href: "/sign-in", locale: "en" },
    });
    await eventLoopTurn();
    expect(started).toEqual([]);
  });

  it.each(["user", "superadmin"])(
    "without an active organization refuses a %s and reads no member and no organization",
    async (role) => {
      signIn({ userId: "u-ann", organizationId: null, role });

      await expect(getOrgContext()).rejects.toBeInstanceOf(NoOrganizationError);
      await eventLoopTurn();
      expect(started).toEqual([]);
    },
  );
});
