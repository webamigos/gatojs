export type LockEntry = Record<string, unknown> & {
  resolved?: unknown;
  link?: unknown;
};

export type LockedPackages = Record<string, LockEntry>;

const ROOT = "";
const MODULES = "node_modules";

function namesIn(section: unknown): string[] {
  return typeof section === "object" && section !== null
    ? Object.keys(section)
    : [];
}

function isOptionalPeer(entry: LockEntry, name: string): boolean {
  const meta = entry.peerDependenciesMeta as
    Record<string, { optional?: boolean }> | undefined;
  return meta?.[name]?.optional === true;
}

function neededNames(entry: LockEntry): string[] {
  return [
    ...namesIn(entry.dependencies),
    ...namesIn(entry.devDependencies),
    ...namesIn(entry.optionalDependencies),
    ...namesIn(entry.peerDependencies).filter(
      (name) => !isOptionalPeer(entry, name),
    ),
  ];
}

function installedPath(
  packages: LockedPackages,
  from: string,
  name: string,
): string | undefined {
  const folders = from === ROOT ? [] : from.split("/");
  for (let depth = folders.length; depth >= 0; depth -= 1) {
    const path = [...folders.slice(0, depth), MODULES, name].join("/");
    if (path in packages) {
      return path;
    }
  }
  return undefined;
}

export function isWorkspace(path: string, entry: LockEntry): boolean {
  return entry.link === true || !path.split("/").includes(MODULES);
}

export function neededBy(
  packages: LockedPackages,
  starts: string[],
): Set<string> {
  const needed = new Set<string>();
  const waiting = [...starts];
  for (let path = waiting.pop(); path !== undefined; path = waiting.pop()) {
    const entry = packages[path];
    if (entry === undefined || needed.has(path)) {
      continue;
    }
    needed.add(path);
    const next =
      entry.link === true
        ? [entry.resolved as string]
        : neededNames(entry).map((name) => installedPath(packages, path, name));
    waiting.push(...next.filter((found) => found !== undefined));
  }
  return needed;
}
