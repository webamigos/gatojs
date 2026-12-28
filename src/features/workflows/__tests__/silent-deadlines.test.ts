import { describe, expect, it } from "vitest";
import type {
  GatoConfig,
  GatoScheduleOverride,
} from "@/shared/lib/modules/gato-config";
import { silentDeadlines } from "../testing";
import { invoiceWorkflow } from "./invoice-workflow-fixture";
import { orderWorkflow } from "./order-workflow-fixture";
import { withReminder } from "./reminder-workflow-fixture";

const DIGEST = "workflows.waiting-digest-daily";
const SILENT = ["invoices.invoice: workflows.waiting-digest-daily"];

function withSchedule(schedule?: GatoScheduleOverride | null) {
  return schedule === undefined
    ? {}
    : { modules: { workflows: { schedules: { [DIGEST]: schedule } } } };
}

describe("the reminders that would never be sent", () => {
  it.each<[string, boolean, GatoScheduleOverride | null | undefined, string[]]>(
    [
      ["jobs and a schedule that is on", true, { enabled: true }, []],
      ["jobs and no entry for the schedule", true, undefined, SILENT],
      ["jobs and only another time", true, { cron: "0 * * * *" }, SILENT],
      [
        "jobs and a schedule that is off on purpose",
        true,
        { enabled: false },
        [],
      ],
      ["jobs and a schedule that is removed on purpose", true, null, []],
      ["no jobs and no entry", false, undefined, SILENT],
      ["no jobs and a schedule that is on", false, { enabled: true }, SILENT],
      [
        "no jobs and a schedule that is off on purpose",
        false,
        { enabled: false },
        [],
      ],
    ],
  )("with %s", (_name, hasJobRuntime, schedule, silent) => {
    expect(
      silentDeadlines({
        workflows: [withReminder(3), orderWorkflow],
        config: withSchedule(schedule),
        hasJobRuntime,
      }),
    ).toEqual(silent);
  });

  it("do not exist in a workflow without remindAfterDays", () => {
    expect(
      silentDeadlines({
        workflows: [invoiceWorkflow, orderWorkflow],
        config: {},
        hasJobRuntime: false,
      }),
    ).toEqual([]);
  });

  it.each<[string, GatoConfig]>([
    ["settings of no module", { modules: {} }],
    ["an empty entry for workflows", { modules: { workflows: {} } }],
    [
      "only another setting of workflows",
      { modules: { workflows: { access: { roles: ["owner"] } } } },
    ],
    [
      "only a setting of another module",
      { modules: { uploads: { access: { roles: ["owner"] } } } },
    ],
  ])("are named in a project with %s", (_name, config) => {
    expect(
      silentDeadlines({
        workflows: [withReminder(3)],
        config,
        hasJobRuntime: true,
      }),
    ).toEqual(SILENT);
  });

  it("are named for each workflow once", () => {
    const { statuses } = orderWorkflow;
    const remindedOrder = {
      ...orderWorkflow,
      statuses: {
        planned: { ...statuses.planned, remindAfterDays: 1 },
        open: { ...statuses.open, remindAfterDays: 2 },
        closed: statuses.closed,
      },
    };

    expect(
      silentDeadlines({
        workflows: [withReminder(3), remindedOrder],
        config: {},
        hasJobRuntime: true,
      }),
    ).toEqual([
      "invoices.invoice: workflows.waiting-digest-daily",
      "requests.order: workflows.waiting-digest-daily",
    ]);
  });

  it("do not count a schedule of another module", () => {
    expect(
      silentDeadlines({
        workflows: [withReminder(3)],
        config: {
          modules: { invoices: { schedules: { [DIGEST]: { enabled: true } } } },
        },
        hasJobRuntime: true,
      }),
    ).toEqual(SILENT);
  });
});
