// @vitest-environment node
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { userEvent } from "../define-events";
import { queuedScopeProblems } from "../queued-scope";

type Input = Parameters<typeof queuedScopeProblems>[0];

const JOBS = [
  {
    module: "audit-logs",
    value: {
      "audit-logs.prune": { scope: "organization" },
      "audit-logs.prune-dispatch": { scope: "system" },
    },
  },
] as const satisfies Input["jobs"];

function queued(id: string, job: string) {
  return { id, queued: { job, payload: () => ({}) } };
}

function problems(
  value: Record<string, unknown>,
  events: () => Input["events"] = () => [],
): string[] {
  return queuedScopeProblems({
    core: {
      "account.profile-updated": userEvent(z.object({ userId: z.string() })),
      "organizations.timezone-changed": z.object({ timezone: z.string() }),
    },
    events: events(),
    subscribers: [
      { module: "audit-logs", value },
    ] as unknown as Input["subscribers"],
    jobs: JOBS,
  });
}

describe("queuedScopeProblems", () => {
  it("reports a queued subscriber of a user event that names an organization job", () => {
    expect(
      problems({
        "account.profile-updated": queued("audit-logs.x", "audit-logs.prune"),
      }),
    ).toEqual([
      "queued subscriber audit-logs.x of user event account.profile-updated names organization job audit-logs.prune",
    ]);
  });

  it("accepts a queued subscriber of a user event that names a system job", () => {
    expect(
      problems({
        "account.profile-updated": queued(
          "audit-logs.x",
          "audit-logs.prune-dispatch",
        ),
      }),
    ).toEqual([]);
  });

  it("does not check an organization event that names a system job", () => {
    expect(
      problems({
        "organizations.timezone-changed": queued(
          "audit-logs.x",
          "audit-logs.prune-dispatch",
        ),
      }),
    ).toEqual([]);
  });

  it("accepts an organization event that names an organization job", () => {
    expect(
      problems({
        "organizations.timezone-changed": queued(
          "audit-logs.x",
          "audit-logs.prune",
        ),
      }),
    ).toEqual([]);
  });

  it("checks every subscriber of a list and skips the ones that run in the request", () => {
    expect(
      problems({
        "account.profile-updated": [
          { id: "audit-logs.plain", run: () => undefined },
          queued("audit-logs.good", "audit-logs.prune-dispatch"),
          queued("audit-logs.bad", "audit-logs.prune"),
        ],
      }),
    ).toEqual([
      "queued subscriber audit-logs.bad of user event account.profile-updated names organization job audit-logs.prune",
    ]);
  });

  it("checks a user event declared by a module", () => {
    expect(
      problems(
        { "crm.contact-linked": queued("audit-logs.x", "audit-logs.prune") },
        () => [
          {
            module: "crm",
            value: {
              "crm.contact-linked": userEvent(z.object({ userId: z.string() })),
            },
          },
        ],
      ),
    ).toEqual([
      "queued subscriber audit-logs.x of user event crm.contact-linked names organization job audit-logs.prune",
    ]);
  });

  it("ignores an event whose subscriber entry is undefined", () => {
    expect(problems({ "account.profile-updated": undefined })).toEqual([]);
  });
});
