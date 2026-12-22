import { z } from "zod";
import {
  GatoConfigError,
  type GatoConfig,
  type ModuleEntry,
} from "@/shared/lib/modules/gato-config";
import type {
  EventScope,
  LooseSubscriberMap,
} from "@/shared/lib/events/define-events";
import {
  registeredQueuedSubscribers,
  type RegisteredQueuedSubscriber,
} from "@/shared/lib/events/queued-scope";
import { DEFAULT_TIMEZONE, isIanaTimeZone } from "@/shared/lib/timezone";
import { isFiveFieldCron, splitCronFields } from "./cron";
import type {
  JobDefinition,
  JobMap,
  JobScope,
  ScheduleDefinition,
  ScheduleMap,
  ScheduleOverride,
} from "./define-jobs";
import { isSensitiveKey } from "./sensitive-keys";

export interface JobRegistryInput {
  jobs: readonly ModuleEntry<JobMap>[];
  schedules: readonly ModuleEntry<ScheduleMap>[];
  subscribers?: readonly ModuleEntry<LooseSubscriberMap>[];
  eventScope?: (event: string) => EventScope | undefined;
  modules?: readonly { key: string; requires?: readonly string[] }[];
  config?: GatoConfig;
  defaultConcurrency?: number;
}

export interface RegisteredJob {
  name: string;
  module: string;
  definition: JobDefinition;
}

export interface RegisteredSchedule {
  id: string;
  module: string;
  definition: ScheduleDefinition;
}

export interface EffectiveSchedule {
  id: string;
  module: string;
  job: string;
  scope: JobScope;
  cron: string;
  timezone: string;
  settings: Record<string, unknown>;
}

export interface JobRegistry {
  job(name: string): RegisteredJob | undefined;
  schedules(): readonly RegisteredSchedule[];
  effectiveSchedules(
    enabledModules: readonly string[],
  ): readonly EffectiveSchedule[];
}

export class JobRegistryError extends Error {
  name = "JobRegistryError";
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(problems.join("\n"));
    this.problems = problems;
  }
}

type Overrides = ReadonlyMap<string, ScheduleOverride | null>;

interface ConfiguredOverride {
  module: string;
  id: string;
  override: ScheduleOverride | null;
}

const KEY_PATTERN = /^[a-z0-9-]+\.[a-z0-9-]+$/;
const RESERVED_PAYLOAD_KEYS = new Set([
  "organizationId",
  "actorUserId",
  "serviceMode",
  "cause",
]);
const POSITIVE_INTEGER_FIELDS = [
  "attempts",
  "concurrency",
  "globalConcurrency",
] as const;
const MIN_LOCK_DURATION_MS = 5000;
const ORGANIZATION_TIMEZONE = "organization";

function line(key: string, problem: string): string {
  return `- ${key}: ${problem}`;
}

function repeated(values: readonly string[]): string[] {
  return values.filter((value, index) => values.indexOf(value) !== index);
}

function registeredJobs(input: JobRegistryInput): RegisteredJob[] {
  return input.jobs.flatMap((entry) =>
    Object.entries(entry.value).map(([name, definition]) => ({
      name,
      module: entry.module,
      definition,
    })),
  );
}

function registeredSchedules(input: JobRegistryInput): RegisteredSchedule[] {
  return input.schedules.flatMap((entry) =>
    Object.entries(entry.value).map(([id, definition]) => ({
      id,
      module: entry.module,
      definition,
    })),
  );
}

function keyProblems(
  kind: "job" | "schedule",
  entries: readonly { key: string; module: string }[],
): string[] {
  return [
    ...entries
      .filter(({ key, module }) => !key.startsWith(`${module}.`))
      .map(({ key, module }) =>
        line(key, `${kind} key is not owned by module ${module}`),
      ),
    ...entries
      .filter(({ key }) => !KEY_PATTERN.test(key))
      .map(({ key }) => line(key, `key must match ${KEY_PATTERN.source}`)),
    ...repeated(entries.map(({ key }) => key)).map((key) =>
      line(key, "declared twice"),
    ),
  ];
}

function payloadKeyProblems(key: string): string[] {
  return [
    ...(RESERVED_PAYLOAD_KEYS.has(key)
      ? [`payload declares reserved key ${key}`]
      : []),
    ...(isSensitiveKey(key) ? [`payload key ${key} looks sensitive`] : []),
  ];
}

function payloadProblems(payload: unknown): string[] {
  if (!(payload instanceof z.ZodObject) || payload.def.catchall !== undefined) {
    return ["payload must be a strip-mode z.object()"];
  }
  return Object.keys(payload.shape).flatMap(payloadKeyProblems);
}

function isPositiveInteger(value: number | undefined): boolean {
  return value === undefined || (Number.isInteger(value) && value >= 1);
}

function dbConnectionsLimit(
  { concurrency }: JobDefinition,
  defaultConcurrency = Number.POSITIVE_INFINITY,
): { limit: number; label: string } {
  return concurrency === undefined
    ? {
        limit: defaultConcurrency,
        label: `the default concurrency (${defaultConcurrency})`,
      }
    : { limit: concurrency, label: `concurrency (${concurrency})` };
}

