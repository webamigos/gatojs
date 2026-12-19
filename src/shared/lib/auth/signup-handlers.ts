import { logger } from "@/shared/lib/logger";
import type { ModuleEntry } from "@/shared/lib/modules/gato-config";

export type SignupMethod =
  { kind: "password" } | { kind: "social"; providerId: string };

export interface SignupHandlerInput {
  userId: string;
  organizationId: string;
  values: Readonly<Record<string, unknown>>;
  method: SignupMethod;
  invitationId: string | null;
}

export type SignupHandler = (input: SignupHandlerInput) => Promise<void>;

export function defineSignupHandler(handler: SignupHandler): SignupHandler {
  return handler;
}

export async function runSignupHandlers(input: {
  handlers: readonly ModuleEntry<SignupHandler>[];
  valuesByModule: ReadonlyMap<string, Record<string, unknown>>;
  base: Omit<SignupHandlerInput, "values">;
}): Promise<void> {
  for (const { module, value: handler } of input.handlers) {
    try {
      await handler({
        ...input.base,
        values: input.valuesByModule.get(module) ?? {},
      });
    } catch (error) {
      logger.error("[AUTH] Sign-up handler failed", {
        userId: input.base.userId,
        module,
        err: error instanceof Error ? error.name : "unknown",
      });
    }
  }
}
