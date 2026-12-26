import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import {
  defineExternalService,
  type ExternalService,
} from "@/shared/lib/external-services";
import type {
  OrganizationJobContext,
  SystemJobContext,
} from "@/shared/lib/jobs";

const PROCESS = {
  method: "POST",
  path: "/v1/process",
  idempotencyKey: "process-1",
  response: z.object({ id: z.string() }).transform(({ id }) => id.length),
} as const;
const OPTIONS = {
  event: z.string().transform((text) => text.length),
  onEvent: () => undefined,
};

const checkedByTheCompiler = [
  (service: ExternalService, job: OrganizationJobContext) => {
    void service.stream(job, PROCESS, OPTIONS);
    void service.stream(job, PROCESS, {
      event: OPTIONS.event,
      idleTimeoutMs: 1_000,
      onEvent: async (event) => {
        expectTypeOf(event).toEqualTypeOf<number>();
      },
    });
    expectTypeOf(service.stream(job, PROCESS, OPTIONS)).toEqualTypeOf<
      Promise<number>
    >();
    expectTypeOf(
      service.stream(job, { ...PROCESS, response: null }, OPTIONS),
    ).toEqualTypeOf<Promise<void>>();
  },

  (service: ExternalService, session: OrgContext, system: SystemJobContext) => {
    const origin = {
      organizationId: "o",
      actorUserId: null,
      serviceMode: false,
    };
    // @ts-expect-error a stream runs only in a job, not in a request
    void service.stream(session, PROCESS, OPTIONS);
    // @ts-expect-error a system job has no organization to act for
    void service.stream(system, PROCESS, OPTIONS);
    // @ts-expect-error an origin is not a running job
    void service.stream(origin, PROCESS, OPTIONS);
  },

  (service: ExternalService, job: OrganizationJobContext) => {
    const withoutKey = { ...PROCESS, idempotencyKey: null };
    const { method, path, response } = PROCESS;
    const missingKey = { method, path, response };
    const read = { ...missingKey, method: "GET" } as const;
    // @ts-expect-error a job repeats a stream, so it needs a key
    void service.stream(job, withoutKey, OPTIONS);
    // @ts-expect-error a stream says its key
    void service.stream(job, missingKey, OPTIONS);
    // @ts-expect-error a stream is a write
    void service.stream(job, read, OPTIONS);
  },
];

describe("the types of a stream", () => {
  it("belong to a method that every service has", () => {
    const service = defineExternalService({ id: "reports", env: () => null });

    expect(service.stream).toBeTypeOf("function");
    expect(checkedByTheCompiler).toHaveLength(3);
  });
});
