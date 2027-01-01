import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/server-registry.generated", async (importOriginal) => {
  const { registryWithFlags } =
    await import("./flag-commands-registry-fixture");
  return registryWithFlags(
    await importOriginal<typeof import("@/server-registry.generated")>(),
  );
});
vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", () => ({
  headers: async () => {
    const { currentHeaders } = await import("./flag-commands-world-fixture");
    return currentHeaders();
  },
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next-intl/server", async () => {
  const { englishIntl } = await import("./flag-commands-registry-fixture");
  return englishIntl;
});
vi.mock("@/i18n/routing", () => ({
  redirect: ({ href }: { href: string }) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: `NEXT_REDIRECT;replace;${href};307;`,
    });
  },
}));

import { prisma } from "@/shared/lib/prisma";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";
import { aiSummary, pdfExport } from "../../../__tests__/flags-fixture";
import { defineFlag, isFlagEnabled } from "../../../api";
import { removeFlagValuesCommand } from "../remove-flag-values-command";
import { setAppValueCommand } from "../set-app-value-command";
import { setOrganizationValueCommand } from "../set-organization-value-command";
import { deliveredEvents, queue } from "./flag-commands-registry-fixture";
import {
  appRows,
  as,
  auditEntries,
  auditLogsAndJobsInstalled,
  bothAtOnce,
  dropRefusedCommits,
  everything,
  organizationRows,
  queuedJobs,
  refuseCommitsOf,
  seedAppValue,
  seedOrganizationValue,
  seedWorld,
  type World,
} from "./flag-commands-world-fixture";

const describeWithModules = describe.skipIf(!auditLogsAndJobsInstalled);

const AI_SUMMARY = "projects.ai-summary";
const OLD_EXPORT = "projects.old-export";
const NO_ORGANIZATION = "0190a000-0000-7000-8000-00000000000a";

const oldExport = defineFlag({
  key: OLD_EXPORT,
  label: { en: "Old export" },
  default: false,
  removeBy: "2027-06-30",
});

const SAVED = { success: true, data: { key: AI_SUMMARY } };
const NOTHING = {
  app: [],
  organizations: [],
  audit: [],
  events: [],
  jobs: [],
};
const INVALID_INPUT = {
  success: false,
  code: "core.invalid-input",
  error: "Invalid data",
};
const CHANGE_FAILED = {
  success: false,
  code: "feature-flags.change-failed",
  error: "The flag was not changed",
};

let world: World;

function entry(
  fields: { oldData: unknown; newData: unknown } & Record<string, unknown>,
) {
  return {
    organizationId: world.orgA,
    userId: world.adminId,
    action: "feature-flag.changed",
    entityType: "feature-flag",
    entityId: AI_SUMMARY,
    channel: "WEB",
    credentialId: null,
    correlationId: null,
    serviceMode: false,
    impersonatedBy: null,
    ...fields,
  };
}

function changed(payload: Record<string, unknown>) {
  return {
    id: EMITTED_EVENT_ID,
    occurredAt: EMITTED_OCCURRED_AT,
    name: "feature-flags.changed",
    scope: "organization",
    organizationId: world.orgA,
    actorUserId: world.adminId,
    serviceMode: false,
    impersonatedBy: null,
    payload,
  };
}

const setForApp = (fields: Record<string, unknown>, person = world.admin) =>
  as(person, () => setAppValueCommand({ key: AI_SUMMARY, ...fields }));

const setForB = (fields: Record<string, unknown>, person = world.admin) =>
  as(person, () =>
    setOrganizationValueCommand({
      key: AI_SUMMARY,
      targetOrganizationId: world.orgB,
      ...fields,
    }),
  );

const removeValues = (key: string, person = world.admin) =>
  as(person, () => removeFlagValuesCommand({ key }));

beforeEach(async () => {
  world = await seedWorld();
});

