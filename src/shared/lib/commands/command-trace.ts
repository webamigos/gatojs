import type { CommandEntryData } from "@/shared/lib/devtools/kinds";
import { devtoolsProbe } from "@/shared/lib/devtools/probe";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { OperationResult } from "@/shared/types/common";
import type { Command, CommandInput, CommandSchema } from "./define-command";
import type { EventName } from "@/shared/lib/events/define-events";

type TracedCommand = Command<
  CommandSchema,
  OperationResult<unknown>,
  EventName
>;

type RecordedStep = CommandEntryData["steps"][number];

export interface CommandTrace {
  step<T>(
    name: string,
    run: () => T | Promise<T>,
    changedBy?: (value: T) => boolean,
  ): T | Promise<T>;
  session(context: OrgContext): void;
  confirmed(): void;
  parsed(input: CommandInput): void;
  rejectedAt(step: string): void;
  thrown(error: unknown): void;
  record(result: OperationResult<unknown>): void;
}

export const NO_COMMAND_TRACE: CommandTrace = {
  step: (_name, run) => run(),
  session: () => undefined,
  confirmed: () => undefined,
  parsed: () => undefined,
  rejectedAt: () => undefined,
  thrown: () => undefined,
  record: () => undefined,
};

function timedStep(
  name: string,
  startedAt: number,
  changed?: boolean,
): RecordedStep {
  return { name, durationMs: performance.now() - startedAt, changed };
}

function thrownSummary(error: unknown): { name: string; message: string } {
  return error instanceof Error
    ? { name: error.name, message: error.message }
    : { name: "Error", message: String(error) };
}

export function createCommandTrace(command: TracedCommand): CommandTrace {
  const steps: RecordedStep[] = [];
  let session: OrgContext | null = null;
  let confirmationPassed = false;
  let input: CommandInput | null = null;
  let failedAt: string | null = null;
  let thrown: { name: string; message: string } | null = null;

  return {
    async step(name, run, changedBy) {
      const startedAt = performance.now();
      try {
        const value = await run();
        steps.push(timedStep(name, startedAt, changedBy?.(value)));
        return value;
      } catch (error) {
        steps.push(timedStep(name, startedAt));
        failedAt = name;
        throw error;
      }
    },
    session(context) {
      session = context;
    },
    confirmed() {
      confirmationPassed = true;
    },
    parsed(parsedInput) {
      input = parsedInput;
    },
    rejectedAt(step) {
      failedAt = step;
    },
    thrown(error) {
      thrown = thrownSummary(error);
    },
    record(result) {
      devtoolsProbe.record("command", () => ({
        key: command.key,
        module: command.module,
        access: command.access === "member" ? "session" : command.access,
        permission: command.permission ?? null,
        input,
        confirmationPassed,
        serviceMode: session?.serviceMode ?? false,
        steps: steps.map((recorded) => ({ ...recorded })),
        success: result.success,
        code: result.code ?? null,
        error: result.error ?? null,
        thrown,
        failedAt,
        organizationId: session?.organizationId ?? null,
        userId: session?.userId ?? null,
      }));
    },
  };
}
