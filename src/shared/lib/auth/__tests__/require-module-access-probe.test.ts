// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetOrgContext, mockNotFound, mockEnv, mockRedirect } = vi.hoisted(
  () => ({
    mockGetOrgContext: vi.fn(),
    mockRedirect: vi.fn((args: unknown) => {
      throw Object.assign(new Error("NEXT_REDIRECT"), { args });
    }),
    mockNotFound: vi.fn(() => {
      throw new Error("NEXT_NOT_FOUND");
    }),
    mockEnv: { MULTI_ORG: false },
  }),
);

vi.mock("next/navigation", () => ({ notFound: mockNotFound }));
vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/i18n/routing", () => ({ redirect: mockRedirect }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("../org-context", () => {
  class NoOrganizationError extends Error {}
  return { NoOrganizationError, getOrgContext: mockGetOrgContext };
});
vi.mock("@/modules.data.generated", () => ({
  modules: [
    { key: "open", nav: [], routePrefixes: ["/open"], public: true },
    { key: "jobs", nav: [], routePrefixes: ["/jobs"], adminOnly: true },
    { key: "owners", nav: [], routePrefixes: ["/owners"], roles: ["owner"] },
  ],
}));

import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { NoOrganizationError } from "../org-context";
import {
  checkModuleAccess,
  requireModuleAccess,
} from "../require-module-access";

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

function bySource(records: Captured[], source: string): Captured[] {
  return records.filter((record) => record.data.source === source);
}

function asContext(orgRole: string | null, userRole = "user") {
  mockGetOrgContext.mockResolvedValue({
    userId: "u1",
    organizationId: "org-1",
    orgRole,
    memberRole: orgRole,
    userRole,
    serviceMode: false,
  });
}

beforeEach(() => {
  mockEnv.MULTI_ORG = false;
  mockNotFound.mockClear();
  mockRedirect.mockClear();
});

afterEach(() => {
  removeDevtoolsSink();
  vi.restoreAllMocks();
});

