import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  createJobRegistry,
  JobRegistryError,
  type JobMap,
  type JobRegistryInput,
} from "@/shared/lib/jobs";
import type { ModuleEntry } from "@/shared/lib/modules/gato-config";

type SubscriberEntries = NonNullable<JobRegistryInput["subscribers"]>;

const REQUIRES_JOBS = [{ key: "invoices", requires: ["jobs"] }];

const INVOICE_JOBS = {
  module: "invoices",
  value: {
    "invoices.cleanup": {
      scope: "organization",
      payload: z.object({ uploadId: z.string() }),
      run: () => undefined,
    },
    "invoices.prune": {
      scope: "system",
      payload: z.object({ olderThanDays: z.number() }),
      run: () => undefined,
    },
  },
} as unknown as ModuleEntry<JobMap>;

function queued(job: string) {
  return { queued: { job, payload: () => ({}) } };
}

function subscribersOf(
  module: string,
  value: Record<string, unknown>,
): SubscriberEntries {
  return [{ module, value }] as unknown as SubscriberEntries;
}

function problemsOf(input: JobRegistryInput): readonly string[] {
  try {
    createJobRegistry(input);
  } catch (error) {
    expect(error).toBeInstanceOf(JobRegistryError);
    return (error as JobRegistryError).problems;
  }
  throw new Error("createJobRegistry did not throw");
}

function input(
  subscribers: SubscriberEntries,
  modules: JobRegistryInput["modules"] = REQUIRES_JOBS,
): JobRegistryInput {
  return { jobs: [INVOICE_JOBS], schedules: [], subscribers, modules };
}

