import "server-only";
import type { ExternalServiceEnv } from "@gatojs/env";
import type { z } from "zod";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import { currentOrganizationScope } from "@/shared/lib/tenant-scope/organization-scope";
import { currentRequestOrganization } from "@/shared/lib/tenant-scope/request-organization";
import { assertServiceLimits, type ServiceLimits } from "./call-limits";
import {
  callerContext,
  systemContext,
  type ServiceCaller,
} from "./caller-context";
import { ServiceRequestError } from "./request-target";
import { callService } from "./service-call";
import type {
  ServiceRequest,
  ServiceResponse,
  StreamOptions,
  StreamRequest,
} from "./service-request";
import { streamService } from "./service-stream";

const SERVICE_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

export interface ExternalServiceDefinition extends ServiceLimits {
  id: string;
  env: () => ExternalServiceEnv | null;
}

export interface ExternalService {
  readonly id: string;
  call<R extends z.ZodType | null>(
    caller: ServiceCaller,
    request: ServiceRequest<R>,
  ): Promise<ServiceResponse<R>>;
  callAsSystem<R extends z.ZodType | null>(
    reason: string,
    request: ServiceRequest<R>,
  ): Promise<ServiceResponse<R>>;
  stream<R extends z.ZodType | null, E extends z.ZodType>(
    context: OrganizationJobContext,
    request: StreamRequest<R>,
    options: StreamOptions<E>,
  ): Promise<ServiceResponse<R>>;
}

function assertValidId(id: string): void {
  if (!SERVICE_ID.test(id)) {
    throw new ServiceRequestError(
      "A service id must be lowercase words joined by dashes",
    );
  }
}

function assertCallerFitsScope({ organizationId }: ServiceCaller): void {
  const jobOrganizationId = currentOrganizationScope();
  const expectedId = jobOrganizationId ?? currentRequestOrganization();

  if (expectedId !== undefined && organizationId !== expectedId) {
    const scope =
      jobOrganizationId === undefined ? "the request" : "the running job";
    throw new ServiceRequestError(
      `caller belongs to another organization than ${scope}`,
    );
  }
}

function assertNoOrganizationJob(): void {
  if (currentOrganizationScope() !== undefined) {
    throw new ServiceRequestError(
      "a job of an organization cannot call a service as the system",
    );
  }
}

function assertRunningJob({
  jobId,
}: Partial<Pick<OrganizationJobContext, "jobId">>): void {
  if (jobId === undefined) {
    throw new ServiceRequestError("a stream needs the context of a job");
  }
}

function assertStreamKey({
  idempotencyKey,
}: ServiceRequest<z.ZodType | null>): void {
  if (typeof idempotencyKey !== "string") {
    throw new ServiceRequestError("a stream needs an idempotencyKey");
  }
}

function firstAbortOf(
  caller: ServiceCaller,
  requestSignal: AbortSignal | undefined,
): AbortSignal | undefined {
  const jobSignal = "signal" in caller ? caller.signal : undefined;
  return jobSignal !== undefined && requestSignal !== undefined
    ? AbortSignal.any([jobSignal, requestSignal])
    : (jobSignal ?? requestSignal);
}

export function defineExternalService(
  definition: ExternalServiceDefinition,
): ExternalService {
  const { id } = definition;
  assertValidId(id);
  assertServiceLimits(definition);

  return {
    id,
    async call(caller, request) {
      assertCallerFitsScope(caller);

      return callService({
        definition,
        context: callerContext(id, caller),
        request,
        signal: firstAbortOf(caller, request.signal),
      });
    },
    async callAsSystem(reason, request) {
      assertNoOrganizationJob();

      return callService({
        definition,
        context: systemContext(id, reason),
        request,
        signal: request.signal,
      });
    },
    async stream(context, request, options) {
      assertRunningJob(context);
      assertCallerFitsScope(context);
      assertStreamKey(request);

      return streamService(
        {
          definition,
          context: callerContext(id, context),
          request,
          signal: AbortSignal.any([
            context.signal,
            ...(request.signal === undefined ? [] : [request.signal]),
          ]),
        },
        options,
      );
    },
  };
}