function dbConnectionsProblems(
  definition: JobDefinition,
  defaultConcurrency: number | undefined,
): string[] {
  const { dbConnections } = definition;
  if (dbConnections === undefined) {
    return [];
  }
  if (!isPositiveInteger(dbConnections)) {
    return ["dbConnections must be a positive integer"];
  }
  const { limit, label } = dbConnectionsLimit(definition, defaultConcurrency);
  return dbConnections > limit
    ? [`dbConnections must be at most ${label}`]
    : [];
}

function jobDefinitionProblems(
  { name, definition }: RegisteredJob,
  defaultConcurrency: number | undefined,
): string[] {
  const problems = [
    ...payloadProblems(definition.payload),
    ...POSITIVE_INTEGER_FIELDS.filter(
      (field) => !isPositiveInteger(definition[field]),
    ).map((field) => `${field} must be a positive integer`),
    ...dbConnectionsProblems(definition, defaultConcurrency),
    ...((definition.lockDurationMs ?? MIN_LOCK_DURATION_MS) <
    MIN_LOCK_DURATION_MS
      ? [`lockDurationMs must be at least ${MIN_LOCK_DURATION_MS}`]
      : []),
  ];
  return problems.map((problem) => line(name, problem));
}

function cronProblems(cron: string): string[] {
  if (splitCronFields(cron).length !== 5) {
    return ["cron must have five fields"];
  }
  return isFiveFieldCron(cron) ? [] : [`cron is invalid: ${cron}`];
}

function timezoneProblems(timezone: string | undefined): string[] {
  if (
    timezone === undefined ||
    timezone === ORGANIZATION_TIMEZONE ||
    isIanaTimeZone(timezone)
  ) {
    return [];
  }
  return ['timezone is neither an IANA name nor "organization"'];
}

function timezoneModeProblems(
  timezone: string | undefined,
  job: RegisteredJob | undefined,
): string[] {
  if (job === undefined) {
    return [];
  }
  const organizationTime = timezone === ORGANIZATION_TIMEZONE;
  if (organizationTime === (job.definition.scope === "organization")) {
    return [];
  }
  return organizationTime
    ? ["an organization-time schedule needs an organization job"]
    : ["a fixed-time schedule needs a system job"];
}

function timingProblems(
  cron: string,
  timezone: string | undefined,
  job: RegisteredJob | undefined,
): string[] {
  return [
    ...cronProblems(cron),
    ...timezoneProblems(timezone),
    ...timezoneModeProblems(timezone, job),
  ];
}

function targetJobProblems(
  schedule: RegisteredSchedule,
  job: RegisteredJob | undefined,
): string[] {
  if (job === undefined) {
    return [`unknown job ${schedule.definition.job}`];
  }
  return job.module === schedule.module
    ? []
    : [`job ${job.name} belongs to another module`];
}

function matchesSettings(
  definition: ScheduleDefinition,
  settings: Record<string, unknown> | undefined,
): boolean {
  return (
    definition.settings?.safeParse({
      ...definition.defaultSettings,
      ...settings,
    }).success === true
  );
}

function settingsProblems(definition: ScheduleDefinition): string[] {
  if (definition.settings !== undefined) {
    return matchesSettings(definition, {})
      ? []
      : ["defaultSettings do not match settings"];
  }
  return definition.defaultSettings === undefined
    ? []
    : ["defaultSettings given without a settings schema"];
}

function overrideSettingsProblems(
  definition: ScheduleDefinition,
  override: ScheduleOverride,
): string[] {
  if (override.settings === undefined) {
    return [];
  }
  if (definition.settings === undefined) {
    return ["override settings given without a settings schema"];
  }
  return matchesSettings(definition, override.settings)
    ? []
    : ["override settings do not match settings"];
}

function overrideProblems(
  schedule: RegisteredSchedule,
  override: ScheduleOverride | null,
  job: RegisteredJob | undefined,
): string[] {
  if (override === null) {
    return [];
  }
  const { definition } = schedule;
  return [
    ...timingProblems(
      override.cron ?? definition.cron,
      override.timezone ?? definition.timezone,
      job,
    ),
    ...overrideSettingsProblems(definition, override),
  ];
}

function scheduleProblems(
  schedule: RegisteredSchedule,
  override: ScheduleOverride | null | undefined,
  job: RegisteredJob | undefined,
): string[] {
  const { definition } = schedule;
  const problems = [
    ...timingProblems(definition.cron, definition.timezone, job),
    ...targetJobProblems(schedule, job),
    ...settingsProblems(definition),
    ...(override === undefined
      ? []
      : overrideProblems(schedule, override, job)),
  ];
  return problems.map((problem) => line(schedule.id, problem));
}

function queuedJobScopeProblems(
  job: RegisteredJob,
  eventScope: EventScope | undefined,
): string[] {
  if (eventScope === "user") {
    return job.definition.scope === "system"
      ? []
      : ["a queued subscriber of a user event needs a system job"];
  }
  return job.definition.scope === "organization"
    ? []
    : ["a queued subscriber needs an organization job"];
}