afterEach(async () => {
  await dropRefusedCommits();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describeWithModules("a value for the whole app", () => {
  it("saves on, answers true at once and tells it once", async () => {
    expect(await isFlagEnabled(aiSummary, world.orgB)).toBe(false);

    expect(await setForApp({ state: "on" })).toEqual(SAVED);

    expect(await isFlagEnabled(aiSummary, world.orgB)).toBe(true);
    expect(await everything()).toEqual({
      app: [
        {
          key: AI_SUMMARY,
          state: "on",
          note: null,
          updatedById: world.adminId,
        },
      ],
      organizations: [],
      audit: [
        entry({
          oldData: { state: "default", note: null },
          newData: { state: "on", note: null },
        }),
      ],
      events: [
        changed({
          key: AI_SUMMARY,
          targetOrganizationId: null,
          previous: "default",
          next: "on",
        }),
      ],
      jobs: [
        {
          job: "probe.flag-changed",
          payload: { key: AI_SUMMARY, next: "on" },
        },
      ],
    });
  });

  it("removes the row when the state goes back to default", async () => {
    await seedAppValue(AI_SUMMARY, "on", "rollout");
    await seedAppValue("projects.pdf-export", "on");
    expect(await isFlagEnabled(aiSummary, null)).toBe(true);

    expect(await setForApp({ state: "default" })).toEqual(SAVED);

    expect(await isFlagEnabled(aiSummary, null)).toBe(false);
    expect(await appRows()).toEqual([
      {
        key: "projects.pdf-export",
        state: "on",
        note: null,
        updatedById: null,
      },
    ]);
    expect(await auditEntries()).toEqual([
      entry({
        oldData: { state: "on", note: "rollout" },
        newData: { state: "default", note: null },
      }),
    ]);
    expect(deliveredEvents).toEqual([
      changed({
        key: AI_SUMMARY,
        targetOrganizationId: null,
        previous: "on",
        next: "default",
      }),
    ]);
  });

  it("stops the flag for everybody and keeps the trimmed reason and the values of organizations", async () => {
    await seedAppValue(AI_SUMMARY, "on");
    await seedOrganizationValue(world.orgB, AI_SUMMARY, true);
    expect(await isFlagEnabled(aiSummary, world.orgB)).toBe(true);

    expect(
      await setForApp({
        state: "off-for-everybody",
        note: "  costs too much \n",
      }),
    ).toEqual(SAVED);

    expect(await isFlagEnabled(aiSummary, world.orgB)).toBe(false);
    expect(await appRows()).toEqual([
      {
        key: AI_SUMMARY,
        state: "off-for-everybody",
        note: "costs too much",
        updatedById: world.adminId,
      },
    ]);
    expect(await organizationRows()).toHaveLength(1);
    expect(await auditEntries()).toEqual([
      entry({
        oldData: { state: "on", note: null },
        newData: { state: "off-for-everybody", note: "costs too much" },
      }),
    ]);
    expect(deliveredEvents).toEqual([
      changed({
        key: AI_SUMMARY,
        targetOrganizationId: null,
        previous: "on",
        next: "off-for-everybody",
      }),
    ]);
  });

  it("changes nothing when another admin saves the same state and the same note", async () => {
    await setForApp({ state: "on", note: "rollout" });
    const before = await prisma.featureFlagValue.findMany();
    const told = await everything();

    expect(
      await setForApp({ state: "on", note: " rollout " }, world.otherAdmin),
    ).toEqual(SAVED);

    expect(await prisma.featureFlagValue.findMany()).toEqual(before);
    expect(await everything()).toEqual(told);
    expect(told.audit).toHaveLength(1);
    expect(told.events).toHaveLength(1);
  });

  it("changes nothing when there is no value and the state is default", async () => {
    expect(await setForApp({ state: "default" })).toEqual(SAVED);

    expect(await everything()).toEqual(NOTHING);
  });

  it("goes back to default without the note, which has no place to live", async () => {
    await seedAppValue(AI_SUMMARY, "on", "rollout");

    expect(await setForApp({ state: "default", note: "enough" })).toEqual(
      SAVED,
    );

    expect(await appRows()).toEqual([]);
    expect(await auditEntries()).toEqual([
      entry({
        oldData: { state: "on", note: "rollout" },
        newData: { state: "default", note: null },
      }),
    ]);
    expect(deliveredEvents).toEqual([
      changed({
        key: AI_SUMMARY,
        targetOrganizationId: null,
        previous: "on",
        next: "default",
      }),
    ]);
  });

  it("changes nothing when there is no value and default comes with a note", async () => {
    expect(await setForApp({ state: "default", note: "enough" })).toEqual(
      SAVED,
    );

    expect(await everything()).toEqual(NOTHING);
  });

  it("replaces a state that the code does not know as if there was no value", async () => {
    await seedAppValue(AI_SUMMARY, "beta", "from a newer version");

    expect(await setForApp({ state: "on" })).toEqual(SAVED);

    expect(await isFlagEnabled(aiSummary, world.orgB)).toBe(true);
    expect(await appRows()).toEqual([
      {
        key: AI_SUMMARY,
        state: "on",
        note: null,
        updatedById: world.adminId,
      },
    ]);
    expect(await auditEntries()).toEqual([
      entry({
        oldData: { state: "default", note: null },
        newData: { state: "on", note: null },
      }),
    ]);
    expect(deliveredEvents).toEqual([
      changed({
        key: AI_SUMMARY,
        targetOrganizationId: null,
        previous: "default",
        next: "on",
      }),
    ]);
  });

  it("saves another note of the same state with its author", async () => {
    await seedAppValue(AI_SUMMARY, "on", "rollout");

    expect(
      await setForApp({ state: "on", note: "wave 2" }, world.otherAdmin),
    ).toEqual(SAVED);

    expect(await appRows()).toEqual([
      {
        key: AI_SUMMARY,
        state: "on",
        note: "wave 2",
        updatedById: world.otherAdminId,
      },
    ]);
    expect(await auditEntries()).toEqual([
      entry({
        userId: world.otherAdminId,
        oldData: { state: "on", note: "rollout" },
        newData: { state: "on", note: "wave 2" },
      }),
    ]);
    expect(deliveredEvents).toEqual([
      {
        ...changed({
          key: AI_SUMMARY,
          targetOrganizationId: null,
          previous: "on",
          next: "on",
        }),
        actorUserId: world.otherAdminId,
      },
    ]);
  });

  it.each([
    ["no note", {}],
    ["an empty note", { note: "" }],
    ["a note of spaces", { note: " \t\n " }],
  ])("refuses off for everybody with %s", async (_name, note) => {
    await seedAppValue(AI_SUMMARY, "on");
    const before = await everything();

    expect(await setForApp({ state: "off-for-everybody", ...note })).toEqual({
      success: false,
      code: "feature-flags.note-required",
      error: "Give a reason for turning it off for everybody",
    });

    expect(await everything()).toEqual(before);
  });

  it("saves a note of spaces as no note", async () => {
    expect(await setForApp({ state: "on", note: "   " })).toEqual(SAVED);

    expect(await appRows()).toMatchObject([{ state: "on", note: null }]);
    expect(await auditEntries()).toMatchObject([
      { newData: { state: "on", note: null } },
    ]);
  });
});

describeWithModules("a value for one organization", () => {
  it("belongs to organization B while A is active", async () => {
    expect(await isFlagEnabled(aiSummary, world.orgB)).toBe(false);

    expect(await setForB({ value: "on", note: " pilot " })).toEqual(SAVED);

    expect(await isFlagEnabled(aiSummary, world.orgB)).toBe(true);
    expect(await isFlagEnabled(aiSummary, world.orgA)).toBe(false);
    expect(await everything()).toEqual({
      app: [],
      organizations: [
        {
          organizationId: world.orgB,
          key: AI_SUMMARY,
          enabled: true,
          note: "pilot",
          updatedById: world.adminId,
        },
      ],
      audit: [
        entry({
          organizationId: world.orgB,
          oldData: { value: "default", note: null },
          newData: { value: "on", note: "pilot" },
        }),
      ],
      events: [
        changed({
          key: AI_SUMMARY,
          targetOrganizationId: world.orgB,
          previous: "default",
          next: "on",
        }),
      ],
      jobs: [
        {
          job: "probe.flag-changed",
          payload: { key: AI_SUMMARY, next: "on" },
        },
      ],
    });
  });

  it("turns off a flag that is on by default, without a reason", async () => {
    await seedOrganizationValue(world.orgB, "projects.pdf-export", true);

    expect(await setForB({ key: "projects.pdf-export", value: "off" })).toEqual(
      { success: true, data: { key: "projects.pdf-export" } },
    );

    expect(await isFlagEnabled(pdfExport, world.orgB)).toBe(false);
    expect(await isFlagEnabled(pdfExport, world.orgA)).toBe(true);
    expect(await organizationRows()).toEqual([
      {
        organizationId: world.orgB,
        key: "projects.pdf-export",
        enabled: false,
        note: null,
        updatedById: world.adminId,
      },
    ]);
    expect(await auditEntries()).toEqual([
      entry({
        organizationId: world.orgB,
        entityId: "projects.pdf-export",
        oldData: { value: "on", note: null },
        newData: { value: "off", note: null },
      }),
    ]);
    expect(deliveredEvents).toEqual([
      changed({
        key: "projects.pdf-export",
        targetOrganizationId: world.orgB,
        previous: "on",
        next: "off",
      }),
    ]);
  });

  it("goes back to default for B only and for this flag only", async () => {
    await seedOrganizationValue(world.orgA, AI_SUMMARY, true);
    await seedOrganizationValue(world.orgB, AI_SUMMARY, false);
    await seedOrganizationValue(world.orgB, "projects.pdf-export", true);
    await seedAppValue(AI_SUMMARY, "on");
    expect(await isFlagEnabled(aiSummary, world.orgB)).toBe(false);

    expect(await setForB({ value: "default" })).toEqual(SAVED);

    expect(await isFlagEnabled(aiSummary, world.orgB)).toBe(true);
    expect(await organizationRows()).toMatchObject([
      { organizationId: world.orgA, key: AI_SUMMARY, enabled: true },
      { organizationId: world.orgB, key: "projects.pdf-export", enabled: true },
    ]);
    expect(await appRows()).toHaveLength(1);
    expect(await auditEntries()).toEqual([
      entry({
        organizationId: world.orgB,
        oldData: { value: "off", note: null },
        newData: { value: "default", note: null },
      }),
    ]);
    expect(deliveredEvents).toEqual([
      changed({
        key: AI_SUMMARY,
        targetOrganizationId: world.orgB,
        previous: "off",
        next: "default",
      }),
    ]);
  });

  it("can be set for the active organization", async () => {
    expect(
      await setForB({ targetOrganizationId: world.orgA, value: "on" }),
    ).toEqual(SAVED);

    expect(await organizationRows()).toMatchObject([
      { organizationId: world.orgA, enabled: true },
    ]);
    expect(await auditEntries()).toMatchObject([
      { organizationId: world.orgA },
    ]);
  });

  it("changes nothing when another admin saves the same value and the same note", async () => {
    await setForB({ value: "off", note: "asked to wait" });
    const rows = () =>
      prisma.featureFlagOrganizationValue.findMany({
        where: { organizationId: world.orgB },
      });
    const before = await rows();
    const told = await everything();

    expect(
      await setForB(
        { value: "off", note: " asked to wait " },
        world.otherAdmin,
      ),
    ).toEqual(SAVED);

    expect(await rows()).toEqual(before);
    expect(await everything()).toEqual(told);
    expect(told.audit).toHaveLength(1);
    expect(told.events).toHaveLength(1);
  });

  it("changes nothing when B has no value and gets default", async () => {
    await seedOrganizationValue(world.orgA, AI_SUMMARY, true);
    const before = await everything();

    expect(await setForB({ value: "default" })).toEqual(SAVED);

    expect(await everything()).toEqual(before);
  });

  it("goes back to default without the note, which has no place to live", async () => {
    await seedOrganizationValue(world.orgB, AI_SUMMARY, true);

    expect(await setForB({ value: "default", note: "enough" })).toEqual(SAVED);

    expect(await organizationRows()).toEqual([]);
    expect(await auditEntries()).toEqual([
      entry({
        organizationId: world.orgB,
        oldData: { value: "on", note: null },
        newData: { value: "default", note: null },
      }),
    ]);
    expect(deliveredEvents).toEqual([
      changed({
        key: AI_SUMMARY,
        targetOrganizationId: world.orgB,
        previous: "on",
        next: "default",
      }),
    ]);
  });

  it("changes nothing when B has no value and default comes with a note", async () => {
    expect(await setForB({ value: "default", note: "enough" })).toEqual(SAVED);

    expect(await everything()).toEqual(NOTHING);
  });

  it("saves an empty note as no note", async () => {
    expect(await setForB({ value: "on", note: "" })).toEqual(SAVED);

    expect(await organizationRows()).toMatchObject([
      { organizationId: world.orgB, enabled: true, note: null },
    ]);
    expect(await auditEntries()).toMatchObject([
      { newData: { value: "on", note: null } },
    ]);
  });

  it("belongs to the organization whose id comes in upper case", async () => {
    const upperCaseId = world.orgB.toUpperCase();
    expect(upperCaseId).not.toBe(world.orgB);

    expect(
      await setForB({ targetOrganizationId: upperCaseId, value: "on" }),
    ).toEqual(SAVED);

    expect(await isFlagEnabled(aiSummary, world.orgB)).toBe(true);
    expect(await organizationRows()).toMatchObject([
      { organizationId: world.orgB, key: AI_SUMMARY, enabled: true },
    ]);
    expect(await auditEntries()).toMatchObject([
      { organizationId: world.orgB },
    ]);
    expect(deliveredEvents).toEqual([
      changed({
        key: AI_SUMMARY,
        targetOrganizationId: world.orgB,
        previous: "default",
        next: "on",
      }),
    ]);
  });

  it("saves another note of the same value", async () => {
    await seedOrganizationValue(world.orgB, AI_SUMMARY, true);

    expect(await setForB({ value: "on", note: "paid plan" })).toEqual(SAVED);

    expect(await organizationRows()).toMatchObject([
      { enabled: true, note: "paid plan", updatedById: world.adminId },
    ]);
    expect(await auditEntries()).toEqual([
      entry({
        organizationId: world.orgB,
        oldData: { value: "on", note: null },
        newData: { value: "on", note: "paid plan" },
      }),
    ]);
    expect(deliveredEvents).toHaveLength(1);
  });

  it.each(["on", "off", "default"])(
    "refuses %s for an organization that does not exist",
    async (value) => {
      expect(
        await setForB({ targetOrganizationId: NO_ORGANIZATION, value }),
      ).toEqual({
        success: false,
        code: "feature-flags.organization-missing",
        error: "There is no such organization",
      });

      expect(await everything()).toEqual(NOTHING);
    },
  );
});

describeWithModules("the saved values of a flag that left the code", () => {
  it("go away in every organization with one entry and one event", async () => {
    await seedAppValue(OLD_EXPORT, "on", "rollout");
    await seedAppValue(AI_SUMMARY, "on");
    await seedOrganizationValue(world.orgA, OLD_EXPORT, false);
    await seedOrganizationValue(world.orgB, OLD_EXPORT, true);
    await seedOrganizationValue(world.orgB, AI_SUMMARY, true);
    expect(await isFlagEnabled(oldExport, world.orgB)).toBe(true);

    expect(await removeValues(OLD_EXPORT)).toEqual({
      success: true,
      data: { key: OLD_EXPORT },
    });

    expect(await isFlagEnabled(oldExport, world.orgB)).toBe(false);
    expect(await appRows()).toMatchObject([{ key: AI_SUMMARY }]);
    expect(await organizationRows()).toMatchObject([
      { organizationId: world.orgB, key: AI_SUMMARY },
    ]);
    expect(await auditEntries()).toEqual([
      entry({
        entityId: OLD_EXPORT,
        oldData: { state: "on", note: "rollout", organizations: 2 },
        newData: null,
      }),
    ]);
    expect(deliveredEvents).toEqual([
      changed({
        key: OLD_EXPORT,
        targetOrganizationId: null,
        previous: "on",
        next: "removed",
      }),
    ]);
  });

  it("go away when only an organization has one", async () => {
    await seedOrganizationValue(world.orgB, OLD_EXPORT, true);

    expect(await removeValues(OLD_EXPORT)).toMatchObject({ success: true });

    expect(await organizationRows()).toEqual([]);
    expect(await auditEntries()).toEqual([
      entry({
        entityId: OLD_EXPORT,
        oldData: { state: "default", note: null, organizations: 1 },
        newData: null,
      }),
    ]);
    expect(deliveredEvents).toEqual([
      changed({
        key: OLD_EXPORT,
        targetOrganizationId: null,
        previous: "default",
        next: "removed",
      }),
    ]);
  });

  it("go away when only the app has one", async () => {
    await seedAppValue(OLD_EXPORT, "on", "rollout");

    expect(await removeValues(OLD_EXPORT)).toEqual({
      success: true,
      data: { key: OLD_EXPORT },
    });

    expect(await appRows()).toEqual([]);
    expect(await auditEntries()).toEqual([
      entry({
        entityId: OLD_EXPORT,
        oldData: { state: "on", note: "rollout", organizations: 0 },
        newData: null,
      }),
    ]);
    expect(deliveredEvents).toEqual([
      changed({
        key: OLD_EXPORT,
        targetOrganizationId: null,
        previous: "on",
        next: "removed",
      }),
    ]);
  });

  it("are not told about when there are none", async () => {
    expect(await removeValues(OLD_EXPORT)).toEqual({
      success: true,
      data: { key: OLD_EXPORT },
    });

    expect(await everything()).toEqual(NOTHING);
  });

  it("stay when the flag is in the code", async () => {
    await seedAppValue(AI_SUMMARY, "on");
    await seedOrganizationValue(world.orgB, AI_SUMMARY, true);
    const before = await everything();

    expect(await removeValues(AI_SUMMARY)).toEqual({
      success: false,
      code: "feature-flags.still-in-code",
      error: "This flag is in the code",
    });

    expect(await everything()).toEqual(before);
  });
});

describeWithModules("a key that is not in the code", () => {
  it.each([OLD_EXPORT, "projects", "constructor"])(
    "%s gets no value",
    async (key) => {
      const unknownFlag = {
        success: false,
        code: "feature-flags.unknown-flag",
        error: "This flag is not in the code",
      };

      expect(await setForApp({ key, state: "on" })).toEqual(unknownFlag);
      expect(await setForB({ key, value: "on" })).toEqual(unknownFlag);

      expect(await everything()).toEqual(NOTHING);
    },
  );
});

describeWithModules("input that breaks the contract", () => {
  it.each([
    ["a note of 501 characters", { state: "on", note: "x".repeat(501) }],
    ["a note that is a number", { state: "on", note: 7 }],
    ["an unknown state", { state: "maybe" }],
    ["a value of an organization as the state", { state: "off" }],
    ["no state", {}],
    ["a key that is a number", { key: 7, state: "on" }],
    ["a field of another command", { state: "on", organizationId: "b" }],
  ])("is refused for the whole app: %s", async (_name, fields) => {
    expect(await setForApp(fields)).toEqual(INVALID_INPUT);

    expect(await everything()).toEqual(NOTHING);
  });

  it.each([
    ["a note of 501 characters", { value: "on", note: "x".repeat(501) }],
    ["a state of the app as the value", { value: "off-for-everybody" }],
    ["a boolean", { value: true }],
    ["no value", {}],
    ["no key", { key: undefined, value: "on" }],
    [
      "an organization that is not an id",
      { value: "on", targetOrganizationId: "b" },
    ],
    ["no organization", { value: "on", targetOrganizationId: undefined }],
    ["an unknown field", { value: "on", state: "on" }],
  ])("is refused for an organization: %s", async (_name, fields) => {
    expect(await setForB(fields)).toEqual(INVALID_INPUT);

    expect(await everything()).toEqual(NOTHING);
  });

  it("is refused for an organization: the active organization as an extra organizationId", async () => {
    expect(await setForB({ value: "on", organizationId: world.orgA })).toEqual(
      INVALID_INPUT,
    );

    expect(await everything()).toEqual(NOTHING);
  });

  it.each([
    ["nothing", undefined],
    ["null", null],
    ["a text", OLD_EXPORT],
    ["no key", {}],
    ["a key that is a number", { key: 7 }],
    ["an unknown field", { key: OLD_EXPORT, all: true }],
  ])("is refused for the removal: %s", async (_name, input) => {
    await seedAppValue(OLD_EXPORT, "on");
    const before = await everything();

    expect(await as(world.admin, () => removeFlagValuesCommand(input))).toEqual(
      INVALID_INPUT,
    );

    expect(await everything()).toEqual(before);
  });

  it.each([undefined, null, "on"])(
    "is refused by both changes when it is %s",
    async (input) => {
      expect(await as(world.admin, () => setAppValueCommand(input))).toEqual(
        INVALID_INPUT,
      );
      expect(
        await as(world.admin, () => setOrganizationValueCommand(input)),
      ).toEqual(INVALID_INPUT);

      expect(await everything()).toEqual(NOTHING);
    },
  );

  it("does not start at a note of 500 characters, counted without the spaces around it", async () => {
    const note = "x".repeat(500);

    expect(await setForApp({ state: "on", note: `  ${note}  ` })).toEqual(
      SAVED,
    );
    expect(await setForB({ value: "on", note: `  ${note}  ` })).toEqual(SAVED);

    expect(await appRows()).toMatchObject([{ note }]);
    expect(await organizationRows()).toMatchObject([{ note }]);
  });
});

const commands = [
  [
    "a change for the app",
    (confirmation?: unknown) =>
      setAppValueCommand({ key: AI_SUMMARY, state: "default" }, confirmation),
  ],
  [
    "a change for an organization",
    (confirmation?: unknown) =>
      setOrganizationValueCommand(
        { key: AI_SUMMARY, targetOrganizationId: world.orgB, value: "off" },
        confirmation,
      ),
  ],
  [
    "a removal",
    (confirmation?: unknown) =>
      removeFlagValuesCommand({ key: OLD_EXPORT }, confirmation),
  ],
] as const;

describeWithModules.each(commands)("%s", (_name, run) => {
  let before: Awaited<ReturnType<typeof everything>>;

  beforeEach(async () => {
    await seedAppValue(AI_SUMMARY, "on");
    await seedAppValue(OLD_EXPORT, "on");
    await seedOrganizationValue(world.orgB, AI_SUMMARY, true);
    await seedOrganizationValue(world.orgB, OLD_EXPORT, true);
    before = await everything();
  });

  it.each(["ownerB", "memberB"] as const)(
    "is denied to %s, who is not a global admin",
    async (person) => {
      expect(await as(world[person], () => run())).toEqual({
        success: false,
        code: "core.denied",
        error: "You do not have permission",
      });

      expect(await everything()).toEqual(before);
    },
  );

  it("sends a person without a session to the sign-in page", async () => {
    await expect(as(world.nobody, () => run())).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });

    expect(await everything()).toEqual(before);
  });

  it("is refused to a person who acts as an admin", async () => {
    expect(await as(world.impersonated, () => run())).toEqual({
      success: false,
      code: "core.impersonation-blocked",
      error:
        "This action is not available while you act as another user. Return to your own account first.",
    });

    expect(await everything()).toEqual(before);
  });

  it("needs a confirmation of the active organization in service mode", async () => {
    const refused = {
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "Confirm the change in service mode",
    };
    const confirmed = (organizationId: string) => ({
      serviceModeConfirmed: true,
      organizationId,
    });

    expect(await as(world.superadmin, () => run())).toEqual(refused);
    expect(
      await as(world.superadmin, () => run(confirmed(world.orgB))),
    ).toEqual(refused);
    expect(await everything()).toEqual(before);

    expect(
      await as(world.superadmin, () => run(confirmed(world.orgA))),
    ).toMatchObject({ success: true });
    expect(await auditEntries()).toMatchObject([
      { userId: world.superadminId, serviceMode: true },
    ]);
    expect(deliveredEvents).toMatchObject([
      {
        organizationId: world.orgA,
        actorUserId: world.superadminId,
        serviceMode: true,
      },
    ]);
  });
});

