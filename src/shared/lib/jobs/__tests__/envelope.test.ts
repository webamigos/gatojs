import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { JobPayloadSchema, JobScope } from "../define-jobs";
import {
  buildEnvelope,
  envelopeSchema,
  JobPayloadMismatchError,
  parseEnvelope,
} from "../envelope";

const INVOICE_PAYLOAD: JobPayloadSchema = z.object({ invoiceId: z.string() });

const organizationJob = {
  name: "x.y",
  definition: { scope: "organization" as JobScope, payload: INVOICE_PAYLOAD },
};

const systemJob = {
  name: "x.y",
  definition: { scope: "system" as JobScope, payload: INVOICE_PAYLOAD },
};

function validEnvelope(overrides: Record<string, unknown> = {}) {
  return {
    v: 1,
    organizationId: "org-a",
    actorUserId: "u1",
    serviceMode: false,
    cause: null,
    trace: null,
    failedReportedAt: null,
    payload: { invoiceId: "i1" },
    ...overrides,
  };
}

function mismatch(fn: () => unknown): Error {
  let caught: unknown;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(JobPayloadMismatchError);
  const error = caught as Error;
  expect(error.name).toBe("JobPayloadMismatchError");
  return error;
}

describe("buildEnvelope", () => {
  it("pochodzenie organizacji bez trace i cause daje kopertę v1 z failedReportedAt null", () => {
    expect(
      buildEnvelope(
        { organizationId: "org-a", actorUserId: "u1", serviceMode: false },
        { invoiceId: "i1" },
        { trace: null, cause: null },
      ),
    ).toStrictEqual({
      v: 1,
      organizationId: "org-a",
      actorUserId: "u1",
      serviceMode: false,
      cause: null,
      trace: null,
      failedReportedAt: null,
      payload: { invoiceId: "i1" },
    });
  });

  it("pochodzenie systemowe nie kopiuje reason, przenosi trace i cause", () => {
    expect(
      buildEnvelope(
        {
          organizationId: null,
          actorUserId: "admin-1",
          serviceMode: true,
          reason: "nightly",
        },
        { olderThanDays: 30 },
        {
          trace: {
            traceparent:
              "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01",
            tracestate: "a=1",
          },
          cause: "jobs.failed",
        },
      ),
    ).toStrictEqual({
      v: 1,
      organizationId: null,
      actorUserId: "admin-1",
      serviceMode: true,
      cause: "jobs.failed",
      trace: {
        traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01",
        tracestate: "a=1",
      },
      failedReportedAt: null,
      payload: { olderThanDays: 30 },
    });
  });

  it("trace nie trafia do payloadu", () => {
    const envelope = buildEnvelope(
      { organizationId: "org-a", actorUserId: null, serviceMode: false },
      { invoiceId: "i1" },
      {
        trace: {
          traceparent:
            "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01",
        },
        cause: null,
      },
    );

    expect(envelope.payload).toStrictEqual({ invoiceId: "i1" });
  });

  it("zbudowana koperta przechodzi envelopeSchema", () => {
    const envelope = buildEnvelope(
      { organizationId: "org-a", actorUserId: "u1", serviceMode: false },
      { invoiceId: "i1" },
      { trace: null, cause: null },
    );

    expect(envelopeSchema.safeParse(envelope).success).toBe(true);
  });
});

describe("envelopeSchema", () => {
  it("przyjmuje poprawną kopertę z trace bez tracestate i z datą zgłoszenia", () => {
    expect(
      envelopeSchema.safeParse(
        validEnvelope({
          trace: {
            traceparent:
              "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01",
          },
          failedReportedAt: "2026-11-28T10:00:00.000Z",
          cause: "jobs.failed",
        }),
      ).success,
    ).toBe(true);
  });

  it("odrzuca nieznany klucz najwyższego poziomu", () => {
    expect(
      envelopeSchema.safeParse(validEnvelope({ extra: true })).success,
    ).toBe(false);
  });

  it("odrzuca v 2", () => {
    expect(envelopeSchema.safeParse(validEnvelope({ v: 2 })).success).toBe(
      false,
    );
  });

  it("odrzuca kopertę bez v", () => {
    expect(
      envelopeSchema.safeParse({
        organizationId: "org-a",
        actorUserId: "u1",
        serviceMode: false,
        cause: null,
        trace: null,
        failedReportedAt: null,
        payload: { invoiceId: "i1" },
      }).success,
    ).toBe(false);
  });

  it("odrzuca nieznany klucz w trace", () => {
    expect(
      envelopeSchema.safeParse(
        validEnvelope({
          trace: {
            traceparent:
              "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01",
            baggage: "x",
          },
        }),
      ).success,
    ).toBe(false);
  });

  it("odrzuca cause inny niż jobs.failed", () => {
    expect(
      envelopeSchema.safeParse(validEnvelope({ cause: "events.other" }))
        .success,
    ).toBe(false);
  });

  it("odrzuca payload, który nie jest obiektem", () => {
    expect(
      envelopeSchema.safeParse(validEnvelope({ payload: "i1" })).success,
    ).toBe(false);
  });

  it("odrzuca serviceMode jako tekst", () => {
    expect(
      envelopeSchema.safeParse(validEnvelope({ serviceMode: "false" })).success,
    ).toBe(false);
  });
});

