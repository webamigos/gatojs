// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const { state } = vi.hoisted(() => ({
  state: { subscribers: {} as Record<string, unknown> },
}));

vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  modules: [{ key: "crm" }],
  moduleEvents: [],
  moduleJobs: [
    {
      module: "crm",
      value: {
        "crm.sync-person": {
          scope: "system",
          payload: z.object({}),
          run: () => undefined,
        },
      },
    },
  ],
  moduleSchedules: [],
  jobRuntimes: [],
  get moduleSubscribers() {
    return [{ module: "crm", value: state.subscribers }];
  },
}));

import { adminJobRegistry } from "../admin-registry";

function queued(id: string) {
  return { id, queued: { job: "crm.sync-person", payload: () => ({}) } };
}

beforeEach(() => {
  state.subscribers = {};
});

describe("adminJobRegistry with a queued subscriber of a user event", () => {
  it("builds when the subscriber names a system job", () => {
    state.subscribers = { "account.profile-updated": queued("crm.person") };

    expect(adminJobRegistry().jobNames).toEqual(["crm.sync-person"]);
  });

  it("still refuses an organization event with a system job, and names only that subscriber", () => {
    state.subscribers = {
      "account.profile-updated": queued("crm.person"),
      "organizations.timezone-changed": queued("crm.zone"),
    };

    expect(() => adminJobRegistry()).toThrow(
      /^- crm\.zone: a queued subscriber needs an organization job$/,
    );
  });
});