describeWithModules("two admins who save at the same time", () => {
  function fromDefault(rows: Awaited<ReturnType<typeof auditEntries>>) {
    const startsAtDefault = ({ oldData }: (typeof rows)[number]) =>
      Object.values(oldData as object).includes("default");
    return [
      ...rows.filter(startsAtDefault),
      ...rows.filter((row) => !startsAtDefault(row)),
    ];
  }

  it("leave one row of the app, and the second entry starts at the first value", async () => {
    const none = { state: "default", note: null };
    const on = { state: "on", note: "rollout" };
    const off = { state: "off-for-everybody", note: "costs too much" };

    const results = await bothAtOnce("feature_flag_values", [
      () => setForApp(on, world.admin),
      () => setForApp(off, world.otherAdmin),
    ]);

    expect(results).toEqual([SAVED, SAVED]);
    const byAdmin = { key: AI_SUMMARY, ...on, updatedById: world.adminId };
    const byOther = {
      key: AI_SUMMARY,
      ...off,
      updatedById: world.otherAdminId,
    };
    const { adminId, otherAdminId } = world;
    expect([
      {
        rows: [byOther],
        entries: [
          entry({ userId: adminId, oldData: none, newData: on }),
          entry({ userId: otherAdminId, oldData: on, newData: off }),
        ],
      },
      {
        rows: [byAdmin],
        entries: [
          entry({ userId: otherAdminId, oldData: none, newData: off }),
          entry({ userId: adminId, oldData: off, newData: on }),
        ],
      },
    ]).toContainEqual({
      rows: await appRows(),
      entries: fromDefault(await auditEntries()),
    });
    expect(deliveredEvents).toHaveLength(2);
    expect(await queuedJobs()).toHaveLength(2);
  });

  it("leave one row of an organization, and the second entry starts at the first value", async () => {
    const none = { value: "default", note: null };
    const on = { value: "on", note: null };
    const off = { value: "off", note: null };

    const results = await bothAtOnce("feature_flag_organization_values", [
      () => setForB({ value: "on" }, world.admin),
      () => setForB({ value: "off" }, world.otherAdmin),
    ]);

    expect(results).toEqual([SAVED, SAVED]);
    const { adminId, otherAdminId, orgB: organizationId } = world;
    const row = { organizationId, key: AI_SUMMARY, note: null };
    expect([
      {
        rows: [{ ...row, enabled: false, updatedById: otherAdminId }],
        entries: [
          entry({ organizationId, oldData: none, newData: on }),
          entry({
            organizationId,
            userId: otherAdminId,
            oldData: on,
            newData: off,
          }),
        ],
      },
      {
        rows: [{ ...row, enabled: true, updatedById: adminId }],
        entries: [
          entry({
            organizationId,
            userId: otherAdminId,
            oldData: none,
            newData: off,
          }),
          entry({ organizationId, oldData: off, newData: on }),
        ],
      },
    ]).toContainEqual({
      rows: await organizationRows(),
      entries: fromDefault(await auditEntries()),
    });
    expect(deliveredEvents).toHaveLength(2);
  });
});

