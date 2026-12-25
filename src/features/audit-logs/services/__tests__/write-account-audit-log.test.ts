// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { createAccountRow, createOrganizationRow } = vi.hoisted(() => ({
  createAccountRow: vi.fn(),
  createOrganizationRow: vi.fn(),
}));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    accountAuditLog: { create: createAccountRow },
    auditLog: { create: createOrganizationRow },
  },
}));

import { writeAuditLog } from "../write-audit-log";

beforeEach(() => {
  createAccountRow.mockReset();
  createAccountRow.mockResolvedValue(undefined);
  createOrganizationRow.mockReset();
  createOrganizationRow.mockResolvedValue(undefined);
});

describe("writeAuditLog routing", () => {
  it("stores an account event in the account table only", async () => {
    await writeAuditLog({
      organizationId: null,
      subjectUserId: "u-2",
      actorUserId: "a-1",
      impersonatedBy: "s-1",
      action: "user.role_changed",
      oldData: { role: "user" },
      newData: { role: "admin" },
      channel: "SYSTEM",
    });

    expect(createAccountRow).toHaveBeenCalledExactlyOnceWith({
      data: {
        subjectUserId: "u-2",
        actorUserId: "a-1",
        impersonatedBy: "s-1",
        action: "user.role_changed",
        oldData: { role: "user" },
        newData: { role: "admin" },
        channel: "SYSTEM",
      },
    });
    expect(createOrganizationRow).not.toHaveBeenCalled();
  });

  it("stores an organization event in the organization table only, with the same columns as before", async () => {
    await writeAuditLog({
      organizationId: "org-a",
      actorUserId: "u-1",
      action: "member.role_changed",
      entityType: "member",
      entityId: "mem-1",
      oldData: { role: "member" },
      newData: { role: "admin" },
      serviceMode: true,
      impersonatedBy: null,
    });

    expect(createOrganizationRow).toHaveBeenCalledExactlyOnceWith({
      data: {
        organizationId: "org-a",
        userId: "u-1",
        action: "member.role_changed",
        entityType: "member",
        entityId: "mem-1",
        oldData: { role: "member" },
        newData: { role: "admin" },
        channel: "WEB",
        credentialId: null,
        correlationId: null,
        serviceMode: true,
        impersonatedBy: null,
      },
    });
    expect(createAccountRow).not.toHaveBeenCalled();
  });
});

describe("writeAuditLog with an account event", () => {
  it("defaults the channel to WEB and the impersonator to null", async () => {
    await writeAuditLog({
      organizationId: null,
      subjectUserId: null,
      actorUserId: null,
      action: "user.removed",
      newData: { userId: "u-2" },
    });

    expect(createAccountRow).toHaveBeenCalledExactlyOnceWith({
      data: {
        subjectUserId: null,
        actorUserId: null,
        impersonatedBy: null,
        action: "user.removed",
        newData: { userId: "u-2" },
        channel: "WEB",
      },
    });
  });

  it("stores a removal without a subject and without a column for the removed id", async () => {
    await writeAuditLog({
      organizationId: null,
      subjectUserId: null,
      removedUserId: "u-2",
      actorUserId: "a-1",
      action: "user.removed",
      newData: { userId: "u-2" },
    });

    expect(createAccountRow).toHaveBeenCalledExactlyOnceWith({
      data: {
        subjectUserId: null,
        actorUserId: "a-1",
        impersonatedBy: null,
        action: "user.removed",
        newData: { userId: "u-2" },
        channel: "WEB",
      },
    });
  });

  it("redacts secrets in both the old and the new data", async () => {
    await writeAuditLog({
      organizationId: null,
      subjectUserId: "u-1",
      actorUserId: "u-1",
      action: "x.y",
      oldData: { token: "t" },
      newData: { password: "p" },
    });

    expect(createAccountRow.mock.calls[0]?.[0].data).toMatchObject({
      oldData: { token: "[REDACTED]" },
      newData: { password: "[REDACTED]" },
    });
  });

  it("rejects when the account table refuses the row, and does not fall back to the organization table", async () => {
    createAccountRow.mockRejectedValueOnce(new Error("db down"));

    await expect(
      writeAuditLog({
        organizationId: null,
        subjectUserId: "u-1",
        actorUserId: "u-1",
        action: "x.y",
      }),
    ).rejects.toThrow("db down");

    expect(createOrganizationRow).not.toHaveBeenCalled();
  });
});
