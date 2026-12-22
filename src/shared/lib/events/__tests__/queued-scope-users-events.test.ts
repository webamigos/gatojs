// @vitest-environment node
import { describe, expect, it } from "vitest";
import { moduleEvents } from "@/server-registry.generated";
import { coreEvents } from "../core-events";
import { queuedScopeProblems } from "../queued-scope";

type Input = Parameters<typeof queuedScopeProblems>[0];

function problemsOf(event: string, job: string): string[] {
  return queuedScopeProblems({
    core: coreEvents,
    events: moduleEvents,
    subscribers: [
      {
        module: "crm",
        value: {
          [event]: { id: "crm.sync", queued: { job, payload: () => ({}) } },
        },
      },
    ] as unknown as Input["subscribers"],
    jobs: [
      {
        module: "crm",
        value: {
          "crm.sync-organization": { scope: "organization" },
          "crm.sync-system": { scope: "system" },
        },
      },
    ],
  });
}

describe("a project's queued subscriber of an admin users.* event", () => {
  it.each([
    [
      "users.banned",
      "queued subscriber crm.sync of user event users.banned names organization job crm.sync-organization",
    ],
    [
      "users.unbanned",
      "queued subscriber crm.sync of user event users.unbanned names organization job crm.sync-organization",
    ],
    [
      "users.removed",
      "queued subscriber crm.sync of user event users.removed names organization job crm.sync-organization",
    ],
    [
      "users.sessions-revoked",
      "queued subscriber crm.sync of user event users.sessions-revoked names organization job crm.sync-organization",
    ],
    [
      "users.password-reset-sent",
      "queued subscriber crm.sync of user event users.password-reset-sent names organization job crm.sync-organization",
    ],
  ])("%s with an organization job is reported", (event, problem) => {
    expect(problemsOf(event, "crm.sync-organization")).toEqual([problem]);
  });

  it("users.banned with a system job is accepted", () => {
    expect(problemsOf("users.banned", "crm.sync-system")).toEqual([]);
  });
});
