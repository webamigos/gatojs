import { describe, expect, it } from "vitest";
import type {
  GatoConfig,
  GatoScheduleOverride,
} from "@/shared/lib/modules/gato-config";
import { silentDeadlines } from "../testing";
import { withExpiry, withOrderExpiry } from "./expiring-workflow-fixture";
import { invoiceWorkflow } from "./invoice-workflow-fixture";
import { orderWorkflow } from "./order-workflow-fixture";
import { withReminder } from "./reminder-workflow-fixture";

const DIGEST = "workflows.waiting-digest-daily";
const EXPIRY = "workflows.expire-overdue";
const SILENT_EXPIRY = ["invoices.invoice: workflows.expire-overdue"];
const SILENT = ["invoices.invoice: workflows.waiting-digest-daily"];

function withSchedule(
  schedule?: GatoScheduleOverride | null,
  name: string = DIGEST,
) {
  return schedule === undefined
    ? {}
    : { modules: { workflows: { schedules: { [name]: schedule } } } };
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

  it("do not exist in a workflow without a deadline", () => {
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

describe("the automatic transitions that would never happen", () => {
  it.each<[string, boolean, GatoScheduleOverride | null | undefined, string[]]>(
    [
      ["jobs and a schedule that is on", true, { enabled: true }, []],
      ["jobs and no entry for the schedule", true, undefined, SILENT_EXPIRY],
      [
        "jobs and only another time",
        true,
        { cron: "0 * * * *" },
        SILENT_EXPIRY,
      ],
      [
        "jobs and a schedule that is off on purpose",
        true,
        { enabled: false },
        [],
      ],
      ["jobs and a schedule that is removed on purpose", true, null, []],
      ["no jobs and no entry", false, undefined, SILENT_EXPIRY],
      [
        "no jobs and a schedule that is on",
        false,
        { enabled: true },
        SILENT_EXPIRY,
      ],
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
        workflows: [withExpiry(), orderWorkflow],
        config: withSchedule(schedule, EXPIRY),
        hasJobRuntime,
      }),
    ).toEqual(silent);
  });

  it.each([
    ["on", { enabled: true }],
    ["off", { enabled: false }],
  ])(
    "are not answered by the schedule of the mail that is %s, nor the other way round",
    (_name, schedule) => {
      expect(
        silentDeadlines({
          workflows: [withExpiry()],
          config: withSchedule(schedule, DIGEST),
          hasJobRuntime: true,
        }),
      ).toEqual(["invoices.invoice: workflows.expire-overdue"]);
      expect(
        silentDeadlines({
          workflows: [withReminder(3)],
          config: withSchedule(schedule, EXPIRY),
          hasJobRuntime: true,
        }),
      ).toEqual(["invoices.invoice: workflows.waiting-digest-daily"]);
    },
  );

  it("are reported when the module has settings but none for its schedules", () => {
    expect(
      silentDeadlines({
        workflows: [withExpiry()],
        config: { modules: { workflows: { enabled: true } } },
        hasJobRuntime: true,
      }),
    ).toEqual(["invoices.invoice: workflows.expire-overdue"]);
  });

  it("are named next to the reminders of the same workflow", () => {
    const expiring = withExpiry();
    const { submitted } = expiring.statuses;
    const both = {
      ...expiring,
      statuses: {
        ...expiring.statuses,
        submitted: { ...submitted, remindAfterDays: 3 },
      },
    };

    expect(
      silentDeadlines({
        workflows: [both, withOrderExpiry()],
        config: {},
        hasJobRuntime: true,
      }).toSorted(),
    ).toEqual([
      "invoices.invoice: workflows.expire-overdue",
      "invoices.invoice: workflows.waiting-digest-daily",
      "requests.order: workflows.expire-overdue",
    ]);
  });
});
