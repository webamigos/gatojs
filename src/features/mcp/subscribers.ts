import { trackAudit } from "@/shared/lib/audit";
import { emitEvent } from "@/shared/lib/events/emit-event";
import {
  defineSubscribers,
  type AnyDomainEvent,
  type DomainEvent,
  type EventPayload,
} from "@/shared/lib/events/define-events";
import { runForOrganization } from "@/shared/lib/tenant-scope";
import type { GrantScope } from "./contracts/grant.types";
import { deleteGrants } from "./services/delete-grants";

type EndReason = EventPayload<"mcp.disconnected">["reason"];

async function endGrants(
  { actorUserId, serviceMode, impersonatedBy }: AnyDomainEvent,
  scope: GrantScope,
  reason: EndReason,
): Promise<void> {
  const deleted = await deleteGrants(scope);
  for (const { userId, clientId, organizationId } of deleted) {
    await runForOrganization(
      organizationId,
      "mcp: a disconnected app belongs to the organization of its grant",
      () =>
        emitEvent(
          { organizationId, actorUserId, serviceMode, impersonatedBy },
          "mcp.disconnected",
          { userId, clientId, reason },
        ),
    );
  }
}

function auditOrigin({
  organizationId,
  actorUserId,
  serviceMode,
  impersonatedBy,
}: DomainEvent) {
  return { organizationId, actorUserId, serviceMode, impersonatedBy };
}

export const subscribers = defineSubscribers({
  "organizations.member-removed": {
    id: "mcp.end-grants-of-removed-member",
    runsWhileModuleDisabled: true,
    run: (event) =>
      endGrants(
        event,
        {
          userId: event.payload.userId,
          organizationId: event.organizationId,
        },
        "member-removed",
      ),
  },
  "organizations.deleted": {
    id: "mcp.end-grants-of-deleted-organization",
    runsWhileModuleDisabled: true,
    // WHY: the organization is gone, so an audit row or an event for it could not be stored.
    run: async ({ organizationId }) => {
      await deleteGrants({ organizationId });
    },
  },
  "account.password-changed": {
    id: "mcp.end-grants-after-password-change",
    runsWhileModuleDisabled: true,
    // WHY: a change with the old password ends them too. It proves who is here now, not who
    // connected an app earlier, perhaps with a stolen password.
    run: (event) =>
      endGrants(event, { userId: event.payload.userId }, "credentials-changed"),
  },
  "account.two-factor-enabled": {
    id: "mcp.end-grants-after-two-factor-enabled",
    runsWhileModuleDisabled: true,
    run: (event) =>
      endGrants(event, { userId: event.payload.userId }, "credentials-changed"),
  },
  "users.two-factor-reset": {
    id: "mcp.end-grants-after-two-factor-reset",
    runsWhileModuleDisabled: true,
    run: (event) =>
      endGrants(event, { userId: event.payload.userId }, "credentials-changed"),
  },
  "users.banned": {
    id: "mcp.end-grants-of-suspended-user",
    runsWhileModuleDisabled: true,
    run: (event) =>
      endGrants(event, { userId: event.payload.userId }, "credentials-changed"),
  },
  "users.sessions-revoked": {
    id: "mcp.end-grants-after-sessions-revoked",
    runsWhileModuleDisabled: true,
    run: (event) =>
      endGrants(event, { userId: event.payload.userId }, "credentials-changed"),
  },
  "account.sessions-revoked": {
    id: "mcp.end-grants-after-own-sessions-revoked",
    runsWhileModuleDisabled: true,
    run: (event) =>
      endGrants(event, { userId: event.payload.userId }, "credentials-changed"),
  },
  "mcp.connected": {
    id: "mcp.audit-connected",
    run: async (event) => {
      const { userId, clientId, clientName, scopes } = event.payload;
      await trackAudit({
        ...auditOrigin(event),
        action: "mcp.connected",
        entityType: "mcp_connection",
        entityId: clientId,
        newData: { userId, clientName, scopes },
      });
    },
  },
  "mcp.disconnected": {
    id: "mcp.audit-disconnected",
    run: async (event) => {
      const { userId, clientId, clientName, reason } = event.payload;
      await trackAudit({
        ...auditOrigin(event),
        action: "mcp.disconnected",
        entityType: "mcp_connection",
        entityId: clientId,
        oldData: { userId, clientName, reason },
      });
    },
  },
});
