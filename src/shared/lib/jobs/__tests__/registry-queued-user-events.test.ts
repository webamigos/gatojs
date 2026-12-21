import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  createJobRegistry,
  JobRegistryError,
  type JobMap,
  type JobRegistryInput,
} from "@/shared/lib/jobs";
import type { ModuleEntry } from "@/shared/lib/modules/gato-config";

const CRM_JOBS = {
  module: "crm",
  value: {
    "crm.sync-organization": {
      scope: "organization",
      payload: z.object({ contactId: z.string() }),
      run: () => undefined,
    },
    "crm.sync-person": {
      scope: "system",
      payload: z.object({ subject: z.string() }),
      run: () => undefined,
    },
  },
} as unknown as ModuleEntry<JobMap>;

const SCOPES: Record<string, "organization" | "user"> = {
  "account.profile-updated": "user",
  "organizations.timezone-changed": "organization",
};

const eventScope = (event: string) => SCOPES[event];

function queued(id: string, job: string) {
  return { id, queued: { job, payload: () => ({}) } };
}

function problemsOf(
  value: Record<string, unknown>,
  overrides: Partial<JobRegistryInput> = { eventScope },
): readonly string[] {
  try {
    createJobRegistry({
      jobs: [CRM_JOBS],
      schedules: [],
      subscribers: [
        { module: "crm", value },
      ] as unknown as JobRegistryInput["subscribers"],
      modules: [{ key: "crm", requires: ["jobs"] }],
      ...overrides,
    });
  } catch (error) {
    expect(error).toBeInstanceOf(JobRegistryError);
    return (error as JobRegistryError).problems;
  }
  return [];
}

describe("createJobRegistry: queued subscribers of user events", () => {
  it("a user event with a system job has no problem", () => {
    expect(
      problemsOf({
        "account.profile-updated": queued("crm.person", "crm.sync-person"),
      }),
    ).toEqual([]);
  });

  it("a user event with an organization job needs a system job", () => {
    expect(
      problemsOf({
        "account.profile-updated": queued(
          "crm.person",
          "crm.sync-organization",
        ),
      }),
    ).toEqual([
      "- crm.person: a queued subscriber of a user event needs a system job",
    ]);
  });

  it("every subscriber in the list of one user event is checked", () => {
    expect(
      problemsOf({
        "account.profile-updated": [
          queued("crm.good", "crm.sync-person"),
          queued("crm.bad", "crm.sync-organization"),
        ],
      }),
    ).toEqual([
      "- crm.bad: a queued subscriber of a user event needs a system job",
    ]);
  });

  it("a user and an organization event side by side pass, each with the job of its own scope", () => {
    expect(
      problemsOf({
        "account.profile-updated": queued("crm.person", "crm.sync-person"),
        "organizations.timezone-changed": queued(
          "crm.zone",
          "crm.sync-organization",
        ),
      }),
    ).toEqual([]);
  });

  it("a user and an organization event side by side fail, each with its own message, when their jobs are swapped", () => {
    expect(
      problemsOf({
        "account.profile-updated": queued(
          "crm.person",
          "crm.sync-organization",
        ),
        "organizations.timezone-changed": queued("crm.zone", "crm.sync-person"),
      }),
    ).toEqual([
      "- crm.person: a queued subscriber of a user event needs a system job",
      "- crm.zone: a queued subscriber needs an organization job",
    ]);
  });

  it("an unknown job of a user event is reported alone, without a scope problem", () => {
    expect(
      problemsOf({
        "account.profile-updated": queued("crm.person", "crm.ghost"),
      }),
    ).toEqual(["- crm.person: unknown job crm.ghost"]);
  });

  it("a user event still needs its module to require jobs", () => {
    expect(
      problemsOf(
        {
          "account.profile-updated": queued("crm.person", "crm.sync-person"),
        },
        { eventScope, modules: [{ key: "crm" }] },
      ),
    ).toEqual(["- crm.person: module crm must require jobs"]);
  });
});

describe("createJobRegistry: the organization job rule stays for every other event", () => {
  it("an organization event with a system job keeps today's message", () => {
    expect(
      problemsOf({
        "organizations.timezone-changed": queued("crm.zone", "crm.sync-person"),
      }),
    ).toEqual(["- crm.zone: a queued subscriber needs an organization job"]);
  });

  it("an event of unknown scope with a system job keeps today's message", () => {
    expect(
      problemsOf({ "other.happened": queued("crm.other", "crm.sync-person") }),
    ).toEqual(["- crm.other: a queued subscriber needs an organization job"]);
  });

  it("an event of unknown scope with an organization job has no problem", () => {
    expect(
      problemsOf({
        "other.happened": queued("crm.other", "crm.sync-organization"),
      }),
    ).toEqual([]);
  });

  it("without eventScope a system job keeps today's message, whatever the event", () => {
    expect(
      problemsOf(
        {
          "account.profile-updated": queued("crm.person", "crm.sync-person"),
        },
        {},
      ),
    ).toEqual(["- crm.person: a queued subscriber needs an organization job"]);
  });
});
