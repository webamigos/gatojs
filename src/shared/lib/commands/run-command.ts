import { moduleCommandHooks } from "@/server-registry.generated";
import { getAdminUserOrNull } from "@/shared/lib/auth/helpers";
import { getOrgContext, type OrgContext } from "@/shared/lib/auth/org-context";
import { can, moduleByKey } from "@/shared/lib/auth/permissions";
import {
  checkModuleAccess,
  requireModuleAccess,
} from "@/shared/lib/auth/require-module-access";
import {
  getSelfContext,
  type SelfContext,
} from "@/shared/lib/auth/self-context";
import { assertServiceModeConfirmed } from "@/shared/lib/auth/service-mode";
import { devtoolsProbe } from "@/shared/lib/devtools/probe";
import { logger } from "@/shared/lib/logger";
import { emitEvent, eventOrigin, userEventOrigin } from "@/shared/lib/events";
import type { EventName, EventOrigin } from "@/shared/lib/events/define-events";
import { eventScope } from "@/shared/lib/events/emit-event";
import {
  isModuleEnabled,
  requireModuleEnabled,
} from "@/shared/lib/modules/require-module-enabled";
import { runCommandInOrganization } from "@/shared/lib/tenant-scope/command-organization";
import type { z } from "zod";
import type { OperationResult } from "@/shared/types/common";
import { DomainError, handleCommandError } from "@/shared/utils/error-handling";
import {
  codedError,
  failure,
  isDeclaredCodeShape,
  resolveCommandResult,
} from "./command-errors";
import {
  createCommandTrace,
  createFailedStepTrace,
  type CommandTrace,
} from "./command-trace";
import {
  CommandError,
  hasModulePrefix,
  organizationScopedKeys,
  type AnyCommandHook,
  type AnyRegisteredCommandHook,
  type Command,
  type CommandContext,
  type CommandEmitOptions,
  type CommandHook,
  type CommandInput,
  type CommandSchema,
  type SelfCommandHook,
} from "./define-command";
import { repeatableInputError, warnOncePerCommand } from "./repeatable-input";

type AnyCommand = Command<CommandSchema, OperationResult<unknown>, EventName>;

type SelfCommand = Extract<AnyCommand, { access: "self" }>;

type OrganizationCommand = Exclude<AnyCommand, SelfCommand>;

interface BeforeHook<C> {
  id: string;
  before(
    input: CommandInput,
    context: C,
  ): CommandInput | void | Promise<CommandInput | void>;
}

interface RecordedEvent {
  name: EventName;
  deliver: () => Promise<unknown>;
}

type OriginResolver = (name: EventName, payload: unknown) => EventOrigin;

function deniedError(command: AnyCommand): DomainError {
  if (command.deniedCode !== undefined) {
    return codedError(command.deniedCode);
  }
  if (command.deniedMessage !== undefined) {
    return new DomainError(command.deniedMessage);
  }
  return command.failureCode === undefined
    ? new DomainError(command.failureMessage)
    : codedError(command.failureCode);
}

function fallbackResult(command: AnyCommand): OperationResult<never> {
  return command.failureCode === undefined
    ? { success: false, error: command.failureMessage }
    : failure(command.failureCode);
}

function invalidInputResult(
  command: AnyCommand,
  error: z.ZodError,
): OperationResult<never> {
  if (command.invalidInputCode !== undefined) {
    const code = command.invalidInputCode(error);
    if (isDeclaredCodeShape(code, command.module)) {
      return failure(code);
    }
    logger.error(`invalid input code rejected for ${command.key}: ${code}`, {
      code,
    });
    return fallbackResult(command);
  }
  if (command.invalidInputMessage !== undefined) {
    return { success: false, error: command.invalidInputMessage(error) };
  }
  return fallbackResult(command);
}

const commandsByKey = new Map<string, AnyCommand>();

function assertOwnedByModule(command: AnyCommand): void {
  if (!hasModulePrefix(command.key, command.module)) {
    throw new CommandError(
      `command key ${command.key} is not owned by module ${command.module}`,
    );
  }
}

function assertSingleObjectPerKey(command: AnyCommand): void {
  const known = commandsByKey.get(command.key);
  // WHY: a dev-server reload re-evaluates command files into new objects for the same key.
  if (known === undefined || process.env.NODE_ENV === "development") {
    commandsByKey.set(command.key, command);
    return;
  }
  if (known !== command) {
    throw new CommandError(`two command objects registered for ${command.key}`);
  }
}

function assertDeclared(command: AnyCommand): void {
  const declared = moduleByKey(command.module)?.commands?.includes(command.key);
  if (declared !== true) {
    throw new CommandError(
      `command not declared by module ${command.module}: ${command.key}`,
    );
  }
}

async function moduleContext(command: AnyCommand): Promise<OrgContext> {
  if (command.deniedCode === undefined) {
    return requireModuleAccess(command.module);
  }
  const context = await checkModuleAccess(command.module);
  if (context === null) {
    throw deniedError(command);
  }
  return context;
}

