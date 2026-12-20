import dotenv from "dotenv";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { confirmReset, parseArgs } from "./args";
import { composeProjectName } from "./compose-project";
import { prepareEnv } from "./env-file";
import { pickPorts } from "./ports";
import { schemaCommand } from "./schema";
import {
  hasWorker,
  installedModules,
  servicesFor,
  type ModuleState,
} from "./services";
import { urlLines } from "./urls";
import { devPort } from "../../dev";

export type Child = { name: string; command: string; args: string[] };

export type DevLocalDeps = {
  root: string;
  slug: string;
  env: Record<string, string | undefined>;
  isFree: (port: number) => Promise<boolean>;
  compose: (args: string[], env?: Record<string, string>) => Promise<number>;
  schema: (args: string[]) => Promise<number>;
  start: (children: Child[]) => Promise<number>;
  ask: (question: string) => Promise<string>;
  log: (message: string) => void;
  error: (message: string) => void;
};

const DOCKER_FAILURE =
  "Docker is not running or Compose failed: start Docker and run the command again";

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

async function up(deps: DevLocalDeps, project: string): Promise<number> {
  const state = JSON.parse(
    readFileSync(join(deps.root, ".gato/state.json"), "utf8"),
  ) as ModuleState;
  const modules = installedModules(state);
  const fileEnv = readEnvFile(deps.root);
  const merged = { ...fileEnv, ...deps.env };
  const services = servicesFor(modules, merged);
  const ports = await pickPorts(merged, services, deps.isFree);
  prepareEnv(deps.root, ports);

  const composeEnv = Object.fromEntries(
    Object.entries(ports).map(([key, value]) => [key, String(value)]),
  );
  const composeCode = await deps.compose(
    ["-p", project, "up", "-d", "--wait", ...services],
    composeEnv,
  );
  if (composeCode !== 0) {
    deps.error(DOCKER_FAILURE);
    return 1;
  }

  const schemaCode = await deps.schema(
    schemaCommand(listMigrations(deps.root)),
  );
  if (schemaCode !== 0) {
    deps.error("Applying the database schema failed");
    return 1;
  }

  const preparedEnv = readEnvFile(deps.root);
  const appUrl = preparedEnv.APP_URL ?? "http://localhost:3000";
  urlLines(ports, appUrl, modules).forEach((line) => deps.log(line));

  const appPort = devPort({
    args: [],
    env: { ...preparedEnv, ...deps.env },
  });
  const children: Child[] = [
    {
      name: "app",
      command: "npx",
      args: ["next", "dev", "--port", String(appPort)],
    },
  ];
  if (hasWorker(modules)) {
    children.push({
      name: "worker",
      command: "npm",
      args: ["run", "worker:dev"],
    });
  }
  return deps.start(children);
}

async function reset(
  deps: DevLocalDeps,
  project: string,
  yes: boolean,
): Promise<number> {
  if (!yes) {
    const answer = await deps.ask(
      `Delete the local database and uploads volumes of ${project}? [y/N]`,
    );
    if (!confirmReset(answer)) {
      return 1;
    }
  }
  return deps.compose(["-p", project, "down", "-v"]);
}

export async function runDevLocal(
  argv: string[],
  deps: DevLocalDeps,
): Promise<number> {
  try {
    const args = parseArgs(argv);
    const project = composeProjectName(deps.slug);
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
