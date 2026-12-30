import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ModuleDef } from "@/shared/lib/modules/define-module";

const io = vi.hoisted(() => ({
  modules: [] as ModuleDef[],
  getSession: vi.fn(),
  findMember: vi.fn(),
  findOrganization: vi.fn(),
  searchActors: vi.fn(),
  redirect: vi.fn(({ href }: { href: string }) => {
    throw new Error(`NEXT_REDIRECT ${href}`);
  }),
}));

vi.mock("@/modules.data.generated", () => ({ modules: io.modules }));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({ redirect: io.redirect }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: io.getSession } },
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: { findFirst: io.findMember },
    organization: { findUnique: io.findOrganization },
  },
}));
vi.mock(
  "@/features/audit-logs/services/queries/audit-log-actor-queries",
  () => ({ searchAuditLogActorsQuery: io.searchActors }),
);

import auditLogsModule from "@/features/audit-logs/module";
import { currentRequestOrganization } from "@/shared/lib/tenant-scope/request-organization";
import { GET, runtime } from "../route";

const USER_ID = "01a27925-0900-7000-8000-000000000001";
const ORG_A = "01a27925-0900-7000-8000-0000000000a1";

function signIn(
  input: {
    role?: string;
    memberRole?: string | null;
    organizationId?: string | null;
    banned?: boolean;
  } = {},
) {
  const {
    role = "user",
    memberRole = "owner",
    organizationId = ORG_A,
    banned = false,
  } = input;
  io.getSession.mockResolvedValue({
    user: { id: USER_ID, role, banned, banExpires: null },
    session: { id: "session-1", activeOrganizationId: organizationId },
  });
  io.findMember.mockResolvedValue(
    memberRole === null ? null : { role: memberRole },
  );
}

function get(search = "") {
  return GET(new Request(`http://localhost/api/audit-logs/actors${search}`));
}

async function expectRefusal(response: Response, status: number, body: string) {
  expect(response.status).toBe(status);
  expect(await response.text()).toBe(body);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("location")).toBeNull();
  expect(io.redirect).not.toHaveBeenCalled();
  expect(io.searchActors).not.toHaveBeenCalled();
}

beforeEach(() => {
  io.modules.splice(0, io.modules.length, auditLogsModule);
  io.getSession.mockResolvedValue(null);
  io.findMember.mockResolvedValue(null);
  io.findOrganization.mockResolvedValue({ timezone: null });
  io.searchActors.mockResolvedValue({
    options: [{ value: "1", label: "Ann" }],
    hasMore: true,
  });
});

describe("GET /api/audit-logs/actors: refusals", () => {
  it("answers 404 with an empty body when the module is off, without reading the session", async () => {
    signIn();
    io.modules.length = 0;

    await expectRefusal(await get(), 404, "");
    expect(io.getSession).not.toHaveBeenCalled();
  });

  it("answers 404, not 401, without a session when the module is off", async () => {
    io.modules.length = 0;

    await expectRefusal(await get(), 404, "");
    expect(io.getSession).not.toHaveBeenCalled();
  });

  it("answers 401 without a session instead of a redirect to the sign-in page", async () => {
    await expectRefusal(await get(), 401, '{"error":"unauthorized"}');
  });

  it("answers 401 to a suspended owner", async () => {
    signIn({ banned: true });

    await expectRefusal(await get(), 401, '{"error":"unauthorized"}');
  });

  it("answers 403 without an active organization", async () => {
    signIn({ organizationId: null });

    await expectRefusal(await get(), 403, '{"error":"forbidden"}');
  });

  it("answers 403 to a user who is not in the organization of the session", async () => {
    signIn({ memberRole: null });

    await expectRefusal(await get(), 403, '{"error":"forbidden"}');
  });

  it("answers 403 to a member, whose role does not see the audit log", async () => {
    signIn({ memberRole: "member" });

    await expectRefusal(await get(), 403, '{"error":"forbidden"}');
  });
});

describe("GET /api/audit-logs/actors: the list", () => {
  it.each([
    ["an owner", { memberRole: "owner" }],
    ["an admin of the organization", { memberRole: "admin" }],
    [
      "a superadmin in service mode, without a confirmation",
      { role: "superadmin", memberRole: null },
    ],
  ])("answers 200 with the people to %s", async (_label, session) => {
    signIn(session);

    const response = await get();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      options: [{ value: "1", label: "Ann" }],
      hasMore: true,
    });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it.each([
    ["the text without the spaces around it", "?query=%20ann%20", "ann"],
    ["no text for 201 letters", `?query=${"a".repeat(201)}`, undefined],
    ["no text without the parameter", "", undefined],
  ])("searches for %s", async (_label, search, expected) => {
    signIn();

    const response = await get(search);

    expect(response.status).toBe(200);
    expect(io.searchActors.mock.calls).toEqual([[expected]]);
  });

  it("searches in the scope of the active organization, whatever the address says", async () => {
    signIn();
    const scopes: (string | undefined)[] = [];
    io.searchActors.mockImplementation(async () => {
      scopes.push(currentRequestOrganization());
      return { options: [], hasMore: false };
    });

    await get("?organizationId=01a27925-0900-7000-8000-0000000000b2");

    expect(scopes).toEqual(["01a27925-0900-7000-8000-0000000000a1"]);
  });

  it("does not hide a failure of the database behind an empty list", async () => {
    signIn();
    io.searchActors.mockRejectedValue(new Error("db down"));

    await expect(get()).rejects.toThrow("db down");
  });

  it("runs on the Node.js runtime", () => {
    expect(runtime).toBe("nodejs");
  });
});
