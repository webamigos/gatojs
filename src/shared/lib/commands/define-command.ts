import { globalRegistry, type z } from "zod";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { SelfContext } from "@/shared/lib/auth/self-context";
import type {
  EventName,
  EventPayload,
  OriginOf,
  UserEventOrigin,
} from "@/shared/lib/events/define-events";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import {
  enabledModuleEntries,
  type GatoConfig,
  type ModuleEntry,
} from "@/shared/lib/modules/gato-config";
import type { OperationResult } from "@/shared/types/common";
import { isDeclaredCodeShape } from "./error-code-shape";

export type OrganizationCommandAccess = "member" | "module" | "global-admin";

export type CommandAccess = OrganizationCommandAccess | "self";

export type CommandSchema = z.ZodObject<
  z.core.$ZodShape,
  z.core.$ZodObjectConfig
>;

export type CommandInput = Record<string, unknown>;

export type CommandContext = Readonly<OrgContext>;

export type UserEventName = {
  [N in EventName]: OriginOf<N> extends UserEventOrigin ? N : never;
}[EventName];

export interface CommandEmitOptions {
  tx: unknown;
}

export interface CommandEmit<E extends EventName> {
  <N extends E>(name: N, payload: EventPayload<N>): void;
  <N extends E>(
    name: N,
    payload: EventPayload<N>,
    options: CommandEmitOptions,
  ): Promise<void>;
}

interface CommandDefinitionBase<S extends CommandSchema, E extends EventName> {
  key: string;
  module: string;
  input: S;
  failureCode?: string;
  deniedCode?: string;
  invalidInputCode?: (error: z.ZodError) => string;
  failureMessage?: string;
  deniedMessage?: string;
  invalidInputMessage?: (error: z.ZodError) => string;
  events?: readonly E[];
  translateResult?: <T extends OperationResult<unknown>>(
    result: T,
  ) => Promise<T>;
}

export interface OrganizationCommandDefinition<
  S extends CommandSchema,
  R extends OperationResult<unknown>,
  E extends EventName = never,
> extends CommandDefinitionBase<S, E> {
  access: OrganizationCommandAccess;
  permission?: string;
  blockedWhenImpersonating?: boolean;
  run(
    input: z.output<S>,
    context: CommandContext,
    emit: CommandEmit<E>,
  ): Promise<R>;
}

export interface SelfCommandDefinition<
  S extends CommandSchema,
  R extends OperationResult<unknown>,
  E extends EventName = never,
> extends CommandDefinitionBase<S, E> {
  access: "self";
  permission?: undefined;
  blockedWhenImpersonating: boolean;
  events?: readonly (E & UserEventName)[];
  run(
    input: z.output<S>,
    context: SelfContext,
    emit: CommandEmit<E>,
  ): Promise<R>;
}

export type CommandDefinition<
  S extends CommandSchema,
  R extends OperationResult<unknown>,
  E extends EventName = never,
> = OrganizationCommandDefinition<S, R, E> | SelfCommandDefinition<S, R, E>;

type CommandFailure =
  { failureCode: string } | { failureCode?: undefined; failureMessage: string };

export type Command<
  S extends CommandSchema,
  R extends OperationResult<unknown>,
  E extends EventName = never,
> = Readonly<CommandDefinition<S, R, E> & CommandFailure>;

export interface CommandHook {
  id: string;
  scope?: undefined;
  before(
    input: CommandInput,
    context: CommandContext,
  ): CommandInput | void | Promise<CommandInput | void>;
}

export interface SelfCommandHook {
  id: string;
  scope: "self";
  before(
    input: CommandInput,
    context: SelfContext,
  ): CommandInput | void | Promise<CommandInput | void>;
}

export type AnyCommandHook = CommandHook | SelfCommandHook;

// WHY: the optional scope on the list keeps `scope` a discriminant of the whole union, so an
// inline `before` still infers its context.
type CommandHookList = readonly AnyCommandHook[] & {
  readonly scope?: undefined;
};

export type CommandHookMap = Record<string, AnyCommandHook | CommandHookList>;

export interface AnyRegisteredCommandHook {
  module: string;
  command: string;
  hook: AnyCommandHook;
}