describe("createJobRegistry: subskrybenci queued", () => {
  it("subskrybent joba organizacyjnego w module z requires jobs przechodzi", () => {
    expect(() =>
      createJobRegistry(
        input(
          subscribersOf("invoices", {
            "uploads.deleted": {
              id: "invoices.cleanup-upload",
              ...queued("invoices.cleanup"),
            },
          }),
        ),
      ),
    ).not.toThrow();
  });

  it("lista subskrybentów jednego zdarzenia jest sprawdzana element po elemencie", () => {
    expect(
      problemsOf(
        input(
          subscribersOf("invoices", {
            "uploads.deleted": [
              {
                id: "invoices.good",
                ...queued("invoices.cleanup"),
              },
              { id: "invoices.bad", ...queued("invoices.prune") },
            ],
          }),
        ),
      ),
    ).toEqual([
      "- invoices.bad: a queued subscriber needs an organization job",
    ]);
  });

  it("subskrybent joba systemowego zgłasza błąd", () => {
    expect(
      problemsOf(
        input(
          subscribersOf("invoices", {
            "uploads.deleted": {
              id: "invoices.prune-on-delete",
              ...queued("invoices.prune"),
            },
          }),
        ),
      ),
    ).toEqual([
      "- invoices.prune-on-delete: a queued subscriber needs an organization job",
    ]);
  });

  it("moduł bez requires zgłasza błąd", () => {
    expect(
      problemsOf(
        input(
          subscribersOf("invoices", {
            "uploads.deleted": {
              id: "invoices.cleanup-upload",
              ...queued("invoices.cleanup"),
            },
          }),
          [{ key: "invoices" }],
        ),
      ),
    ).toEqual(["- invoices.cleanup-upload: module invoices must require jobs"]);
  });

  it("moduł z requires innego modułu niż jobs zgłasza błąd", () => {
    expect(
      problemsOf(
        input(
          subscribersOf("invoices", {
            "uploads.deleted": {
              id: "invoices.cleanup-upload",
              ...queued("invoices.cleanup"),
            },
          }),
          [{ key: "invoices", requires: ["uploads"] }],
        ),
      ),
    ).toEqual(["- invoices.cleanup-upload: module invoices must require jobs"]);
  });

  it("moduł z requires zawierającym jobs obok innych przechodzi", () => {
    expect(() =>
      createJobRegistry(
        input(
          subscribersOf("invoices", {
            "uploads.deleted": {
              id: "invoices.cleanup-upload",
              ...queued("invoices.cleanup"),
            },
          }),
          [{ key: "invoices", requires: ["uploads", "jobs"] }],
        ),
      ),
    ).not.toThrow();
  });

  it("subskrybent organizations.deleted zgłasza błąd", () => {
    expect(
      problemsOf(
        input(
          subscribersOf("invoices", {
            "organizations.deleted": {
              id: "invoices.on-org-deleted",
              ...queued("invoices.cleanup"),
            },
          }),
        ),
      ),
    ).toEqual([
      "- invoices.on-org-deleted: organizations.deleted cannot have a queued subscriber",
    ]);
  });

  it("subskrybent organizations.deleted na liście zgłasza błąd tylko dla elementu queued", () => {
    expect(
      problemsOf(
        input(
          subscribersOf("invoices", {
            "organizations.deleted": [
              { id: "invoices.plain", run: () => undefined },
              { id: "invoices.queued", ...queued("invoices.cleanup") },
            ],
          }),
        ),
      ),
    ).toEqual([
      "- invoices.queued: organizations.deleted cannot have a queued subscriber",
    ]);
  });

  it("nieznany job zgłasza błąd z nazwą joba przy identyfikatorze subskrybenta", () => {
    const problems = problemsOf(
      input(
        subscribersOf("invoices", {
          "uploads.deleted": {
            id: "invoices.ghost-sub",
            ...queued("invoices.ghost"),
          },
        }),
      ),
    );

    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^- invoices\.ghost-sub: .*invoices\.ghost/);
  });

  it("kilka problemów jednego subskrybenta jest zgłaszanych razem", () => {
    expect(
      problemsOf(
        input(
          subscribersOf("invoices", {
            "organizations.deleted": {
              id: "invoices.everything-wrong",
              ...queued("invoices.prune"),
            },
          }),
          [{ key: "invoices" }],
        ),
      ),
    ).toEqual([
      "- invoices.everything-wrong: a queued subscriber needs an organization job",
      "- invoices.everything-wrong: module invoices must require jobs",
      "- invoices.everything-wrong: organizations.deleted cannot have a queued subscriber",
    ]);
  });

  it("zwykły subskrybent w module bez requires i na organizations.deleted jest ignorowany", () => {
    expect(() =>
      createJobRegistry(
        input(
          subscribersOf("invoices", {
            "organizations.deleted": {
              id: "invoices.plain-delete",
              run: () => undefined,
            },
            "uploads.deleted": {
              id: "invoices.plain-upload",
              run: () => undefined,
            },
          }),
          [{ key: "invoices" }],
        ),
      ),
    ).not.toThrow();
  });

  it("bez modules reguła requires jest pomijana, a pozostałe reguły działają", () => {
    expect(() =>
      createJobRegistry({
        jobs: [INVOICE_JOBS],
        schedules: [],
        subscribers: subscribersOf("invoices", {
          "uploads.deleted": {
            id: "invoices.cleanup-upload",
            ...queued("invoices.cleanup"),
          },
        }),
      }),
    ).not.toThrow();
    expect(
      problemsOf({
        jobs: [INVOICE_JOBS],
        schedules: [],
        subscribers: subscribersOf("invoices", {
          "uploads.deleted": {
            id: "invoices.prune-on-delete",
            ...queued("invoices.prune"),
          },
        }),
      }),
    ).toEqual([
      "- invoices.prune-on-delete: a queued subscriber needs an organization job",
    ]);
  });

  it("moduł subskrybenta nieobecny w modules zgłasza błąd requires", () => {
    expect(
      problemsOf(
        input(
          subscribersOf("invoices", {
            "uploads.deleted": {
              id: "invoices.cleanup-upload",
              ...queued("invoices.cleanup"),
            },
          }),
          [{ key: "other", requires: ["jobs"] }],
        ),
      ),
    ).toEqual(["- invoices.cleanup-upload: module invoices must require jobs"]);
  });

  it("wpis undefined dla zdarzenia nie zgłasza problemów", () => {
    expect(() =>
      createJobRegistry(
        input(
          subscribersOf("invoices", {
            "uploads.deleted": undefined,
            "uploads.moved": {
              id: "invoices.cleanup-moved",
              ...queued("invoices.cleanup"),
            },
          }),
        ),
      ),
    ).not.toThrow();
  });

  it("rejestr bez subskrybentów działa jak dotychczas", () => {
    expect(() =>
      createJobRegistry({ jobs: [INVOICE_JOBS], schedules: [] }),
    ).not.toThrow();
  });
});
