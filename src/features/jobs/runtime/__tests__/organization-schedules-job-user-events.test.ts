// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const { state } = vi.hoisted(() => ({
  state: { subscribers: {} as Record<string, unknown> },
}));

vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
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

import { tickOrganizationSchedules } from "../organization-schedules-job";

const NOW = new Date("2026-12-21T10:00:00.000Z");

function queued(id: string) {
  return { id, queued: { job: "crm.sync-person", payload: () => ({}) } };
}

beforeEach(() => {
  state.subscribers = {};
});

describe("tickOrganizationSchedules with a queued subscriber of a user event", () => {
  it("runs when the subscriber names a system job", async () => {
    state.subscribers = { "account.profile-updated": queued("crm.person") };

    await expect(tickOrganizationSchedules(NOW)).resolves.toBeUndefined();
  });

  it("still refuses an organization event with a system job, and names only that subscriber", async () => {
    state.subscribers = {
      "account.profile-updated": queued("crm.person"),
      "organizations.timezone-changed": queued("crm.zone"),
    };

    await expect(tickOrganizationSchedules(NOW)).rejects.toThrow(
      /^- crm\.zone: a queued subscriber needs an organization job$/,
    );
  });
});