async function sessionContext(
  command: OrganizationCommand,
): Promise<OrgContext> {
  if (command.access === "module") {
    return moduleContext(command);
  }
  if (command.access === "global-admin" && !(await getAdminUserOrNull())) {
    throw deniedError(command);
  }
  return getOrgContext();
}

function assertNotImpersonated(
  command: AnyCommand,
  context: { impersonatedBy: string | null },
): void {
  if (
    command.blockedWhenImpersonating === true &&
    context.impersonatedBy !== null
  ) {
    throw codedError("core.impersonation-blocked");
  }
}

function enabledHooks(command: AnyCommand): AnyCommandHook[] {
  const registered: readonly AnyRegisteredCommandHook[] = moduleCommandHooks;
  return registered
    .filter(
      (entry) => entry.command === command.key && isModuleEnabled(entry.module),
    )
    .map(({ hook }) => hook);
}

function organizationHooks(command: OrganizationCommand): CommandHook[] {
  return enabledHooks(command).map((hook) => {
    if (hook.scope === "self") {
      throw new CommandError(
        `command hook ${hook.id} is a self hook; ${command.key} is not a self command`,
      );
    }
    return hook;
  });
}

function selfHooks(command: SelfCommand): SelfCommandHook[] {
  return enabledHooks(command).map((hook) => {
    if (hook.scope !== "self") {
      throw new CommandError(
        `command hook ${hook.id} is an organization hook; ${command.key} is a self command`,
      );
    }
    return hook;
  });
}

async function parseInput(
  command: AnyCommand,
  input: unknown,
  trace: CommandTrace,
) {
  const parsed = await trace.step("parse", () =>
    command.input.safeParse(input),
  );
  if (!parsed.success) {
    trace.rejectedAt("parse");
  }
  return parsed;
}

function inputWithoutHooks(
  command: AnyCommand,
  input: CommandInput,
): CommandInput {
  const error = repeatableInputError(command, input);
  if (error === null) {
    return input;
  }
  if (process.env.NODE_ENV !== "production") {
    throw error;
  }
  warnOncePerCommand(command.key, error.message);
  return input;
}

async function inputAfterHooks<C>(
  command: AnyCommand,
  hooks: readonly BeforeHook<C>[],
  input: CommandInput,
  context: C,
  trace: CommandTrace,
): Promise<CommandInput> {
  trace.parsed(input);
  if (hooks.length === 0) {
    return trace.step("reparse", () => inputWithoutHooks(command, input));
  }
  const error = repeatableInputError(command, input);
  if (error !== null) {
    trace.rejectedAt("reparse");
    throw error;
  }
  let current = input;
  for (const hook of hooks) {
    const before = current;
    current =
      (await trace.step(
        `hook:${hook.id}`,
        async () => (await hook.before(before, context)) ?? before,
        (next) => next !== before,
      )) ?? current;
  }
  return trace.step("reparse", () => {
    const outcome = command.input.safeParse(current);
    if (!outcome.success) {
      throw new CommandError(
        `before hooks returned invalid input for ${command.key}`,
      );
    }
    return outcome.data;
  });
}

function assertOrganizationScope(
  command: AnyCommand,
  before: CommandInput,
  after: CommandInput,
  context: CommandContext,
): void {
  for (const field of organizationScopedKeys(command.input)) {
    const value = after[field];
    const kept =
      value === before[field] &&
      (value === undefined || value === context.organizationId);
    if (!kept) {
      throw new CommandError(
        `organization-scoped field rejected for ${command.key}: ${field}`,
      );
    }
  }
}

function organizationCommandOrigin(
  name: EventName,
  context: CommandContext,
): EventOrigin {
  return eventScope(name) === "user"
    ? userEventOrigin(context)
    : eventOrigin(context);
}

function selfCommandOrigin(
  command: SelfCommand,
  name: EventName,
  payload: unknown,
  context: SelfContext,
): EventOrigin {
  if (eventScope(name) !== "user") {
    throw new CommandError(
      `self command ${command.key} may emit only user events: ${name}`,
    );
  }
  if ((payload as { userId?: unknown }).userId !== context.userId) {
    throw new CommandError(
      `self command ${command.key} cannot emit ${name} about another user`,
    );
  }
  return userEventOrigin(context);
}

function assertEventDeclared(command: AnyCommand, name: EventName): void {
  const events: readonly EventName[] | undefined = command.events;
  if (events?.includes(name) !== true) {
    throw new CommandError(
      `command ${command.key} does not declare event ${name}`,
    );
  }
}

function eventRecorder(
  command: AnyCommand,
  originOf: OriginResolver,
  recorded: RecordedEvent[],
) {
  return (
    name: EventName,
    payload: unknown,
    options?: CommandEmitOptions,
  ): void | Promise<void> => {
    assertEventDeclared(command, name);
    const origin = originOf(name, payload);
    const emit = () => emitEvent(origin, name, payload as never, options);
    if (options?.tx === undefined) {
      recorded.push({ name, deliver: emit });
      return;
    }
    return emit().then(({ afterCommit }) => {
      recorded.push({ name, deliver: afterCommit });
    });
  };
}

