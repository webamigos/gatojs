import { compareCodePoint } from "../compare.js";
import type { ModuleManifest } from "../manifest/schema.js";
import type { ProjectNames } from "./project-names.js";
import {
  repositoryOnlyWorkspaces,
  workspacesOfCommand,
} from "./repository-only.js";

type Dependencies = Record<string, string>;
type PackageJson = Record<string, unknown>;

const SECTIONS = ["dependencies", "devDependencies"] as const;
const CLI_PACKAGE = "gato-cli";

function sortedKeys(dependencies: Dependencies): Dependencies {
  return Object.fromEntries(
    Object.entries(dependencies).sort(([a], [b]) => compareCodePoint(a, b)),
  );
}

function serialize(packageJson: PackageJson): string {
  return `${JSON.stringify(packageJson, null, 2)}\n`;
}

function sumDependencies(
  manifests: ModuleManifest[],
  section: (typeof SECTIONS)[number],
): Dependencies {
  return sortedKeys(
    Object.assign({}, ...manifests.map((manifest) => manifest[section])),
  );
}

export function projectPackageJson(
  kitPackageJson: string,
  manifests: ModuleManifest[],
  names: ProjectNames,
): string {
  const packageJson = JSON.parse(kitPackageJson) as PackageJson;
  packageJson.name = names.slug;
  packageJson.version = "0.1.0";
  packageJson.dependencies = sumDependencies(manifests, "dependencies");
  packageJson.devDependencies = sumDependencies(manifests, "devDependencies");
  return applyModuleScripts(serialize(packageJson), manifests);
}

export function withCliDependency(
  packageJson: string,
  value: string | null,
): string {
  if (value === null) {
    return packageJson;
  }
  const parsed = JSON.parse(packageJson) as PackageJson;
  const existing = (parsed.devDependencies ?? {}) as Dependencies;
  parsed.devDependencies = sortedKeys({ ...existing, [CLI_PACKAGE]: value });
  return serialize(parsed);
}

export function addDependencies(
  packageJson: string,
  manifest: ModuleManifest,
): string {
  const parsed = JSON.parse(packageJson) as PackageJson;
  for (const section of SECTIONS) {
    if (Object.keys(manifest[section]).length === 0) {
      continue;
    }
    const existing = (parsed[section] ?? {}) as Dependencies;
    parsed[section] = sortedKeys({ ...manifest[section], ...existing });
  }
  return serialize(parsed);
}

export type DependencyConflict = {
  section: (typeof SECTIONS)[number];
  name: string;
  project: string;
  module: string;
};

export function dependencyConflicts(
  packageJson: string,
  manifest: ModuleManifest,
): DependencyConflict[] {
  const parsed = JSON.parse(packageJson) as PackageJson;
  return SECTIONS.flatMap((section) => {
    const existing = (parsed[section] ?? {}) as Dependencies;
    return Object.entries(manifest[section])
      .filter(
        ([name, version]) =>
          existing[name] !== undefined && existing[name] !== version,
      )
      .sort(([a], [b]) => compareCodePoint(a, b))
      .map(([name, version]) => ({
        section,
        name,
        project: existing[name] as string,
        module: version,
      }));
  });
}

export function removeDependencies(
  packageJson: string,
  removed: ModuleManifest,
  remaining: ModuleManifest[],
): string {
  const parsed = JSON.parse(packageJson) as PackageJson;
  for (const section of SECTIONS) {
    const existing = parsed[section] as Dependencies | undefined;
    if (!existing) {
      continue;
    }
    const stillNeeded = new Set(
      remaining.flatMap((manifest) => Object.keys(manifest[section])),
    );
    const next = { ...existing };
    for (const name of Object.keys(removed[section])) {
      if (!stillNeeded.has(name)) {
        delete next[name];
      }
    }
    parsed[section] = next;
  }
  return serialize(parsed);
}

type Scripts = Record<string, string>;

const VERIFY_MODULES_SCRIPT = "verify:modules";

