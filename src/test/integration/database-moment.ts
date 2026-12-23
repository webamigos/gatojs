import { Prisma } from "@/generated/prisma/client";

type Client = "app" | "auth";

interface DatabaseCall {
  client: Client;
  model: string;
  operation: string;
  data: Record<string, unknown>;
}

export interface DatabaseMoment {
  when: "before" | "after";
  matches(call: DatabaseCall): boolean;
}

interface ArmedMoment extends DatabaseMoment {
  change: () => Promise<void>;
}

let armed: ArmedMoment | null = null;

function dataOf(args: unknown): Record<string, unknown> {
  const { data } = (args ?? {}) as { data?: Record<string, unknown> };
  return data ?? {};
}

async function runArmed(
  when: DatabaseMoment["when"],
  call: DatabaseCall,
): Promise<void> {
  if (armed === null || armed.when !== when || !armed.matches(call)) {
    return;
  }
  const { change } = armed;
  armed = null;
  await change();
}

// WHY: the change runs once, inside the first matching call of a request, so the order of two
// requests is forced without waiting for a time.
export function atDatabaseMoment(
  moment: DatabaseMoment,
  change: () => Promise<void>,
): void {
  armed = { ...moment, change };
}

export function clearDatabaseMoment(): void {
  armed = null;
}

export function databaseMomentExtension(client: Client) {
  return Prisma.defineExtension({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const call = { client, model, operation, data: dataOf(args) };
          await runArmed("before", call);
          const result = await query(args);
          await runArmed("after", call);
          return result;
        },
      },
    },
  });
}

export const NEW_SESSION_STORED: DatabaseMoment = {
  when: "before",
  matches: ({ client, model, operation }) =>
    client === "auth" && model === "Session" && operation.startsWith("create"),
};

export const NEW_PASSWORD_STORED: DatabaseMoment = {
  when: "before",
  matches: ({ client, model, operation }) =>
    client === "auth" && model === "Account" && operation.startsWith("update"),
};

export const FACTOR_READ: DatabaseMoment = {
  when: "after",
  matches: ({ client, model, operation }) =>
    client === "auth" && model === "TwoFactor" && operation.startsWith("find"),
};

export const FACTOR_CONFIRMED: DatabaseMoment = {
  when: "before",
  matches: ({ client, model, operation, data }) =>
    client === "auth" &&
    model === "TwoFactor" &&
    operation.startsWith("update") &&
    data.verified === true,
};

export const CODE_RESERVED: DatabaseMoment = {
  when: "after",
  matches: ({ model, operation, data }) =>
    model === "Verification" &&
    operation.startsWith("create") &&
    typeof data.identifier === "string" &&
    data.identifier.startsWith("two-factor-code:"),
};

function isResetCleanUp({ client, model, operation }: DatabaseCall): boolean {
  return (
    client === "app" &&
    operation === "deleteMany" &&
    (model === "Session" || model === "Verification")
  );
}

export const BEFORE_RESET_CLEAN_UP: DatabaseMoment = {
  when: "before",
  matches: isResetCleanUp,
};

export const BETWEEN_RESET_CLEAN_UPS: DatabaseMoment = {
  when: "after",
  matches: isResetCleanUp,
};
