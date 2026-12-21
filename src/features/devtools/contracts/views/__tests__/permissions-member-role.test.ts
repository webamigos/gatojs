import { describe, expect, it } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { permissionRow } from "../permissions";

const permissionEntry = (data: Record<string, unknown>): DevtoolsEntry => ({
  seq: 1,
  at: "2026-12-11T10:00:00.000Z",
  session: "s1",
  requestId: null,
  page: "/files",
  kind: "permission",
  module: "uploads",
  durationMs: null,
  data: {
    source: "can",
    key: "uploads.delete-others",
    userRole: "user",
    orgRole: "member",
    allowed: true,
    reason: "role-grant",
    ...data,
  },
});

describe("permissionRow member role", () => {
  it("carries the member role of a role-grant check", () => {
    expect(
      permissionRow(permissionEntry({ memberRole: "accountant" })),
    ).toEqual({
      title: "uploads.delete-others",
      badge: "allowed",
      subtitle: "can",
      reason: "role-grant",
      memberRole: "accountant",
    });
  });

  it("gives memberRole null when the check recorded none", () => {
    expect(
      permissionRow(permissionEntry({ memberRole: null })).memberRole,
    ).toBeNull();
  });

  it("gives memberRole null for an entry recorded before the field existed", () => {
    expect(permissionRow(permissionEntry({})).memberRole).toBeNull();
  });

  it("gives memberRole null when the recorded value is not a string", () => {
    expect(
      permissionRow(permissionEntry({ memberRole: 42 })).memberRole,
    ).toBeNull();
  });
});
