import { ZodError } from "zod";

const EMPTY_PATH_LABEL = "(env)";

interface PortInUseError extends NodeJS.ErrnoException {
  port: number;
}

function isPortInUse(error: unknown): error is PortInUseError {
  return (
    error instanceof Error &&
    "port" in error &&
    (error as NodeJS.ErrnoException).code === "EADDRINUSE" &&
    (error as NodeJS.ErrnoException).syscall === "listen"
  );
}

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
  if (isPortInUse(error)) {
    return `Port ${error.port} is in use. Set JOBS_WORKER_PORT in .env to a free port.`;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}