type DeclaredScript = { owner: string; command: string };

function declaredScripts(
  manifests: ModuleManifest[],
): Map<string, DeclaredScript> {
  const declared = new Map<string, DeclaredScript>();
  for (const manifest of manifests) {
    for (const [name, command] of Object.entries(manifest.scripts)) {
      const earlier = declared.get(name);
      if (!earlier) {
        declared.set(name, { owner: manifest.name, command });
      } else if (earlier.command !== command) {
        throw new Error(
          `script ${name} is declared by modules ${earlier.owner} and ${manifest.name}`,
        );
      }
    }
  }
  return declared;
}

export function applyModuleScripts(
  packageJson: string,
  manifests: ModuleManifest[],
): string {
  const parsed = JSON.parse(packageJson) as PackageJson;
  const existing = (parsed.scripts ?? {}) as Scripts;
  const next: Scripts = { ...existing };
  let changed = false;
  for (const [name, { owner, command }] of declaredScripts(manifests)) {
    if (next[name] === undefined) {
      next[name] = command;
      changed = true;
    } else if (next[name] !== command) {
      throw new Error(
        `package.json script ${name} is owned by module ${owner}`,
      );
    }
  }
  const verify = manifests
    .map((manifest) => manifest.verify)
    .filter((command): command is string => command !== null);
  if (verify.length === 0) {
    if (VERIFY_MODULES_SCRIPT in next) {
      delete next[VERIFY_MODULES_SCRIPT];
      changed = true;
    }
  } else {
    const composed = verify.join(" && ");
    if (next[VERIFY_MODULES_SCRIPT] !== composed) {
      next[VERIFY_MODULES_SCRIPT] = composed;
      changed = true;
    }
  }
  if (!changed) {
    return packageJson;
  }
  parsed.scripts = next;
  return serialize(parsed);
}

export function removeModuleScripts(
  packageJson: string,
  removed: ModuleManifest,
  remaining: ModuleManifest[],
): string {
  const parsed = JSON.parse(packageJson) as PackageJson;
  const existing = parsed.scripts as Scripts | undefined;
  if (!existing) {
    return serialize(parsed);
  }
  const stillDeclared = new Set(
    remaining.flatMap((manifest) => Object.keys(manifest.scripts)),
  );
  const next = { ...existing };
  for (const name of Object.keys(removed.scripts)) {
    if (!stillDeclared.has(name)) {
      delete next[name];
    }
  }
  parsed.scripts = next;
  return serialize(parsed);
}

export function withoutRepositoryScripts(
  packageJson: string,
  repositoryOnly: string[],
): string {
  const parsed = JSON.parse(packageJson) as PackageJson;
  const existing = (parsed.scripts ?? {}) as Scripts;
  const isRepositoryOnly = repositoryOnlyWorkspaces(repositoryOnly);
  const next = Object.fromEntries(
    Object.entries(existing).filter(
      ([, command]) => !workspacesOfCommand(command).some(isRepositoryOnly),
    ),
  );
  if (Object.keys(next).length === Object.keys(existing).length) {
    return packageJson;
  }
  parsed.scripts = next;
  return serialize(parsed);
}

export function stripUninstalledModuleScripts(
  packageJson: string,
  installed: ModuleManifest[],
  catalog: ModuleManifest[],
): string {
  const parsed = JSON.parse(packageJson) as PackageJson;
  const existing = parsed.scripts as Scripts | undefined;
  if (!existing) {
    return packageJson;
  }
  const installedNames = new Set(
    installed.flatMap((manifest) => Object.keys(manifest.scripts)),
  );
  const catalogNames = new Set(
    catalog.flatMap((manifest) => Object.keys(manifest.scripts)),
  );
  const next = Object.fromEntries(
    Object.entries(existing).filter(
      ([name]) => installedNames.has(name) || !catalogNames.has(name),
    ),
  );
  if (Object.keys(next).length === Object.keys(existing).length) {
    return packageJson;
  }
  parsed.scripts = next;
  return serialize(parsed);
}