describeWithModules("a change that the database does not save", () => {
  const changes = [
    [
      "of the app",
      {
        table: "feature_flag_values",
        flag: aiSummary,
        seedBehindTheMemory: () => seedAppValue(AI_SUMMARY, "on"),
        change: () =>
          setForApp({ state: "off-for-everybody", note: "costs too much" }),
      },
    ],
    [
      "of an organization",
      {
        table: "feature_flag_organization_values",
        flag: aiSummary,
        seedBehindTheMemory: () =>
          seedOrganizationValue(world.orgB, AI_SUMMARY, true),
        change: () => setForB({ value: "off" }),
      },
    ],
    [
      "that removes old values",
      {
        table: "feature_flag_values",
        flag: oldExport,
        seedBehindTheMemory: () => seedAppValue(OLD_EXPORT, "on"),
        change: () => removeValues(OLD_EXPORT),
      },
    ],
  ] as const;

  it.each(changes)(
    "%s leaves no trace and keeps the memory when the commit fails",
    async (_name, { table, flag, seedBehindTheMemory, change }) => {
      expect(await isFlagEnabled(flag, world.orgB)).toBe(false);
      await seedBehindTheMemory();
      const before = await everything();
      await refuseCommitsOf(table);

      expect(await change()).toEqual(CHANGE_FAILED);

      expect(await isFlagEnabled(flag, world.orgB)).toBe(false);
      expect(await everything()).toEqual(before);
    },
  );

  it.each(changes)(
    "%s leaves no trace and keeps the memory when the outbox refuses its event",
    async (_name, { flag, seedBehindTheMemory, change }) => {
      expect(await isFlagEnabled(flag, world.orgB)).toBe(false);
      await seedBehindTheMemory();
      const before = await everything();
      queue.refuses = true;

      expect(await change()).toEqual(CHANGE_FAILED);

      expect(await isFlagEnabled(flag, world.orgB)).toBe(false);
      expect(await everything()).toEqual(before);
    },
  );
});
