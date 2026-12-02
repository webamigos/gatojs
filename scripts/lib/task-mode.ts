export type TaskMode = "light" | "strict";

export class TaskModeError extends Error {
  name = "TaskModeError";
}

const TASK_MODE_LINE = /^(?:[-*] )?task mode:\s*(.*)$/i;

function toTaskMode(value: string): TaskMode {
  const normalized = value.trim().toLowerCase();
  if (normalized === "light" || normalized === "strict") {
    return normalized;
  }
  throw new TaskModeError(
    `AGENTS.project.md: unknown task mode "${value.trim()}"; use light or strict`,
  );
}

export function parseTaskModeLine(agentsProject: string): TaskMode | undefined {
  const modes: TaskMode[] = [];
  for (const line of agentsProject.split("\n")) {
    const match = TASK_MODE_LINE.exec(line.trim());
    if (match) {
      modes.push(toTaskMode(match[1]));
    }
  }
  const distinct = [...new Set(modes)];
  if (distinct.length > 1) {
    throw new TaskModeError(
      `AGENTS.project.md names more than one task mode (${distinct.join(", ")}); keep one line`,
    );
  }
  return distinct[0];
}

export function resolveTaskMode(input: {
  isGatoRepository: boolean;
  agentsProject: string | undefined;
}): TaskMode {
  if (input.isGatoRepository) {
    return "strict";
  }
  if (input.agentsProject === undefined) {
    return "light";
  }
  return parseTaskModeLine(input.agentsProject) ?? "light";
}
