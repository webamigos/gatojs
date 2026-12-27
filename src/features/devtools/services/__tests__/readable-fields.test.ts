// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createCommandTrace } from "@/shared/lib/commands/command-trace";
import {
  devtoolsProbe,
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import type { JobMap } from "@/shared/lib/jobs/define-jobs";
import { createJobEnqueuer } from "@/shared/lib/jobs/enqueue";
import { createJobRegistry } from "@/shared/lib/jobs/registry";
import { createMemoryJobRuntime } from "@/shared/lib/jobs/testing";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { createCollector, type Collector } from "../collector";
import { createSink } from "../sink";
import { createClock, createHexRandom } from "./collector-helpers";

vi.mock("@/modules.data.generated", () => {
  const modules: ModuleDef[] = [
    { key: "crm", public: true, nav: [], routePrefixes: [] },
    { key: "jobs", public: true, nav: [], routePrefixes: [] },
  ];
  return { modules };
});
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));

const COMMAND = {
  key: "crm.rename",
  module: "crm",
  access: "module",
} as unknown as Parameters<typeof createCommandTrace>[0];

let collector: Collector;
let session: string;

async function recordedData(): Promise<unknown[]> {
  await collector.settled();
  return collector
    .entriesFor(session, { since: 0, limit: 10, loopback: true })
    .entries.map(({ data }) => data);
}

function enqueuer() {
  const registry = createJobRegistry({
    jobs: [
      {
        module: "jobs",
        value: {
          "jobs.report": {
            scope: "organization",
            payload: z.object({}),
            run: () => undefined,
          },
        } as unknown as JobMap,
      },
    ],
    schedules: [],
  });
  const runtime = createMemoryJobRuntime({ registry });
  return createJobEnqueuer({
    registry: () => registry,
    runtimes: () => [runtime],
  });
}

beforeEach(() => {
  collector = createCollector({
    now: createClock().now,
    random: createHexRandom(),
  });
  session = collector.openSession();
  installDevtoolsSink(
    createSink(collector, {
      secretValues: () => new Map(),
      attribute: async () => ({ session, page: null, requestId: null }),
      sqlParams: () => false,
      onUnknownKind: () => undefined,
    }),
    () => undefined,
  );
});

afterEach(removeDevtoolsSink);

describe("a recorded command", () => {
  it("shows that its confirmation passed", async () => {
    const trace = createCommandTrace(COMMAND);
    trace.confirmed();
    trace.record({ success: true });

    const [data] = await recordedData();

    expect(data).toMatchObject({ key: "crm.rename", confirmed: true });
    expect(data).not.toHaveProperty("confirmationPassed");
  });

  it("shows that its confirmation did not pass", async () => {
    createCommandTrace(COMMAND).record({ success: false, error: "x" });

    expect(await recordedData()).toMatchObject([{ confirmed: false }]);
  });
});

describe("a recorded enqueue", () => {
  const origin = {
    organizationId: "org-1",
    actorUserId: "user-1",
    serviceMode: false,
  };

  it("shows the text that stops a second equal job, or null", async () => {
    const enqueue = enqueuer();
    await enqueue(origin, "jobs.report", {}, { jobKey: "report-42" });
    await enqueue(origin, "jobs.report", {});

    expect(await recordedData()).toEqual([
      {
        job: "jobs.report",
        organizationId: "org-1",
        via: "direct",
        deduplicationId: "report-42",
      },
      {
        job: "jobs.report",
        organizationId: "org-1",
        via: "direct",
        deduplicationId: null,
      },
    ]);
  });
});

describe("a log with the old names", () => {
  it("keeps both of them hidden", async () => {
    devtoolsProbe.record("log", () => ({
      level: "info",
      message: "m",
      attributes: { jobKey: "report-42", confirmationPassed: true },
    }));

    expect(await recordedData()).toEqual([
      {
        level: "info",
        message: "m",
        attributes: {
          jobKey: "[REDACTED]",
          confirmationPassed: "[REDACTED]",
        },
      },
    ]);
  });
});