function queuedSubscriberProblems(
  { module, event, subscriber }: RegisteredQueuedSubscriber,
  jobsByName: ReadonlyMap<string, RegisteredJob>,
  { modules, eventScope }: Pick<JobRegistryInput, "modules" | "eventScope">,
): string[] {
  const job = jobsByName.get(subscriber.queued.job);
  const problems = [
    ...(job === undefined
      ? [`unknown job ${subscriber.queued.job}`]
      : queuedJobScopeProblems(job, eventScope?.(event))),
    ...(modules !== undefined &&
    modules.find(({ key }) => key === module)?.requires?.includes("jobs") !==
      true
      ? [`module ${module} must require jobs`]
      : []),
    ...(event === "organizations.deleted"
      ? ["organizations.deleted cannot have a queued subscriber"]
      : []),
  ];
  return problems.map((problem) => line(subscriber.id, problem));
}

function registryProblems(
  jobs: readonly RegisteredJob[],
  schedules: readonly RegisteredSchedule[],
  overrides: Overrides,
  input: JobRegistryInput,
): string[] {
  const jobsByName = new Map(jobs.map((job) => [job.name, job]));
  const problems = [
    ...keyProblems(
      "job",
      jobs.map(({ name, module }) => ({ key: name, module })),
    ),
    ...jobs.flatMap((job) =>
      jobDefinitionProblems(job, input.defaultConcurrency),
    ),
    ...keyProblems(
      "schedule",
      schedules.map(({ id, module }) => ({ key: id, module })),
    ),
    ...schedules.flatMap((schedule) =>
      scheduleProblems(
        schedule,
        overrides.get(schedule.id),
        jobsByName.get(schedule.definition.job),
      ),
    ),
    ...registeredQueuedSubscribers(input.subscribers ?? []).flatMap((entry) =>
      queuedSubscriberProblems(entry, jobsByName, input),
    ),
  ];
  return [...new Set(problems)].sort();
}

function configuredOverrides(
  config: GatoConfig | undefined,
): ConfiguredOverride[] {
  return Object.entries(config?.modules ?? {}).flatMap(
    ([module, moduleConfig]) =>
      Object.entries(moduleConfig.schedules ?? {}).map(([id, override]) => ({
        module,
        id,
        override,
      })),
  );
}

function isOwnedSchedule(
  schedules: readonly RegisteredSchedule[],
  { module, id }: ConfiguredOverride,
): boolean {
  return schedules.some(
    (schedule) => schedule.id === id && schedule.module === module,
  );
}

function unknownScheduleProblems(
  schedules: readonly RegisteredSchedule[],
  configured: readonly ConfiguredOverride[],
): string[] {
  return configured
    .filter((entry) => !isOwnedSchedule(schedules, entry))
    .map(
      ({ module, id }) =>
        `modules.${module}.schedules.${id}: unknown schedule: ${id}`,
    )
    .sort();
}

function ownedOverrides(
  schedules: readonly RegisteredSchedule[],
  configured: readonly ConfiguredOverride[],
): Overrides {
  return new Map(
    configured
      .filter((entry) => isOwnedSchedule(schedules, entry))
      .map(({ id, override }) => [id, override]),
  );
}

function isScheduleEnabled(
  definition: ScheduleDefinition,
  override: ScheduleOverride | null | undefined,
): boolean {
  return (
    override !== null && (override?.enabled ?? definition.enabledByDefault)
  );
}

export function createJobRegistry(input: JobRegistryInput): JobRegistry {
  const jobs = registeredJobs(input);
  const schedules = registeredSchedules(input);
  const configured = configuredOverrides(input.config);
  const overrides = ownedOverrides(schedules, configured);
  const problems = registryProblems(jobs, schedules, overrides, input);
  if (problems.length > 0) {
    throw new JobRegistryError(problems);
  }
  const configProblems = unknownScheduleProblems(schedules, configured);
  if (configProblems.length > 0) {
    throw new GatoConfigError(configProblems);
  }
  const appTimezone = input.config?.timezone ?? DEFAULT_TIMEZONE;
  const jobsByName = new Map(jobs.map((job) => [job.name, job]));

  function effectiveSchedule(
    { id, module, definition }: RegisteredSchedule,
    override: ScheduleOverride,
  ): EffectiveSchedule {
    // WHY: the registry check above guarantees every schedule names a declared job.
    const job = jobsByName.get(definition.job)!;
    return {
      id,
      module,
      job: definition.job,
      scope: job.definition.scope,
      cron: override.cron ?? definition.cron,
      timezone: override.timezone ?? definition.timezone ?? appTimezone,
      settings:
        definition.settings?.parse({
          ...definition.defaultSettings,
          ...override.settings,
        }) ?? {},
    };
  }

  return {
    job: (name) => jobsByName.get(name),
    schedules: () => schedules,
    effectiveSchedules: (enabledModules) =>
      schedules
        .filter(
          (schedule) =>
            enabledModules.includes(schedule.module) &&
            isScheduleEnabled(schedule.definition, overrides.get(schedule.id)),
        )
        .map((schedule) =>
          effectiveSchedule(schedule, overrides.get(schedule.id) ?? {}),
        ),
  };
}
