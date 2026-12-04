// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  createJobRegistry,
  JobRegistryError,
  type JobMap,
  type ScheduleMap,
} from "@/shared/lib/jobs";
import { jobs, schedules } from "../jobs";
import { subscribers } from "../subscribers";

const issuedEntry = subscribers["invoices.issued"] as unknown as {
  id: string;
  queued: {
    job: string;
    payload: (event: unknown) => Record<string, unknown>;
  };
};

function registryWith(modules: { key: string; requires?: string[] }[]) {
  return createJobRegistry({
    jobs: [{ module: "invoices", value: jobs as unknown as JobMap }],
    schedules: [
      { module: "invoices", value: schedules as unknown as ScheduleMap },
    ],
    subscribers: [
      {
        module: "invoices",
        value: subscribers as unknown as Record<string, never>,
      },
    ],
    modules,
  });
}

describe("invoices queued subscriber", () => {
  it("is a queued subscriber with the id invoices.recalculate-issued on invoices.issued", () => {
    expect(issuedEntry.id).toBe("invoices.recalculate-issued");
    expect(issuedEntry.queued.job).toBe("invoices.recalculate");
  });

  it("maps the event payload to an invoiceId payload", () => {
    const payload = issuedEntry.queued.payload({
      name: "invoices.issued",
      organizationId: "org-a",
      actorUserId: "user-a",
      serviceMode: false,
      payload: { invoiceId: "inv-42" },
    });

    expect(payload).toEqual({ invoiceId: "inv-42" });
  });

  it("keeps the plain member-removed subscriber next to the queued one", () => {
    expect(Object.keys(subscribers).sort()).toEqual([
      "invoices.issued",
      "organizations.member-removed",
    ]);
  });

  it("passes the registry check when the module requires jobs", () => {
    expect(() =>
      registryWith([
        { key: "invoices", requires: ["uploads", "jobs"] },
        { key: "jobs" },
      ]),
    ).not.toThrow();
  });

  it("fails the registry check when the module does not require jobs", () => {
    expect(() =>
      registryWith([
        { key: "invoices", requires: ["uploads"] },
        { key: "jobs" },
      ]),
    ).toThrow(JobRegistryError);
  });
});
