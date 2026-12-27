import type { CliDeps } from "./cli.js";
import {
  appPortReport,
  appPublishedPort,
  busyPortsReport,
  invalidShellPorts,
  laterPortsReport,
  movedPortsReport,
  portAssignments,
  portSettings,
  portValues,
  publishedPorts,
  shellPortChanges,
  suggestFreePort,
  workerPortReport,
  workerPublishedPort,
  type PublishedPort,
} from "./compose-ports.js";
import { envEntries, setEnvValues } from "./env-file.js";

const COMMANDS: Record<string, string> = {
  PORT: "npm run dev",
  JOBS_WORKER_PORT: "npm run worker:dev",
};

type Env = Record<string, string | undefined>;

function withoutVariables(env: Env, variables: (string | null)[]): Env {
  return Object.fromEntries(
    Object.entries(env).filter(([key]) => !variables.includes(key)),
  );
}

async function busyPorts(
  deps: CliDeps,
  ports: PublishedPort[],
): Promise<PublishedPort[]> {
  const busy: PublishedPort[] = [];
  for (const published of ports) {
    if (await deps.isPortBusy(published.port)) {
      busy.push(published);
    }
  }
  return busy;
}

async function freePorts(
  deps: CliDeps,
  busy: PublishedPort[],
  ports: PublishedPort[],
): Promise<Map<number, number | null>> {
  const taken = ports.map((port) => port.port);
  const free = new Map<number, number | null>();
  for (const { port } of busy) {
    const suggestion = await suggestFreePort(port, deps.isPortBusy, taken);
    free.set(port, suggestion);
    if (suggestion !== null) {
      taken.push(suggestion);
    }
  }
  return free;
}

function warnAboutInvalidPorts(
  deps: CliDeps,
  invalid: { variable: string; value: string }[],
): void {
  for (const { variable, value } of invalid) {
    const command = COMMANDS[variable] ?? "docker compose";
    deps.ui.warn(
      `${variable}=${value} in your shell is not a port. Unset it before you run ${command}.`,
    );
  }
}

type PortsInput = {
  deps: CliDeps;
  envText: string;
  compose: string;
  profiles: string[];
  dockerStarts: boolean;
  save: (envText: string) => Promise<void>;
};

async function settleAppAndDockerPorts(input: PortsInput): Promise<boolean> {
  const { deps, envText, compose, profiles } = input;
  const portsWith = (env: Env): [PublishedPort, ...PublishedPort[]] => [
    appPublishedPort(env),
    ...publishedPorts(compose, { profiles, env }),
  ];
  const fileEnv = envEntries(envText);
  const configured = portsWith(fileEnv);
  const invalid = invalidShellPorts(configured, deps.env);
  warnAboutInvalidPorts(deps, invalid);
  const shellEnv = withoutVariables(
    deps.env,
    invalid.map(({ variable }) => variable),
  );
  const ports = portsWith({ ...fileEnv, ...shellEnv });
  const busy = await busyPorts(deps, ports);
  const free = await freePorts(deps, busy, ports);
  const chosen = shellPortChanges(
    configured,
    withoutVariables(
      shellEnv,
      busy.map(({ variable }) => variable),
    ),
  );
  const plan = { busy, free, envText, shellEnv, chosen, configured };
  const { values, unresolved } = portAssignments(plan);
  const stops = input.dockerStarts && unresolved.length > 0;
  const saved = stops ? portValues(envText, chosen) : values;
  await input.save(setEnvValues(envText, saved));
  if (chosen.length > 0) {
    const list = chosen.map(({ variable, to }) => `${variable}=${to}`);
    deps.ui.info(`Saved in .env from your shell: ${list.join(", ")}.`);
  }
  if (stops) {
    deps.error(busyPortsReport(busy, portSettings(plan)).join("\n"));
    return false;
  }
  for (const line of movedPortsReport(plan)) {
    deps.ui.info(line);
  }
  const [app] = ports;
  const later = unresolved.filter((published) => published !== app);
  if (later.length > 0) {
    deps.ui.warn(
      laterPortsReport(later, portSettings(plan, later), shellEnv).join("\n"),
    );
  }
  if (unresolved.includes(app)) {
    deps.error(
      appPortReport(app, portSettings(plan, [app]), shellEnv).join("\n"),
    );
    return false;
  }
  return true;
}

async function settleWorkerPort(
  { deps, compose, profiles, save }: PortsInput,
  envText: string,
): Promise<void> {
  const fileEnv = envEntries(envText);
  const configured = workerPublishedPort(fileEnv);
  const invalid = invalidShellPorts([configured], deps.env);
  warnAboutInvalidPorts(deps, invalid);
  const shellEnv = invalid.length === 0 ? deps.env : {};
  const worker = workerPublishedPort({
    ...fileEnv,
    JOBS_WORKER_PORT: shellEnv.JOBS_WORKER_PORT ?? fileEnv.JOBS_WORKER_PORT,
  });
  const taken = [
    appPublishedPort(fileEnv),
    ...publishedPorts(compose, { profiles, env: fileEnv }),
  ].map(({ port }) => port);
  const saveWorkerPort = (port: number) =>
    save(setEnvValues(envText, { JOBS_WORKER_PORT: `${port}` }));

  if (!taken.includes(worker.port) && !(await deps.isPortBusy(worker.port))) {
    if (worker.port !== configured.port) {
      await saveWorkerPort(worker.port);
      deps.ui.info(
        `Saved in .env from your shell: JOBS_WORKER_PORT=${worker.port}.`,
      );
    }
    return;
  }
  const free = await suggestFreePort(worker.port, deps.isPortBusy, taken);
  const plan = {
    busy: [worker],
    free: new Map([[worker.port, free]]),
    envText,
    shellEnv,
  };
  if (free === null || shellEnv.JOBS_WORKER_PORT !== undefined) {
    deps.ui.warn(workerPortReport(worker, shellEnv).join("\n"));
    return;
  }
  await saveWorkerPort(free);
  for (const line of movedPortsReport(plan)) {
    deps.ui.info(line);
  }
}

export async function settlePorts(
  input: PortsInput & { hasWorker: boolean },
): Promise<boolean> {
  let envText = input.envText;
  const areSettled = await settleAppAndDockerPorts({
    ...input,
    save: async (text) => {
      envText = text;
      await input.save(text);
    },
  });
  if (input.hasWorker) {
    await settleWorkerPort(input, envText);
  }
  return areSettled;
}
