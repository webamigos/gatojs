import fs from "node:fs";
import path from "node:path";
import { resolveTaskMode, type TaskMode } from "./task-mode";

export function readTaskMode(root: string): TaskMode {
  const agentsProjectPath = path.join(root, "AGENTS.project.md");
  return resolveTaskMode({
    isGatoRepository: fs.existsSync(path.join(root, "gato/gato.json")),
    agentsProject: fs.existsSync(agentsProjectPath)
      ? fs.readFileSync(agentsProjectPath, "utf8")
      : undefined,
  });
}
