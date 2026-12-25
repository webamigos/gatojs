import { existsSync } from "node:fs";
import { join } from "node:path";
import { GENERATED_FILES } from "../generate/index.js";
import { GATO_STATE_PATH, readState } from "../manifest/state.js";
import type { ProjectFacts } from "./types.js";

export const GATOJS_REPOSITORY_MESSAGE =
  "gato new creates project features; in the GatoJS repository write a GatoJS module by hand: https://docs.gatojs.com/contributing/new-kit-module";

export class ScaffoldRefusal extends Error {
  name = "ScaffoldRefusal";
}

function refusalOutsideProject(projectDir: string): string | null {
  if (existsSync(join(projectDir, "gato", "gato.json"))) {
    return GATOJS_REPOSITORY_MESSAGE;
  }
  if (!existsSync(join(projectDir, GATO_STATE_PATH))) {
    return `No ${GATO_STATE_PATH} here: run npx gato new inside a GatoJS project`;
  }
  return null;
}

export async function readProjectFacts(
  projectDir: string,
): Promise<ProjectFacts> {
  const refusal = refusalOutsideProject(projectDir);
  if (refusal !== null) {
    throw new ScaffoldRefusal(refusal);
  }
  const state = await readState(projectDir);
  const gatoFiles = new Map<string, string>();
  for (const [key, entry] of Object.entries(state.modules)) {
    for (const file of Object.keys(entry.files)) {
      gatoFiles.set(file, key);
    }
  }
  return { projectDir, state, gatoFiles, generatedFiles: GENERATED_FILES };
}