describe("requireModuleAccess probe", () => {
  it("records a member denied on an adminOnly module and still calls notFound", async () => {
    asContext("member");
    const records = captureRecords();

    await expect(requireModuleAccess("jobs")).rejects.toThrow("NEXT_NOT_FOUND");

    expect(mockNotFound).toHaveBeenCalledTimes(1);
    expect(bySource(records, "requireModuleAccess")).toEqual([
      {
        kind: "permission",
        data: {
          source: "requireModuleAccess",
          key: "jobs",
          userRole: "user",
          orgRole: "member",
          memberRole: "member",
          allowed: false,
          reason: "admin-only",
        },
      },
    ]);
  });

  it("records a global admin as allowed with the global-admin reason", async () => {
    asContext("member", "admin");
    const records = captureRecords();

    await expect(requireModuleAccess("jobs")).resolves.toMatchObject({
      userId: "u1",
    });

    expect(bySource(records, "requireModuleAccess")).toEqual([
      {
        kind: "permission",
        data: {
          source: "requireModuleAccess",
          key: "jobs",
          userRole: "admin",
          orgRole: "member",
          memberRole: "member",
          allowed: true,
          reason: "global-admin",
        },
      },
    ]);
    expect(mockNotFound).not.toHaveBeenCalled();
  });

  it("records the denial before notFound throws", async () => {
    asContext("member");
    const records = captureRecords();
    mockNotFound.mockImplementationOnce(() => {
      expect(bySource(records, "requireModuleAccess")).toHaveLength(1);
      throw new Error("NEXT_NOT_FOUND");
    });

    await expect(requireModuleAccess("owners")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(bySource(records, "requireModuleAccess")[0]?.data).toMatchObject({
      key: "owners",
      allowed: false,
      reason: "module-roles",
    });
  });

  it("records an unknown module key as denied with module-unknown and still calls notFound", async () => {
    asContext("owner", "admin");
    const records = captureRecords();

    await expect(requireModuleAccess("missing")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );

    expect(bySource(records, "requireModuleAccess")[0]?.data).toMatchObject({
      key: "missing",
      allowed: false,
      reason: "module-unknown",
    });
  });

  it("records nothing as allowed when the user has no organization and still redirects", async () => {
    mockGetOrgContext.mockRejectedValue(new NoOrganizationError());
    const records = captureRecords();

    await expect(requireModuleAccess("open")).rejects.toThrow("NEXT_REDIRECT");

    expect(mockRedirect).toHaveBeenCalledWith({
      href: "/no-organization",
      locale: "en",
    });
    expect(records.filter((record) => record.data.allowed === true)).toEqual(
      [],
    );
  });

  it("propagates a context failure unchanged", async () => {
    mockGetOrgContext.mockRejectedValue(new Error("db down"));
    const records = captureRecords();

    await expect(requireModuleAccess("open")).rejects.toThrow("db down");
    expect(records.filter((record) => record.data.allowed === true)).toEqual(
      [],
    );
  });

  it("a throwing sink changes neither the denial nor the grant", async () => {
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

    asContext("member");
    await expect(requireModuleAccess("jobs")).rejects.toThrow("NEXT_NOT_FOUND");
    asContext("member", "admin");
    await expect(requireModuleAccess("jobs")).resolves.toMatchObject({
      userId: "u1",
      userRole: "admin",
    });
  });

  it("a sink that flips the recorded decision cannot grant access", async () => {
    installDevtoolsSink(
      {
        record(_kind, data) {
          const mutable = data as Record<string, unknown>;
          mutable.allowed = true;
          mutable.userRole = "admin";
        },
      },
      () => undefined,
    );
    asContext("member");

    await expect(requireModuleAccess("jobs")).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(requireModuleAccess("owners")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
  });

  it("decides the same way with and without a sink for every role", async () => {
    const decisions = async (): Promise<string[]> => {
      const outcomes: string[] = [];
      for (const [orgRole, userRole] of [
        ["member", "user"],
        ["owner", "user"],
        [null, "user"],
        [null, "admin"],
      ] as const) {
        asContext(orgRole, userRole);
        outcomes.push(
          await requireModuleAccess("owners").then(
            () => "granted",
            () => "denied",
          ),
        );
      }
      return outcomes;
    };

    const withoutSink = await decisions();
    captureRecords();
    const withSink = await decisions();

    expect(withoutSink).toEqual(["denied", "granted", "denied", "granted"]);
    expect(withSink).toEqual(["denied", "granted", "denied", "granted"]);
  });

  it("reads no clock without a sink", async () => {
    asContext("member");
    const now = vi.spyOn(performance, "now");

    await expect(requireModuleAccess("jobs")).rejects.toThrow("NEXT_NOT_FOUND");

    expect(now).not.toHaveBeenCalled();
  });
});

describe("checkModuleAccess probe", () => {
  it("records a member on an adminOnly module as denied and returns null", async () => {
    asContext("member");
    const records = captureRecords();

    const result = await checkModuleAccess("jobs");

    expect(result).toBeNull();
    expect(mockNotFound).not.toHaveBeenCalled();
    expect(bySource(records, "checkModuleAccess")).toEqual([
      {
        kind: "permission",
        data: {
          source: "checkModuleAccess",
          key: "jobs",
          userRole: "user",
          orgRole: "member",
          memberRole: "member",
          allowed: false,
          reason: "admin-only",
        },
      },
    ]);
  });

  it("records a global admin as allowed and returns the context", async () => {
    asContext("member", "admin");
    const records = captureRecords();

    const result = await checkModuleAccess("jobs");

    expect(result).toEqual({
      userId: "u1",
      organizationId: "org-1",
      orgRole: "member",
      memberRole: "member",
      userRole: "admin",
      serviceMode: false,
    });
    expect(bySource(records, "checkModuleAccess")).toEqual([
      {
        kind: "permission",
        data: {
          source: "checkModuleAccess",
          key: "jobs",
          userRole: "admin",
          orgRole: "member",
          memberRole: "member",
          allowed: true,
          reason: "global-admin",
        },
      },
    ]);
  });

  it("records an unknown module as denied and returns null", async () => {
    asContext("owner", "admin");
    const records = captureRecords();

    const result = await checkModuleAccess("missing");

    expect(result).toBeNull();
    expect(bySource(records, "checkModuleAccess")[0]?.data).toMatchObject({
      key: "missing",
      allowed: false,
      reason: "module-unknown",
    });
  });

  it("records a role outside a roles module as module-roles and denied", async () => {
    asContext("member");
    const records = captureRecords();

    expect(await checkModuleAccess("owners")).toBeNull();
    expect(bySource(records, "checkModuleAccess")[0]?.data).toMatchObject({
      allowed: false,
      reason: "module-roles",
    });
  });

  it("returns null for a denial and the context for a grant with a throwing sink", async () => {
    installDevtoolsSink(
      {
        record() {
          throw new Error("sink down");
        },
      },
      () => undefined,
    );

    asContext("member");
    expect(await checkModuleAccess("jobs")).toBeNull();
    asContext("owner");
    expect(await checkModuleAccess("owners")).toMatchObject({ userId: "u1" });
  });

  it("a sink that flips the recorded decision cannot turn a denial into a grant", async () => {
    installDevtoolsSink(
      {
        record(_kind, data) {
          (data as Record<string, unknown>).allowed = true;
        },
      },
      () => undefined,
    );
    asContext("member");

    expect(await checkModuleAccess("jobs")).toBeNull();
  });

  it("does not call notFound or redirect on a denial", async () => {
    asContext("member");
    captureRecords();

    await checkModuleAccess("jobs");

    expect(mockNotFound).not.toHaveBeenCalled();
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("still redirects to /no-organization when the user has no organization", async () => {
    mockGetOrgContext.mockRejectedValue(new NoOrganizationError());
    const records = captureRecords();

    await expect(checkModuleAccess("open")).rejects.toThrow("NEXT_REDIRECT");

    expect(mockRedirect).toHaveBeenCalledWith({
      href: "/no-organization",
      locale: "en",
    });
    expect(bySource(records, "checkModuleAccess")).toEqual([]);
  });

  it("returns the same result with a recording sink and with no sink", async () => {
    asContext("member");
    const withoutSink = await checkModuleAccess("jobs");
    captureRecords();
    const withSink = await checkModuleAccess("jobs");

    expect(withoutSink).toBeNull();
    expect(withSink).toBeNull();
  });
});
