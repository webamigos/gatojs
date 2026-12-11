import { describe, expect, it } from "vitest";
import type {
  DevtoolsEntry,
  PermissionEntryData,
} from "@/shared/lib/devtools/kinds";
import { permissionRow } from "../permissions";

const permissionEntry = (
  overrides: Partial<PermissionEntryData>,
): DevtoolsEntry => ({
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
    allowed: false,
    reason: "default-roles",
    ...overrides,
  },
});

describe("permissionRow", () => {
  it("renders a refused check as denied with its reason code", () => {
    expect(permissionRow(permissionEntry({}))).toMatchObject({
      title: "uploads.delete-others",
      badge: "denied",
      reason: "default-roles",
    });
  });

  it("renders a granted check as allowed", () => {
    expect(
      permissionRow(permissionEntry({ allowed: true, reason: "global-admin" })),
    ).toMatchObject({
      title: "uploads.delete-others",
      badge: "allowed",
      reason: "global-admin",
    });
  });
});
