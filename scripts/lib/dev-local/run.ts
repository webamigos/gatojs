import dotenv from "dotenv";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { planAppPorts } from "./app-ports";
import { confirmReset, parseArgs } from "./args";
import { composeProjectName } from "./compose-project";
import { planDevProcesses } from "./dev-processes-plan";
import { prepareEnv, writeComposeProjectName } from "./env-file";
import { emptyFolders, localDataFolders } from "./local-data";
import { composePorts, pickPorts } from "./ports";
import { devProcessProblems } from "./processes";
import { schemaPlan } from "./schema";
import {
  hasWorker,
  installedModules,
  servicesFor,
  type ModuleState,
} from "./services";
import { urlLines } from "./urls";
import {
  GatoConfigError,
  type GatoConfig,
} from "../../../src/shared/lib/modules/gato-config";
import type { GatoDevProcess } from "../../../src/shared/lib/modules/gato-config-dev";

export type Child = {
  name: string;
  command: string;
  args: string[];
  cwd?: string;
  env?: Record<string, string | undefined>;
};

export type DevLocalDeps = {
  root: string;
  slug: string;
  env: Record<string, string | undefined>;
  isFree: (port: number) => Promise<boolean>;
  dockerRunning: () => Promise<boolean>;
  containersUsing: (path: string) => Promise<string[]>;
  compose: (args: string[], env?: Record<string, string>) => Promise<number>;
  databaseIsEmpty: () => Promise<boolean>;
  schema: (args: string[]) => Promise<number>;
  loadConfig: () => Promise<GatoConfig>;
  start: (children: Child[]) => Promise<number>;
  ask: (question: string) => Promise<string>;
  log: (message: string) => void;
  error: (message: string) => void;
};

const DOCKER_NOT_RUNNING =
  "Docker is not running: start Docker and run the command again.";

const CONTAINER_ROOT = "/project";

// WHY: `find` would also delete the files of a folder mounted inside the data,
// and those can live outside the project.
const EMPTY_FOLDERS_SCRIPT = `if grep " ${CONTAINER_ROOT}/volumes/" /proc/self/mountinfo; then echo "Another folder is mounted inside the local data: unmount it first." >&2; exit 1; fi; find "$@" -mindepth 1 -delete`;

const COMPOSE_FAILURE =
  "docker compose up failed (see its output above). If a port is busy, change DB_PORT, MAILPIT_UI_PORT, MAILPIT_SMTP_PORT or REDIS_PORT in .env, and the same port in DATABASE_URL, SMTP_URL or REDIS_URL.";

const SCHEMA_FAILURE = "Applying the database schema failed";

const DEPLOY_FAILURE = `${SCHEMA_FAILURE}. If Prisma printed P3005, this database was made without migrations. To keep the data, mark each migration whose tables already exist: npx prisma migrate resolve --applied <name>. To start again with an empty database: npm run dev:local -- --reset.`;

function readEnvFile(root: string): Record<string, string> {
  const source = [".env", ".env.example"]
    .map((name) => join(root, name))
    .find((path) => existsSync(path));
  return source === undefined ? {} : dotenv.parse(readFileSync(source));
}