async function runAndDeliver(
  command: AnyCommand,
  originOf: OriginResolver,
  run: (emit: never) => Promise<OperationResult<unknown>>,
  trace: CommandTrace,
): Promise<OperationResult<unknown>> {
  const recorded: RecordedEvent[] = [];
  const result = await trace.step("run", () =>
    run(eventRecorder(command, originOf, recorded) as never),
  );
  if (result.success) {
    for (const { name, deliver } of recorded) {
      await trace.step(`event:${name}`, deliver);
    }
  }
  return result;
}

async function executeSelf(
  command: SelfCommand,
  input: unknown,
  trace: CommandTrace,
): Promise<OperationResult<unknown>> {
  const context = await trace.step("session", getSelfContext);
  trace.session(context);
  assertNotImpersonated(command, context);
  const parsed = await parseInput(command, input, trace);
  if (!parsed.success) {
    return invalidInputResult(command, parsed.error);
  }
  const accepted = await inputAfterHooks(
    command,
    selfHooks(command),
    parsed.data,
    context,
    trace,
  );
  return runAndDeliver(
    command,
    (name, payload) => selfCommandOrigin(command, name, payload, context),
    (emit) => command.run(accepted, context, emit),
    trace,
  );
}

async function runWithHooksAndEvents(
  command: OrganizationCommand,
  input: CommandInput,
  context: CommandContext,
  trace: CommandTrace,
): Promise<OperationResult<unknown>> {
  const original: CommandInput = { ...input };
  const accepted = await inputAfterHooks(
    command,
    organizationHooks(command),
    input,
    context,
    trace,
  );
  await trace.step("organization", () =>
    assertOrganizationScope(command, original, accepted, context),
  );
  return runAndDeliver(
    command,
    (name) => organizationCommandOrigin(name, context),
    (emit) => command.run(accepted, context, emit),
    trace,
  );
}

async function executeInOrganization(
  command: OrganizationCommand,
  input: unknown,
  confirmation: unknown,
  trace: CommandTrace,
): Promise<OperationResult<unknown>> {
  const sessionCtx = await trace.step("session", () => sessionContext(command));
  trace.session(sessionCtx);
  assertNotImpersonated(command, sessionCtx);
  await trace.step("confirmation", () => {
    assertServiceModeConfirmed(sessionCtx, confirmation);
    trace.confirmed();
  });
  const parsed = await parseInput(command, input, trace);
  if (!parsed.success) {
    return invalidInputResult(command, parsed.error);
  }
  await trace.step("permission", () => {
    if (
      command.permission !== undefined &&
      !can(sessionCtx, command.permission)
    ) {
      throw deniedError(command);
    }
  });
  const context: CommandContext = Object.freeze({ ...sessionCtx });
  return runCommandInOrganization(
    { command: command.key, organizationId: context.organizationId },
    () => runWithHooksAndEvents(command, parsed.data, context, trace),
  );
}

async function execute(
  command: AnyCommand,
  input: unknown,
  confirmation: unknown,
  trace: CommandTrace,
): Promise<OperationResult<unknown>> {
  await trace.step("module-enabled", () => {
    assertOwnedByModule(command);
    assertSingleObjectPerKey(command);
    requireModuleEnabled(command.module);
  });
  await trace.step("declared", () => assertDeclared(command));
  return command.access === "self"
    ? executeSelf(command, input, trace)
    : executeInOrganization(command, input, confirmation, trace);
}

const REFUSED_QUERY_ERRORS: readonly string[] = [
  "TenantScopeError",
  "ArchiveFilterError",
];

// WHY: production can load the guard in two copies, so instanceof misses the error of the other one.
function isRefusedQuery(error: unknown): boolean {
  return error instanceof Error && REFUSED_QUERY_ERRORS.includes(error.name);
}

async function runWithErrorHandling(
  command: AnyCommand,
  input: unknown,
  confirmation: unknown,
  trace: CommandTrace,
): Promise<OperationResult<unknown>> {
  try {
    return await execute(command, input, confirmation, trace);
  } catch (error) {
    trace.thrown(error);
    try {
      return handleCommandError(
        error,
        command.failureCode === undefined
          ? command.failureMessage
          : { code: command.failureCode },
        isRefusedQuery(error)
          ? { command: command.key, step: trace.failedStep() }
          : {},
      );
    } catch (rethrown) {
      trace.record({ success: false });
      throw rethrown;
    }
  }
}

export async function runCommand<
  S extends CommandSchema,
  R extends OperationResult<unknown>,
  E extends EventName,
>(
  command: Command<S, R, E>,
  input: unknown,
  confirmation: unknown,
): Promise<R | OperationResult<never>> {
  const anyCommand = command as unknown as AnyCommand;
  const trace = devtoolsProbe.isActive()
    ? createCommandTrace(anyCommand)
    : createFailedStepTrace();
  const result = await runWithErrorHandling(
    anyCommand,
    input,
    confirmation,
    trace,
  );
  const resolved = await resolveCommandResult(result);
  trace.record(resolved);
  const translated =
    anyCommand.translateResult === undefined
      ? resolved
      : await anyCommand.translateResult(resolved);
  return translated as R;
}
