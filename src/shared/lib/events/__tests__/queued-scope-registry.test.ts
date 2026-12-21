// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  moduleEvents,
  moduleJobs,
  moduleSubscribers,
} from "@/server-registry.generated";
import { coreEvents } from "../core-events";
import { queuedScopeProblems } from "../queued-scope";

describe("queued subscribers of the generated registry", () => {
  it("no queued subscriber of a user event names an organization job", () => {
    expect(
      queuedScopeProblems({
        core: coreEvents,
        events: moduleEvents,
        subscribers: moduleSubscribers,
        jobs: moduleJobs,
      }),
    ).toEqual([]);
  });
});
