import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { JobOrigin, OrganizationJobContext } from "@/shared/lib/jobs";
import { ServiceRequestError } from "./request-target";

export type ServiceCaller =
  | OrgContext
  | OrganizationJobContext
  | (JobOrigin & { organizationId: string });

type ServiceActor = { type: "user"; userId: string } | { type: "system" };

export interface ServiceContext {
  v: 1;
  service: string;
  organizationId: string | null;
  reason?: string;
  actor: ServiceActor;
  serviceMode: boolean;
  impersonatedBy?: string | null;
}

function isOrgContext(caller: ServiceCaller): caller is OrgContext {
  const { userId }: { organizationId: string; userId?: string } = caller;
  return userId !== undefined;
}

function isBlank(id: string | undefined): boolean {
  return !id?.trim();
}

function userActor(userId: string): ServiceActor {
  if (isBlank(userId)) {
    throw new ServiceRequestError("A call on behalf of a user needs a user id");
  }

  return { type: "user", userId };
}

function jobActor(actorUserId: string | null): ServiceActor {
  return actorUserId === null ? { type: "system" } : userActor(actorUserId);
}

export function callerContext(
  service: string,
  caller: ServiceCaller,
): ServiceContext {
  if (isBlank(caller.organizationId)) {
    throw new ServiceRequestError(
      "A call on behalf of a caller needs an organizationId",
    );
  }

  const shared = {
    v: 1,
    service,
    organizationId: caller.organizationId,
    serviceMode: caller.serviceMode,
  } as const;

  if (isOrgContext(caller)) {
    return {
      ...shared,
      actor: userActor(caller.userId),
      impersonatedBy: caller.impersonatedBy,
    };
  }

  // WHY: a job does not record impersonation, so the key is left out instead of claiming that there was none.
  return { ...shared, actor: jobActor(caller.actorUserId) };
}

export function systemContext(service: string, reason: string): ServiceContext {
  if (reason.trim() === "") {
    throw new ServiceRequestError("A system call needs a reason");
  }

  return {
    v: 1,
    service,
    organizationId: null,
    reason,
    actor: { type: "system" },
    serviceMode: false,
  };
}

function orderedActor(actor: ServiceActor): ServiceActor {
  return actor.type === "user"
    ? { type: "user", userId: actor.userId }
    : { type: "system" };
}

export function encodeContext(context: ServiceContext): string {
  const ordered: ServiceContext = {
    v: context.v,
    service: context.service,
    organizationId: context.organizationId,
    reason: context.reason,
    actor: orderedActor(context.actor),
    serviceMode: context.serviceMode,
    impersonatedBy: context.impersonatedBy,
  };

  return Buffer.from(JSON.stringify(ordered)).toString("base64url");
}
