// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("@/server-registry.generated", () => ({ auditSinks: [] }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import type { OrgContext } from "@/shared/lib/auth/org-context";
import {
  runWithRequestPrincipal,
  type RequestPrincipal,
} from "@/shared/lib/auth/request-principal";
import { auditActor, trackAudit, type AuditEvent } from "../audit";

const PRINCIPAL: RequestPrincipal = {
  channel: "mcp",
  userId: "user-basia",
  organizationId: "org-a",
  accountRole: "user",
  credentialId: "client-1",
  scopes: ["mcp:read"],
  correlationId: "0190a000-0000-7000-8000-000000000001",
};

const CONTEXT: OrgContext = {
  userId: "user-basia",
  organizationId: "org-a",
  orgRole: "admin",
  memberRole: "admin",
  userRole: "user",
  serviceMode: false,
  impersonatedBy: null,
  timezone: "Europe/Warsaw",
};

const WEB_ACTOR = {
  organizationId: "org-a",
  actorUserId: "user-basia",
  serviceMode: false,
  impersonatedBy: null,
};

describe("auditActor under a request principal", () => {
  it("adds the MCP channel, the client and the correlation id", () => {
    expect(
      runWithRequestPrincipal(PRINCIPAL, () => auditActor(CONTEXT)),
    ).toStrictEqual({
      organizationId: "org-a",
      actorUserId: "user-basia",
      serviceMode: false,
      impersonatedBy: null,
      channel: "MCP",
      credentialId: "client-1",
      correlationId: "0190a000-0000-7000-8000-000000000001",
    });
  });

  it("takes them from the principal that is current", () => {
    const other: RequestPrincipal = {
      ...PRINCIPAL,
      credentialId: "client-7",
      correlationId: "0190a000-0000-7000-8000-000000000007",
    };

    expect(
      runWithRequestPrincipal(PRINCIPAL, () =>
        runWithRequestPrincipal(other, () => auditActor(CONTEXT)),
      ),
    ).toMatchObject({
      credentialId: "client-7",
      correlationId: "0190a000-0000-7000-8000-000000000007",
    });
  });

  it("reaches the audit sink through trackAudit", async () => {
    const delivered: AuditEvent[] = [];

    await runWithRequestPrincipal(PRINCIPAL, () =>
      trackAudit(
        {
          ...auditActor(CONTEXT),
          action: "organization.updated",
          entityType: "organization",
          entityId: "org-a",
        },
        [
          async (event) => {
            delivered.push(event);
          },
        ],
      ),
    );

    expect(delivered).toStrictEqual([
      {
        organizationId: "org-a",
        actorUserId: "user-basia",
        serviceMode: false,
        impersonatedBy: null,
        channel: "MCP",
        credentialId: "client-1",
        correlationId: "0190a000-0000-7000-8000-000000000001",
        action: "organization.updated",
        entityType: "organization",
        entityId: "org-a",
      },
    ]);
  });
});

describe("auditActor without a request principal", () => {
  it("has none of the three keys, not even as undefined", () => {
    expect(auditActor(CONTEXT)).toStrictEqual(WEB_ACTOR);
  });

  it("has none of them after a run of a principal ended", () => {
    runWithRequestPrincipal(PRINCIPAL, () => auditActor(CONTEXT));

    expect(auditActor(CONTEXT)).toStrictEqual(WEB_ACTOR);
  });
});
