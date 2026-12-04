import { ZodError } from "zod";

const EMPTY_PATH_LABEL = "(env)";

export function describeStartupError(error: unknown): string {
  if (error instanceof ZodError) {
    const lines = error.issues.map(
      (issue) =>
        `- ${issue.path.length === 0 ? EMPTY_PATH_LABEL : issue.path.join(".")}: ${issue.message}`,
    );
    return [
      `Invalid environment variables (${error.issues.length}):`,
      ...lines,
    ].join("\n");
  }
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}
