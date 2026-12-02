import { readTaskMode } from "./lib/read-task-mode";
import { TaskModeError } from "./lib/task-mode";

try {
  process.stdout.write(`${readTaskMode(process.cwd())}\n`);
} catch (error) {
  if (error instanceof TaskModeError) {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
  throw error;
}