function listMigrations(root: string): string[] {
  const directory = join(root, "prisma/migrations");
  if (!existsSync(directory)) {
    return [];
  }
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

function projectConfigured(env: Record<string, string | undefined>): boolean {
  return (
    env.COMPOSE_PROJECT_NAME !== undefined && env.COMPOSE_PROJECT_NAME !== ""
  );
}

function mergedEnv(deps: DevLocalDeps): Record<string, string | undefined> {
  return { ...readEnvFile(deps.root), ...deps.env };
}

async function loadDevProcesses(
  deps: DevLocalDeps,
): Promise<readonly GatoDevProcess[]> {
  const config = await deps.loadConfig();
  const problems = devProcessProblems(deps.root, config);
  if (problems.length > 0) {
    throw new GatoConfigError(problems);
  }
  return config.dev?.processes ?? [];
}

async function applySchema(deps: DevLocalDeps): Promise<boolean> {
  const migrations = listMigrations(deps.root);
  const { command, note } = await schemaPlan({
    migrations,
    isGatoRepository: existsSync(join(deps.root, "gato/gato.json")),
    databaseIsEmpty: deps.databaseIsEmpty,
  });
  if ((await deps.schema(command)) !== 0) {
    deps.error(migrations.length > 0 ? DEPLOY_FAILURE : SCHEMA_FAILURE);
    return false;
  }
  if (note !== null) {
    deps.log(note);
  }
  return true;
}

function withEnv(child: Child, env: Record<string, string>): Child {
  return Object.keys(env).length > 0 ? { ...child, env } : child;
}

async function up(deps: DevLocalDeps, project: string): Promise<number> {
  const processes = await loadDevProcesses(deps);
  if (!(await deps.dockerRunning())) {
    deps.error(DOCKER_NOT_RUNNING);
    return 1;
  }
  const state = JSON.parse(
    readFileSync(join(deps.root, ".gato/state.json"), "utf8"),
  ) as ModuleState;
  const modules = installedModules(state);
  const merged = mergedEnv(deps);
  const services = servicesFor(modules, merged);
  const reusing = projectConfigured(merged);
  const ports = reusing
    ? composePorts(merged, services)
    : await pickPorts(merged, services, deps.isFree);
  const appPorts = await planAppPorts({
    env: merged,
    shellEnv: deps.env,
    hasWorker: hasWorker(modules),
    usedPorts: Object.values(ports),
    isFree: deps.isFree,
  });
  if (!reusing) {
    prepareEnv(deps.root, ports);
    writeComposeProjectName(deps.root, project);
  }

  const composeEnv = Object.fromEntries(
    Object.entries(ports).map(([key, value]) => [key, String(value)]),
  );
  const composeCode = await deps.compose(
    ["-p", project, "up", "-d", "--wait", ...services],
    composeEnv,
  );
  if (composeCode !== 0) {
    deps.error(COMPOSE_FAILURE);
    return 1;
  }

  if (!(await applySchema(deps))) {
    return 1;
  }

  const { appPort, workerPort, appUrl, appEnv, workerEnv, notes } = appPorts;
  [...notes, ...urlLines(ports, appUrl, modules)].forEach((line) =>
    deps.log(line),
  );

  const planned = await planDevProcesses({
    root: deps.root,
    processes,
    usedPorts: [
      appPort,
      ...(workerPort === null ? [] : [workerPort]),
      ...Object.values(ports),
    ],
    isFree: deps.isFree,
  });
  Object.entries(planned.urlByName).forEach(([name, url]) =>
    deps.log(`${name}: ${url}`),
  );
  const children: Child[] = [
    withEnv(
      {
        name: "app",
        command: "npx",
        args: ["next", "dev", "--port", String(appPort)],
      },
      { ...appEnv, ...planned.appEnv },
    ),
  ];
  if (hasWorker(modules)) {
    children.push(
      withEnv(
        { name: "worker", command: "npm", args: ["run", "worker:dev"] },
        { ...workerEnv, ...planned.appEnv },
      ),
    );
  }
  return deps.start([...children, ...planned.children]);
}

async function refuseFoldersInUse(
  deps: DevLocalDeps,
  folders: string[],
): Promise<void> {
  for (const folder of folders) {
    const names = await deps.containersUsing(join(deps.root, folder));
    if (names.length > 0) {
      throw new Error(
        `${folder} is used by a running container (${names.join(", ")}). Stop it and run the command again.`,
      );
    }
  }
}

// WHY: the paths do not come from the mounts of `db`, which a project may have
// moved. The whole project is mounted, so a link that replaces `volumes`
// resolves inside the container and never reaches the host.
function emptyFoldersInContainer(
  deps: DevLocalDeps,
  project: string,
  folders: string[],
): Promise<number> {
  return deps.compose([
    ...["-p", project, "run", "--rm", "--no-deps", "-T"],
    ...["--user", "0:0", "--entrypoint", "sh"],
    ...["-v", `${deps.root}:${CONTAINER_ROOT}`, "db"],
    ...["-c", EMPTY_FOLDERS_SCRIPT, "sh"],
    ...folders.map((folder) => `${CONTAINER_ROOT}/${folder}`),
  ]);
}

async function deleteLocalData(
  deps: DevLocalDeps,
  project: string,
  folders: string[],
): Promise<number> {
  const names = folders.join(", ");
  const deleted = `Deleted the local data in ${names}.`;
  if ((await emptyFolders(deps.root, folders)) === "emptied") {
    deps.log(deleted);
    return 0;
  }
  const deleteCode = await emptyFoldersInContainer(deps, project, folders);
  const downCode = await deps.compose(["-p", project, "down"]);
  if (deleteCode !== 0) {
    deps.error(
      `Deleting the local data failed (see the output above). Delete the contents of ${names} yourself.`,
    );
    return 1;
  }
  deps.log(deleted);
  return downCode;
}

async function reset(
  deps: DevLocalDeps,
  project: string,
  yes: boolean,
): Promise<number> {
  // WHY: called twice: here a link is refused before anything happens, and after
  // Compose is down it is refused again, as a folder may have changed meanwhile.
  localDataFolders(deps.root);
  if (!yes) {
    const answer = await deps.ask(
      `Delete the local data of ${project} (postgres, redis, minio and uploads in volumes)? [y/N]`,
    );
    if (!confirmReset(answer)) {
      return 1;
    }
  }
  const downCode = await deps.compose(["-p", project, "down", "-v"]);
  if (downCode !== 0) {
    return downCode;
  }
  const folders = localDataFolders(deps.root);
  await refuseFoldersInUse(deps, folders);
  return folders.length === 0 ? 0 : deleteLocalData(deps, project, folders);
}

export async function runDevLocal(
  argv: string[],
  deps: DevLocalDeps,
): Promise<number> {
  try {
    const args = parseArgs(argv);
    const project = composeProjectName(deps.slug, mergedEnv(deps));
    if (args.mode === "down") {
      return await deps.compose(["-p", project, "down"]);
    }
    if (args.mode === "reset") {
      return await reset(deps, project, args.yes);
    }
    return await up(deps, project);
  } catch (error) {
    deps.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}
