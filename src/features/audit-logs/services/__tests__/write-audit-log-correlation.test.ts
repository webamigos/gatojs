// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { createRow, createAccountRow } = vi.hoisted(() => ({
  createRow: vi.fn(),
  createAccountRow: vi.fn(),
}));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    auditLog: { create: createRow },
    accountAuditLog: { create: createAccountRow },
  },
}));

import type { OrganizationAuditEvent } from "@/shared/lib/audit";
import { writeAuditLog } from "../write-audit-log";

const EVENT: OrganizationAuditEvent = {
  organizationId: "org-a",
  actorUserId: "user-basia",
  action: "member.invited",
  entityType: "invitation",
};

function writtenData(): Record<string, unknown> {
  expect(createRow).toHaveBeenCalledTimes(1);
  return createRow.mock.calls[0][0].data;
}

beforeEach(() => {
  createRow.mockReset();
  createAccountRow.mockReset();
});

describe("writeAuditLog: the correlation id", () => {
  it.each([
    ["a UUID", "0190a000-0000-7000-8000-000000000001"],
    ["32 hexadecimal characters", "4bf92f3577b34da6a3ce929d0e0e4736"],
  ])(
    "stores %s as it is, next to the channel and the client",
    async (_label, correlationId) => {
      await writeAuditLog({
        ...EVENT,
        channel: "MCP",
        credentialId: "client-1",
        correlationId,
      });

      expect(writtenData()).toMatchObject({
        organizationId: "org-a",
        userId: "user-basia",
        channel: "MCP",
        credentialId: "client-1",
        correlationId,
      });
    },
  );

  it("stores WEB and null for an event without a channel and an id", async () => {
    await writeAuditLog(EVENT);

    expect(writtenData()).toHaveProperty("channel", "WEB");
    expect(writtenData()).toHaveProperty("correlationId", null);
  });

  it.each([
    ["an empty text", ""],
    ["a NUL character", "0190a000\u0000"],
    ["a line break after a UUID", "0190a000-0000-7000-8000-000000000001\n"],
    ["a UUID with text after it", "0190a000-0000-7000-8000-000000000001-more"],
    ["33 hexadecimal characters", "4bf92f3577b34da6a3ce929d0e0e47361"],
    ["a text shaped like an API key", "gato_project_live_abc123"],
    ["markup", "<img src=x onerror=alert(1)>"],
  ])("stores null instead of %s and keeps the row", async (_label, value) => {
    await writeAuditLog({ ...EVENT, channel: "MCP", correlationId: value });

    expect(writtenData()).toMatchObject({
      organizationId: "org-a",
      action: "member.invited",
      channel: "MCP",
      correlationId: null,
    });
  });

  test.prop([fc.string({ unit: "binary", maxLength: 6000 })])(
    "writes one row with null for any text that is not an id",
    async (value) => {
      fc.pre(!/^[0-9a-f-]{32,36}$/i.test(value));
      createRow.mockReset();

      await writeAuditLog({ ...EVENT, correlationId: value });

      expect(writtenData()).toHaveProperty("correlationId", null);
    },
  );

  it("sends an account row no client and no correlation id, which its table does not have", async () => {
    await writeAuditLog({
      organizationId: null,
      subjectUserId: "user-basia",
      actorUserId: "user-basia",
      action: "account.profile_updated",
      channel: "MCP",
    });

    expect(createRow).not.toHaveBeenCalled();
    expect(createAccountRow).toHaveBeenCalledTimes(1);
    const { data } = createAccountRow.mock.calls[0][0];
    expect(data).toHaveProperty("channel", "MCP");
    expect(data).not.toHaveProperty("credentialId");
    expect(data).not.toHaveProperty("correlationId");
  });
});