describe("parseEnvelope", () => {
  it("poprawna koperta joba organizacji zwraca kopertę i payload", () => {
    const result = parseEnvelope(organizationJob, validEnvelope());

    expect(result.payload).toStrictEqual({ invoiceId: "i1" });
    expect(result.envelope.organizationId).toBe("org-a");
    expect(result.envelope.actorUserId).toBe("u1");
    expect(result.envelope.serviceMode).toBe(false);
    expect(result.envelope.v).toBe(1);
  });

  it("klucz usuwany przez schemat joba znika z payloadu", () => {
    const result = parseEnvelope(
      organizationJob,
      validEnvelope({ payload: { invoiceId: "i1", organizationId: "org-b" } }),
    );

    expect(result.payload).toStrictEqual({ invoiceId: "i1" });
  });

  it("koperta v 2 daje JobPayloadMismatchError z komunikatem payload does not match x.y v1", () => {
    const error = mismatch(() =>
      parseEnvelope(organizationJob, validEnvelope({ v: 2 })),
    );

    expect(error.message).toBe("payload does not match x.y v1");
  });

  it("dodatkowy klucz najwyższego poziomu daje ten sam błąd", () => {
    const error = mismatch(() =>
      parseEnvelope(organizationJob, validEnvelope({ organization: "org-b" })),
    );

    expect(error.message).toBe("payload does not match x.y v1");
  });

  it("komunikat używa nazwy joba", () => {
    const error = mismatch(() =>
      parseEnvelope(
        { ...organizationJob, name: "invoices.render-pdf" },
        validEnvelope({ v: 2 }),
      ),
    );

    expect(error.message).toBe("payload does not match invoices.render-pdf v1");
  });

  it("payload niezgodny ze schematem daje błąd bez wartości payloadu w komunikacie", () => {
    const error = mismatch(() =>
      parseEnvelope(
        organizationJob,
        validEnvelope({ payload: { invoiceId: 987654321 } }),
      ),
    );

    expect(error.message).toBe("payload does not match x.y v1");
    expect(error.message).not.toContain("987654321");
  });

  it("payload bez wymaganego klucza daje błąd", () => {
    mismatch(() =>
      parseEnvelope(organizationJob, validEnvelope({ payload: {} })),
    );
  });

  it("job organizacji z organizationId null daje błąd", () => {
    const error = mismatch(() =>
      parseEnvelope(organizationJob, validEnvelope({ organizationId: null })),
    );

    expect(error.message).toBe("payload does not match x.y v1");
  });

  it("job systemowy z organizationId tekstowym daje błąd", () => {
    mismatch(() => parseEnvelope(systemJob, validEnvelope()));
  });

  it("job systemowy z organizationId null przechodzi", () => {
    const result = parseEnvelope(
      systemJob,
      validEnvelope({ organizationId: null }),
    );

    expect(result.envelope.organizationId).toBeNull();
    expect(result.payload).toStrictEqual({ invoiceId: "i1" });
  });

  it("dane, które nie są obiektem, dają błąd", () => {
    mismatch(() => parseEnvelope(organizationJob, null));
    mismatch(() => parseEnvelope(organizationJob, "envelope"));
    mismatch(() => parseEnvelope(organizationJob, { invoiceId: "i1" }));
  });

  test.prop([
    fc.string({ minLength: 1 }),
    fc.option(fc.string(), { nil: null }),
    fc.boolean(),
    fc.string(),
    fc.constantFrom("jobs.failed" as const, null),
  ])(
    "koperta zbudowana i przepuszczona przez JSON wraca z tym samym pochodzeniem i payloadem",
    (organizationId, actorUserId, serviceMode, invoiceId, cause) => {
      const built = buildEnvelope(
        { organizationId, actorUserId, serviceMode, reason: "ignored" },
        { invoiceId },
        { trace: null, cause },
      );

      const result = parseEnvelope(
        organizationJob,
        JSON.parse(JSON.stringify(built)),
      );

      expect(result.payload).toStrictEqual({ invoiceId });
      expect(result.envelope.organizationId).toBe(organizationId);
      expect(result.envelope.actorUserId).toBe(actorUserId);
      expect(result.envelope.serviceMode).toBe(serviceMode);
      expect(result.envelope.cause).toBe(cause);
      expect(result.envelope.failedReportedAt).toBeNull();
    },
  );
});
