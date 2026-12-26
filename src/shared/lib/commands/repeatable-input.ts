import { isDeepStrictEqual } from "node:util";
import { logger } from "@/shared/lib/logger";
import {
  CommandError,
  type CommandInput,
  type CommandSchema,
} from "./define-command";

interface CommandWithInput {
  key: string;
  input: CommandSchema;
}

const warnedKeys = new Set<string>();

function parseAgain(schema: CommandSchema, output: CommandInput) {
  try {
    return schema.safeParse(output);
  } catch {
    // WHY: the author's transform can throw on its own output, and its message can hold the input.
    return null;
  }
}

function acceptsItsOwnOutput(
  schema: CommandSchema,
  output: CommandInput,
): boolean {
  const second = parseAgain(schema, output);
  return (
    second !== null && second.success && isDeepStrictEqual(second.data, output)
  );
}

export function repeatableInputError(
  command: CommandWithInput,
  parsed: CommandInput,
): CommandError | null {
  return acceptsItsOwnOutput(command.input, parsed)
    ? null
    : new CommandError(
        `input schema of ${command.key} does not accept its own output: move the .transform() into run`,
      );
}

export function warnOncePerCommand(key: string, message: string): void {
  if (!warnedKeys.has(key)) {
    warnedKeys.add(key);
    logger.warn(message, { command: key });
  }
}
