import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { currentSession } = vi.hoisted(() => ({
  currentSession: { value: null as unknown },
}));

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: async () => currentSession.value } },
}));

import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { listAuditLogsQuery } from "../audit-log-queries";

let organizationId: string;

function pageOf(input: Record<string, string>) {
  return runInRequestOrganization({ organizationId }, () =>
    listAuditLogsQuery(input),
  );
}

beforeEach(async () => {
  await resetDatabase();
  const { id: userId } = await createUser({ email: "alex@a.example" });
  organizationId = (
    await createOrganization({
      name: "Org A",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [{ userId, role: "owner" }],
    })
  ).id;
  const { id } = await createSession({
    userId,
    activeOrganizationId: organizationId,
  });
  currentSession.value = {
    user: { id: userId, role: "user" },
    session: { id, activeOrganizationId: organizationId },
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the page of the audit log", () => {
  it("after the last one shows the last page", async () => {
    await prisma.auditLog.create({
      data: { organizationId, action: "member.invited", entityType: "member" },
    });

    expect(await pageOf({ page: "9" })).toEqual({
      items: [expect.objectContaining({ action: "member.invited" })],
      totalItems: 1,
      totalPages: 1,
      currentPage: 1,
      pageSize: 25,
    });
  });

  it("of a log without entries has the number 1 of 0 pages", async () => {
    expect(await pageOf({})).toEqual({
      items: [],
      totalItems: 0,
      totalPages: 0,
      currentPage: 1,
      pageSize: 25,
    });
  });
});