export interface RegisteredCommandHook extends AnyRegisteredCommandHook {
  hook: CommandHook;
}

export interface CommandHookRegistryInput {
  modules: readonly ModuleDef[];
  hooks: readonly ModuleEntry<CommandHookMap>[];
}

export class CommandError extends Error {
  name = "CommandError";
}

const ORGANIZATION_ID = "organizationId";

export function hasModulePrefix(key: string, module: string): boolean {
  const prefix = `${module}.`;
  return key.startsWith(prefix) && key.length > prefix.length;
}

function assertErrorCodes(
  definition: Pick<
    CommandDefinition<CommandSchema, OperationResult<unknown>>,
    "key" | "module" | "failureCode" | "deniedCode" | "failureMessage"
  >,
): void {
  if (
    definition.failureCode === undefined &&
    definition.failureMessage === undefined
  ) {
    throw new CommandError(
      `command ${definition.key} needs failureCode or failureMessage`,
    );
  }
  for (const code of [definition.failureCode, definition.deniedCode]) {
    if (code !== undefined && !isDeclaredCodeShape(code, definition.module)) {
      throw new CommandError(
        `error code is not owned by module ${definition.module}: ${code}`,
      );
    }
  }
}

function assertSelfDefinition({
  key,
  permission,
  input,
  blockedWhenImpersonating,
}: {
  key: string;
  permission?: string;
  input: CommandSchema;
  blockedWhenImpersonating?: boolean;
}): void {
  if (permission !== undefined) {
    throw new CommandError(`self command ${key} must not declare a permission`);
  }
  if (takesOrganizationId(input)) {
    throw new CommandError(`self command ${key} must not take organizationId`);
  }
  if (letsUnknownKeysThrough(input)) {
    throw new CommandError(
      `self command ${key} must not let unknown input keys through`,
    );
  }
  const [field] = organizationScopedKeys(input);
  if (field !== undefined) {
    throw new CommandError(
      `self command ${key} must not take an organization-scoped field: ${field}`,
    );
  }
  if (blockedWhenImpersonating === undefined) {
    throw new CommandError(
      `self command ${key} must set blockedWhenImpersonating`,
    );
  }
}

export function defineCommand<
  S extends CommandSchema,
  R extends OperationResult<unknown>,
  const E extends EventName = never,
>(definition: CommandDefinition<S, R, E>): Command<S, R, E> {
  if (!hasModulePrefix(definition.key, definition.module)) {
    throw new CommandError(
      `command keys must start with "${definition.module}.": ${definition.key}`,
    );
  }
  assertErrorCodes(definition);
  assertMarksReachable(definition.input);
  if (definition.access === "self") {
    assertSelfDefinition(definition);
  }
  return Object.freeze({ ...definition }) as Command<S, R, E>;
}

export function defineCommandHooks<const M extends CommandHookMap>(map: M): M {
  return map;
}

function isHookList(
  value: AnyCommandHook | CommandHookList,
): value is CommandHookList {
  return Array.isArray(value);
}

function byId(left: AnyRegisteredCommandHook, right: AnyRegisteredCommandHook) {
  return left.hook.id < right.hook.id ? -1 : 1;
}

function entryHooks(
  entry: ModuleEntry<CommandHookMap>,
): AnyRegisteredCommandHook[] {
  return Object.entries(entry.value).flatMap(([command, value]) =>
    (isHookList(value) ? [...value] : [value])
      .map((hook) => ({ module: entry.module, command, hook }))
      .sort(byId),
  );
}

function repeated(values: readonly string[]): string[] {
  return [
    ...new Set(
      values.filter((value, index) => values.indexOf(value) !== index),
    ),
  ];
}

function declaredCommands(
  modules: readonly ModuleDef[],
): { module: string; key: string }[] {
  return modules.flatMap((moduleDef) =>
    (moduleDef.commands ?? []).map((key) => ({ module: moduleDef.key, key })),
  );
}

