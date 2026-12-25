import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";
import type {
  ExternalService,
  ExternalServiceDefinition,
  ServiceCaller,
  ServiceRequest,
  ServiceResponse,
} from "@/shared/lib/external-services";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type {
  OrganizationJobContext,
  SystemJobContext,
} from "@/shared/lib/jobs";

const REPORT = z.object({ id: z.string() });
const LIST = { method: "GET", path: "/v1/reports", response: REPORT } as const;
const ORIGIN = { actorUserId: null, serviceMode: false };

const checkedByTheCompiler = [
  (service: ExternalService, caller: ServiceCaller) => {
    void service.call(caller, LIST);
    void service.call({ ...ORIGIN, organizationId: "org-1" }, LIST);
    void service.call(caller, {
      method: "POST",
      path: "/v1/reports",
      body: { title: "x" },
      idempotencyKey: null,
      response: null,
    });
    void service.callAsSystem("nightly cleanup", {
      method: "DELETE",
      path: "/v1/reports",
      idempotencyKey: "cleanup-1",
      response: null,
    });
  },

  (service: ExternalService) => {
    // @ts-expect-error a call needs a caller
    void service.call({ method: "GET", path: "/v1/x", response: REPORT });
    // @ts-expect-error a system call needs a reason
    void service.callAsSystem({ method: "GET", path: "/v1/x", response: null });
  },

  (service: ExternalService, system: SystemJobContext) => {
    const noOrganization = { ...ORIGIN, organizationId: null };
    // @ts-expect-error a system job has no organization to act for
    void service.call(system, LIST);
    // @ts-expect-error an origin without an organization is not a caller
    void service.call(noOrganization, LIST);
  },

  (service: ExternalService, caller: ServiceCaller) => {
    // @ts-expect-error a POST must decide about its idempotency key
    void service.call(caller, { method: "POST", path: "/x", response: null });
    // @ts-expect-error a PUT must decide about its idempotency key
    void service.call(caller, { method: "PUT", path: "/x", response: null });
    // @ts-expect-error a PATCH must decide about its idempotency key
    void service.call(caller, { method: "PATCH", path: "/x", response: null });
    // @ts-expect-error a DELETE must decide about its idempotency key
    void service.call(caller, { method: "DELETE", path: "/x", response: null });
  },

  (service: ExternalService, caller: ServiceCaller) => {
    // @ts-expect-error a GET has no body
    void service.call(caller, { ...LIST, body: { title: "x" } });
    // @ts-expect-error a GET has no idempotency key
    void service.call(caller, { ...LIST, idempotencyKey: "key-1" });
    // @ts-expect-error a call says what it expects, or null
    void service.call(caller, { method: "GET", path: "/v1/x" });
  },
];

describe("the types of a service call", () => {
  it("refuse a call without a caller, a key decision or a response", () => {
    expect(checkedByTheCompiler).toHaveLength(5);
  });

  it("give the output of the response schema, or void for null", () => {
    expectTypeOf<ServiceResponse<typeof REPORT>>().toEqualTypeOf<{
      id: string;
    }>();
    expectTypeOf<
      ServiceResponse<z.ZodType<number, string>>
    >().toEqualTypeOf<number>();
    expectTypeOf<ServiceResponse<null>>().toEqualTypeOf<void>();
  });

  it("accept a session, an organization job and an origin as the caller", () => {
    expectTypeOf<OrgContext>().toExtend<ServiceCaller>();
    expectTypeOf<OrganizationJobContext>().toExtend<ServiceCaller>();
    expectTypeOf<{
      organizationId: string;
      actorUserId: string | null;
      serviceMode: boolean;
    }>().toExtend<ServiceCaller>();
  });

  it("offer no option that changes the network policy", () => {
    expectTypeOf<keyof ExternalServiceDefinition>().toEqualTypeOf<
      | "id"
      | "env"
      | "timeoutMs"
      | "attemptTimeoutMs"
      | "streamTimeoutMs"
      | "maxResponseBytes"
    >();
    expectTypeOf<
      Extract<ServiceRequest<null>, { method: "GET" }>["method"]
    >().toEqualTypeOf<"GET">();
  });
});
