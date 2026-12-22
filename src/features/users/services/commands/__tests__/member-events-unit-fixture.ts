import { vi } from "vitest";
import { z } from "zod";

export const memberTrace = {
  timeline: [] as string[],
  events: [] as unknown[],
  enqueue: vi.fn(),
  reset(): void {
    memberTrace.timeline.length = 0;
    memberTrace.events.length = 0;
    memberTrace.enqueue.mockReset();
    memberTrace.enqueue.mockImplementation(async () => {
      memberTrace.timeline.push("enqueue");
      return { outboxId: "outbox-1", duplicate: false };
    });
  },
};

function plainAndQueued(event: string) {
  return [
    {
      id: `probe.plain-${event}`,
      run: (delivered: unknown) => {
        memberTrace.timeline.push("plain");
        memberTrace.events.push(delivered);
      },
    },
    {
      id: `probe.queued-${event}`,
      queued: {
        job: "probe.record",
        payload: (emitted: { payload: { memberId: string } }) => ({
          subject: emitted.payload.memberId,
        }),
      },
    },
  ];
}

export function memberTraceRegistry() {
  return {
    gatoConfig: {},
    auditSinks: [],
    moduleCommandHooks: [],
    moduleSchedules: [],
    moduleEvents: [],
    moduleJobs: [
      {
        module: "probe",
        value: {
          "probe.record": {
            scope: "organization",
            payload: z.object({ subject: z.string() }),
            run: () => undefined,
          },
        },
      },
    ],
    jobRuntimes: [{ enqueue: memberTrace.enqueue }],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "organizations.member-removed": plainAndQueued(
            "organizations.member-removed",
          ),
          "organizations.member-role-changed": plainAndQueued(
            "organizations.member-role-changed",
          ),
        },
      },
    ],
  };
}
