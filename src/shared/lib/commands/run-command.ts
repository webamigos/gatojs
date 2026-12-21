import { moduleCommandHooks } from "@/server-registry.generated";
import { getAdminUserOrNull } from "@/shared/lib/auth/helpers";
import { getOrgContext, type OrgContext } from "@/shared/lib/auth/org-context";
import { can, moduleByKey } from "@/shared/lib/auth/permissions";
import {
  checkModuleAccess,
  requireModuleAccess,
} from "@/shared/lib/auth/require-module-access";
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
  NO_COMMAND_TRACE,
  createCommandTrace,
  type CommandTrace,
} from "./command-trace";
import {
  CommandError,
  hasModulePrefix,
  organizationScopedKeys,
  type Command,
  type CommandContext,
  type CommandEmitOptions,
  type CommandInput,
  type CommandSchema,
  type RegisteredCommandHook,
} from "./define-command";

type AnyCommand = Command<CommandSchema, OperationResult<unknown>, EventName>;

interface RecordedEvent {
  name: EventName;
  deliver: () => Promise<unknown>;
}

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

async function sessionContext(command: AnyCommand): Promise<OrgContext> {
  if (command.access === "module") {
    return moduleContext(command);
  }
  if (command.access === "global-admin" && !(await getAdminUserOrNull())) {
    throw deniedError(command);
  }
  return getOrgContext();
}

function hooksOf(command: AnyCommand): RegisteredCommandHook[] {
  const registered: readonly RegisteredCommandHook[] = moduleCommandHooks;
  return registered.filter(
    (entry) => entry.command === command.key && isModuleEnabled(entry.module),
  );
}

async function inputAfterHooks(
  command: AnyCommand,
  input: CommandInput,
  context: CommandContext,
  trace: CommandTrace,
): Promise<CommandInput> {
  let current = input;
  for (const { hook } of hooksOf(command)) {
    const before = current;
    current =
      (await trace.step(
        `hook:${hook.id}`,
        async () => (await hook.before(before, context)) ?? before,
        (next) => next !== before,
      )) ?? current;
  }
  return current;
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

function originFor(name: EventName, context: CommandContext): EventOrigin {
  return eventScope(name) === "user"
    ? userEventOrigin(context)
    : eventOrigin(context);
}

function assertEventDeclared(command: AnyCommand, name: EventName): void {
  if (command.events?.includes(name) !== true) {
    throw new CommandError(
      `command ${command.key} does not declare event ${name}`,
    );
  }
}

function eventRecorder(
  command: AnyCommand,
  context: CommandContext,
  recorded: RecordedEvent[],
) {
  return (
    name: EventName,
    payload: unknown,
    options?: CommandEmitOptions,
  ): void | Promise<void> => {
    assertEventDeclared(command, name);
    const emit = () =>
      emitEvent(originFor(name, context), name, payload as never, options);
    if (options?.tx === undefined) {
      recorded.push({ name, deliver: emit });
      return;
    }
    return emit().then(({ afterCommit }) => {
      recorded.push({ name, deliver: afterCommit });
    });
  };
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
  const sessionCtx = await trace.step("session", () => sessionContext(command));
  trace.session(sessionCtx);
  if (
    command.blockedWhenImpersonating === true &&
    sessionCtx.impersonatedBy !== null
  ) {
    throw codedError("core.impersonation-blocked");
  }
  await trace.step("confirmation", () => {
    assertServiceModeConfirmed(sessionCtx, confirmation);
    trace.confirmed();
  });
  const parsed = await trace.step("parse", () =>
    command.input.safeParse(input),
  );
  if (!parsed.success) {
    trace.rejectedAt("parse");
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
  const original: CommandInput = { ...parsed.data };
  trace.parsed(original);
  const hooked = await inputAfterHooks(command, parsed.data, context, trace);
  const reparsed = await trace.step("reparse", () => {
    const outcome = command.input.safeParse(hooked);
    if (!outcome.success) {
      throw new CommandError(
        `before hooks returned invalid input for ${command.key}`,
      );
    }
    return outcome;
  });
  await trace.step("organization", () =>
    assertOrganizationScope(command, original, reparsed.data, context),
  );
  const recorded: RecordedEvent[] = [];
  const result = await trace.step("run", () =>
    command.run(
      reparsed.data,
      context,
      eventRecorder(command, context, recorded) as never,
    ),
  );
  if (result.success) {
    for (const { name, deliver } of recorded) {
      await trace.step(`event:${name}`, deliver);
    }
  }
  return result;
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
    : NO_COMMAND_TRACE;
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
