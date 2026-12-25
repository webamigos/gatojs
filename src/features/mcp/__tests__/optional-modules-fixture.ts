import fs from "node:fs";
import path from "node:path";

type ModuleOff = { enabled: false };

function isInstalled(key: string): boolean {
  return fs.existsSync(
    path.join(process.cwd(), "src/features", key, "module.ts"),
  );
}

// WHY: gato.config refuses the key of a module that the project does not have.
export function optionalModulesOff(
  ...keys: readonly string[]
): Record<string, ModuleOff> {
  return Object.fromEntries(
    keys.filter(isInstalled).map((key) => [key, { enabled: false }]),
  );
}

export function modulesOfTheTestTools() {
  return {
    ...optionalModulesOff("jobs", "webhooks"),
    dashboard: { access: { roles: ["owner", "admin"] } },
    devtools: { enabled: false },
  };
}
