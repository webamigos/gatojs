import type { CommandEntryData } from "@/shared/lib/devtools/kinds";
import { devtoolsProbe } from "@/shared/lib/devtools/probe";
import {
  snapshot,
  summarizeThrown,
  type ThrownSummary,
} from "@/shared/lib/devtools/safe-copy";
import type { OperationResult } from "@/shared/types/common";
import type { Command, CommandInput, CommandSchema } from "./define-command";
import type { EventName } from "@/shared/lib/events/define-events";

type TracedCommand = Command<
  CommandSchema,
  OperationResult<unknown>,
  EventName
>;

interface TracedSession {
  userId: string;
  organizationId?: string;
  serviceMode?: boolean;
}

type RecordedStep = CommandEntryData["steps"][number];

export interface CommandTrace {
  step<T>(
    name: string,
    run: () => T | Promise<T>,
    changedBy?: (value: T) => boolean,
  ): T | Promise<T>;
  session(context: TracedSession): void;
  confirmed(): void;
  parsed(input: CommandInput): void;
  rejectedAt(step: string): void;
  thrown(error: unknown): void;
  failedStep(): string | null;
  record(result: OperationResult<unknown>): void;
}

export function createFailedStepTrace(): CommandTrace {
  let failedAt: string | null = null;

  return {
    async step(name, run) {
      try {
        return await run();
      } catch (error) {
        failedAt = name;
        throw error;
      }
    },
    session: () => undefined,
    confirmed: () => undefined,
    parsed: () => undefined,
    rejectedAt: () => undefined,
    thrown: () => undefined,
    failedStep: () => failedAt,
    record: () => undefined,
  };
}

function timedStep(
  name: string,
  startedAt: number,
  changed?: boolean,
): RecordedStep {
  return { name, durationMs: performance.now() - startedAt, changed };
}

export function createCommandTrace(command: TracedCommand): CommandTrace {
  const steps: RecordedStep[] = [];
  let session: TracedSession | null = null;
  let confirmationPassed = false;
  let input: unknown = null;
  let failedAt: string | null = null;
  let thrown: ThrownSummary | null = null;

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
      input = snapshot(parsedInput);
    },
    rejectedAt(step) {
      failedAt = step;
    },
    thrown(error) {
      thrown = summarizeThrown(error);
    },
    failedStep: () => failedAt,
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
