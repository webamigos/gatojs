// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetSession, mockMemberFindFirst, mockRedirect, mockOrganization } =
  vi.hoisted(() => ({
    mockGetSession: vi.fn(),
    mockMemberFindFirst: vi.fn(),
    mockRedirect: vi.fn((args: unknown) => {
      throw Object.assign(new Error("NEXT_REDIRECT"), { args });
    }),
    mockOrganization: { findUnique: vi.fn() },
  }));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ cookie: "session=abc" })),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({ redirect: mockRedirect }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));
vi.mock("@/server-registry.generated", () => ({ gatoConfig: {} }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: { findFirst: mockMemberFindFirst },
    organization: mockOrganization,
  },
}));

import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { getOrgContext, NoOrganizationError } from "../org-context";

interface Captured {
  kind: string;
  data: Record<string, unknown>;
}

function captureRecords(): Captured[] {
  const records: Captured[] = [];
  installDevtoolsSink(
    {
      record(kind, data) {
        records.push({ kind, data: data as Record<string, unknown> });
      },
    },
    () => undefined,
  );
  return records;
}

function mockSession(input: {
  userId: string;
  activeOrganizationId: string | null;
  role?: string;
}) {
  mockGetSession.mockResolvedValue({
    user: { id: input.userId, role: input.role ?? "user", email: "a@b.c" },
    session: {
      activeOrganizationId: input.activeOrganizationId,
      token: "secret-token",
    },
  });
}

beforeEach(() => {
  mockGetSession.mockReset();
  mockMemberFindFirst.mockReset();
  mockOrganization.findUnique.mockReset();
  mockOrganization.findUnique.mockResolvedValue({ timezone: "Europe/Warsaw" });
  mockRedirect.mockClear();
});

afterEach(() => {
  removeDevtoolsSink();
  vi.restoreAllMocks();
});

