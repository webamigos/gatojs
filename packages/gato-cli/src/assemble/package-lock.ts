import {
  isWorkspace,
  neededBy,
  type LockedPackages,
} from "./locked-packages.js";
import type { ProjectNames } from "./project-names.js";
import { repositoryOnlyWorkspaces } from "./repository-only.js";

type PackageLock = {
  name?: unknown;
  version?: unknown;
  packages?: LockedPackages;
} & Record<string, unknown>;

const PROJECT_VERSION = "0.1.0";
const ROOT = "";

function withoutRepositoryOnly(
  packages: LockedPackages,
  isRepositoryOnly: (path: string) => boolean,
): LockedPackages {
  const removed = new Set(Object.keys(packages).filter(isRepositoryOnly));
  const remaining = Object.entries(packages).filter(
    ([path, { resolved }]) =>
      !removed.has(path) && !removed.has(resolved as string),
  );
  const neededByRemoved = neededBy(packages, [...removed]);
  const neededByProject = neededBy(
    packages,
    remaining
      .filter(
        ([path, entry]) =>
          isWorkspace(path, entry) || !neededByRemoved.has(path),
      )
      .map(([path]) => path),
  );
  return Object.fromEntries(
    remaining.filter(
      ([path]) => !neededByRemoved.has(path) || neededByProject.has(path),
    ),
  );
}

export function projectPackageLock(
  kitLock: string,
  input: { kitOnly: string[]; names: ProjectNames },
): string {
  const lock = JSON.parse(kitLock) as PackageLock;
  lock.name = input.names.slug;
  if (lock.version !== undefined) {
    lock.version = PROJECT_VERSION;
  }
  if (lock.packages !== undefined) {
    const packages = withoutRepositoryOnly(
      lock.packages,
      repositoryOnlyWorkspaces(input.kitOnly),
    );
    const root = packages[ROOT];
    if (root !== undefined) {
      packages[ROOT] = {
        ...root,
        name: input.names.slug,
        version: PROJECT_VERSION,
      };
    }
    lock.packages = packages;
  }
  return `${JSON.stringify(lock, null, 2)}\n`;
}