function registryProblems(
  commands: readonly { module: string; key: string }[],
  hooks: readonly AnyRegisteredCommandHook[],
): string[] {
  const known = new Set(commands.map(({ key }) => key));
  return [
    ...commands
      .filter(({ module, key }) => !hasModulePrefix(key, module))
      .map(
        ({ module, key }) =>
          `command keys must start with "${module}.": ${key}`,
      ),
    ...repeated(commands.map(({ key }) => key)).map(
      (key) => `duplicate command: ${key}`,
    ),
    ...hooks
      .filter(({ module, hook }) => !hasModulePrefix(hook.id, module))
      .map(
        ({ module, hook }) =>
          `command hook ids must start with "${module}.": ${hook.id}`,
      ),
    ...repeated(hooks.map(({ hook }) => hook.id)).map(
      (id) => `duplicate command hook: ${id}`,
    ),
    ...[
      ...new Set(
        hooks
          .map(({ command }) => command)
          .filter((command) => !known.has(command)),
      ),
    ].map((command) => `unknown command: ${command}`),
  ];
}

export function commandHookRegistry(
  { modules, hooks }: CommandHookRegistryInput,
  config: GatoConfig,
): readonly AnyRegisteredCommandHook[] {
  const problems = registryProblems(
    declaredCommands(modules),
    hooks.flatMap(entryHooks),
  );
  if (problems.length > 0) {
    throw new CommandError(problems.join("\n"));
  }
  return enabledModuleEntries(hooks, config).flatMap(entryHooks);
}

type Schema = z.core.$ZodType;

const FOLLOWED_PARTS = [
  "innerType",
  "in",
  "out",
  "options",
  "left",
  "right",
] as const;

function isSchema(value: unknown): value is Schema {
  return typeof value === "object" && value !== null && "_zod" in value;
}

function schemasIn(value: unknown): Schema[] {
  if (isSchema(value)) {
    return [value];
  }
  return typeof value === "object" && value !== null
    ? Object.values(value).filter(isSchema)
    : [];
}

function lazyTarget(schema: Schema): Schema[] {
  const { innerType } = schema._zod as { innerType?: unknown };
  return isSchema(innerType) ? [innerType] : [];
}

function partsOf(schema: Schema, followedOnly: boolean): Schema[] {
  const def = schema._zod.def as unknown as Record<string, unknown>;
  const values = followedOnly
    ? FOLLOWED_PARTS.map((part) => def[part])
    : Object.values(def);
  return [...lazyTarget(schema), ...values.flatMap(schemasIn)];
}

function isMark(schema: Schema): boolean {
  return globalRegistry.get(schema)?.organizationScoped === true;
}

function reachableSchemas(root: Schema, followedOnly: boolean): Schema[] {
  const visited = new Set<Schema>();
  const visit = (schema: Schema): void => {
    if (visited.has(schema)) {
      return;
    }
    visited.add(schema);
    partsOf(schema, followedOnly).forEach(visit);
  };
  visit(root);
  return [...visited];
}

function marksIn(root: Schema, followedOnly: boolean): Set<Schema> {
  return new Set(reachableSchemas(root, followedOnly).filter(isMark));
}

function hasOrganizationIdKey(schema: Schema): boolean {
  const { shape } = schema._zod.def as { shape?: z.core.$ZodShape };
  return shape !== undefined && ORGANIZATION_ID in shape;
}

function takesOrganizationId(input: CommandSchema): boolean {
  return reachableSchemas(input, false).some(hasOrganizationIdKey);
}

function letsUnknownKeysThrough(input: CommandSchema): boolean {
  const { catchall } = input._zod.def;
  return catchall !== undefined && catchall._zod.def.type !== "never";
}

function isMarked(field: Schema): boolean {
  return marksIn(field, true).size > 0;
}

function hasUnreachableMark(field: Schema): boolean {
  const reachable = marksIn(field, true);
  return [...marksIn(field, false)].some((mark) => !reachable.has(mark));
}

function assertMarksReachable(schema: CommandSchema): void {
  const field = Object.entries(schema.shape).find(([, value]) =>
    hasUnreachableMark(value),
  );
  if (field !== undefined) {
    throw new CommandError(
      `organizationScoped mark is not reachable: ${field[0]}`,
    );
  }
}

export function organizationScopedKeys(schema: CommandSchema): string[] {
  return Object.entries(schema.shape)
    .filter(([key, field]) => key === ORGANIZATION_ID || isMarked(field))
    .map(([key]) => key);
}