describe("getOrgContext probe", () => {
  it("records the context of a member with serviceMode false and exactly the named fields", async () => {
    mockSession({ userId: "u1", activeOrganizationId: "org-1" });
    mockMemberFindFirst.mockResolvedValue({
      role: "member",
      organization: { timezone: "Europe/Warsaw" },
    });
    const records = captureRecords();

    const context = await getOrgContext();

    expect(context).toEqual({
      userId: "u1",
      organizationId: "org-1",
      orgRole: "member",
      memberRole: "member",
      userRole: "user",
      serviceMode: false,
      timezone: "Europe/Warsaw",
      impersonatedBy: null,
    });
    expect(records).toEqual([
      {
        kind: "context",
        data: {
          outcome: "ok",
          userId: "u1",
          organizationId: "org-1",
          orgRole: "member",
          memberRole: "member",
          roleKnown: true,
          userRole: "user",
          serviceMode: false,
        },
      },
    ]);
  });

  it("records a superadmin without membership as owner in service mode", async () => {
    mockSession({
      userId: "root",
      activeOrganizationId: "org-9",
      role: "superadmin",
    });
    mockMemberFindFirst.mockResolvedValue(null);
    mockOrganization.findUnique.mockResolvedValue({ timezone: null });
    const records = captureRecords();

    const context = await getOrgContext();

    expect(context).toMatchObject({ serviceMode: true, orgRole: "owner" });
    expect(records).toEqual([
      {
        kind: "context",
        data: {
          outcome: "ok",
          userId: "root",
          organizationId: "org-9",
          orgRole: "owner",
          memberRole: "owner",
          roleKnown: true,
          userRole: "superadmin",
          serviceMode: true,
        },
      },
    ]);
  });

  it("records a superadmin who is a member with serviceMode false", async () => {
    mockSession({
      userId: "root",
      activeOrganizationId: "org-1",
      role: "superadmin",
    });
    mockMemberFindFirst.mockResolvedValue({
      role: "admin",
      organization: { timezone: null },
    });
    const records = captureRecords();

    await getOrgContext();

    expect(records).toHaveLength(1);
    expect(records[0]?.data).toMatchObject({
      outcome: "ok",
      orgRole: "admin",
      memberRole: "admin",
      userRole: "superadmin",
      serviceMode: false,
    });
  });

  it("records no-organization with a null organizationId and still throws when no organization is active", async () => {
    mockSession({ userId: "u1", activeOrganizationId: null });
    const records = captureRecords();

    await expect(getOrgContext()).rejects.toBeInstanceOf(NoOrganizationError);

    expect(records).toHaveLength(1);
    expect(records[0]?.kind).toBe("context");
    expect(records[0]?.data).toMatchObject({
      outcome: "no-organization",
      organizationId: null,
      serviceMode: false,
    });
  });

  it("records no-organization and still throws for a non-member of another organization", async () => {
    mockSession({ userId: "u1", activeOrganizationId: "org-other" });
    mockMemberFindFirst.mockResolvedValue(null);
    const records = captureRecords();

    await expect(getOrgContext()).rejects.toBeInstanceOf(NoOrganizationError);

    expect(records).toEqual([
      {
        kind: "context",
        data: {
          outcome: "no-organization",
          userId: "u1",
          organizationId: "org-other",
          orgRole: null,
          memberRole: null,
          roleKnown: false,
          userRole: "user",
          serviceMode: false,
        },
      },
    ]);
  });

  it("records no-organization and still throws for a superadmin entering a missing organization", async () => {
    mockSession({
      userId: "root",
      activeOrganizationId: "org-gone",
      role: "superadmin",
    });
    mockMemberFindFirst.mockResolvedValue(null);
    mockOrganization.findUnique.mockResolvedValue(null);
    const records = captureRecords();

    await expect(getOrgContext()).rejects.toBeInstanceOf(NoOrganizationError);

    expect(records).toHaveLength(1);
    expect(records[0]?.data).toMatchObject({
      outcome: "no-organization",
      serviceMode: false,
    });
  });

  it("records nothing as ok and still redirects when there is no session", async () => {
    mockGetSession.mockResolvedValue(null);
    const records = captureRecords();

    await expect(getOrgContext()).rejects.toThrow("NEXT_REDIRECT");

    expect(mockRedirect).toHaveBeenCalledWith({
      href: "/sign-in",
      locale: "en",
    });
    expect(records.filter((record) => record.data.outcome === "ok")).toEqual(
      [],
    );
  });

  it("never records the session token, email or timezone", async () => {
    mockSession({ userId: "u1", activeOrganizationId: "org-1" });
    mockMemberFindFirst.mockResolvedValue({
      role: "member",
      organization: { timezone: "Europe/Warsaw" },
    });
    const records = captureRecords();

    await getOrgContext();

    const serialized = JSON.stringify(records);
    expect(serialized).not.toContain("secret-token");
    expect(serialized).not.toContain("a@b.c");
    expect(serialized).not.toContain("Europe/Warsaw");
  });

  it("returns the identical context with a recording sink, a throwing sink and no sink", async () => {
    const expected = {
      userId: "u1",
      organizationId: "org-1",
      orgRole: "owner",
      memberRole: "owner",
      userRole: "user",
      serviceMode: false,
      timezone: "Europe/Warsaw",
      impersonatedBy: null,
    };
    const run = async () => {
      mockSession({ userId: "u1", activeOrganizationId: "org-1" });
      mockMemberFindFirst.mockResolvedValue({
        role: "owner",
        organization: { timezone: "Europe/Warsaw" },
      });
      return getOrgContext();
    };

    const withoutSink = await run();
    captureRecords();
    const withRecording = await run();
    installDevtoolsSink(
      {
        record() {
          throw Object.create(null);
        },
      },
      () => {
        throw new Error("onError down");
      },
    );
    const withThrowing = await run();

    expect(withoutSink).toEqual(expected);
    expect(withRecording).toEqual(expected);
    expect(withThrowing).toEqual(expected);
  });

  it("a throwing sink does not swallow NoOrganizationError", async () => {
    installDevtoolsSink(
      {
        record() {
          throw new Error("sink down");
        },
      },
      () => undefined,
    );
    mockSession({ userId: "u1", activeOrganizationId: null });

    await expect(getOrgContext()).rejects.toBeInstanceOf(NoOrganizationError);
  });

  it("a sink that mutates the recorded data cannot change the returned context or a later one", async () => {
    installDevtoolsSink(
      {
        record(_kind, data) {
          const mutable = data as Record<string, unknown>;
          mutable.serviceMode = true;
          mutable.orgRole = "owner";
          mutable.organizationId = "org-evil";
        },
      },
      () => undefined,
    );
    mockSession({ userId: "u1", activeOrganizationId: "org-1" });
    mockMemberFindFirst.mockResolvedValue({
      role: "member",
      organization: { timezone: null },
    });

    const first = await getOrgContext();
    const second = await getOrgContext();

    expect(first).toMatchObject({
      organizationId: "org-1",
      orgRole: "member",
      memberRole: "member",
      serviceMode: false,
    });
    expect(second).toMatchObject({
      organizationId: "org-1",
      orgRole: "member",
      memberRole: "member",
      serviceMode: false,
    });
  });

  it("reads no clock without a sink", async () => {
    mockSession({ userId: "u1", activeOrganizationId: "org-1" });
    mockMemberFindFirst.mockResolvedValue({
      role: "member",
      organization: { timezone: null },
    });
    const now = vi.spyOn(performance, "now");

    await getOrgContext();

    expect(now).not.toHaveBeenCalled();
  });
});
