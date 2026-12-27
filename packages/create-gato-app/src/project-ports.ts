import type { CliDeps } from "./cli.js";
import {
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
  type PublishedPort,
} from "./compose-ports.js";
import { envEntries, setEnvValues } from "./env-file.js";

type Env = Record<string, string | undefined>;

function withoutVariables(env: Env, variables: (string | null)[]): Env {
  return Object.fromEntries(
    Object.entries(env).filter(([key]) => !variables.includes(key)),
  );
}

function takenByChoice(
  published: PublishedPort,
  ports: PublishedPort[],
  shellEnv: Env,
): boolean {
  return ports.some(
    ({ variable, port }) =>
      port === published.port &&
      variable !== null &&
      variable !== published.variable &&
      Boolean(shellEnv[variable]),
  );
}

async function busyPorts(
  deps: CliDeps,
  ports: PublishedPort[],
  shellEnv: Env,
): Promise<PublishedPort[]> {
  const busy: PublishedPort[] = [];
  for (const published of ports) {
    if (
      takenByChoice(published, ports, shellEnv) ||
      (await deps.isPortBusy(published.port))
    ) {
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
    const command = variable === "PORT" ? "npm run dev" : "docker compose";
    deps.ui.warn(
      `${variable}=${value} in your shell is not a port. Unset it before you run ${command}.`,
    );
  }
}

export async function settlePorts(input: {
  deps: CliDeps;
  envText: string;
  compose: string;
  profiles: string[];
  dockerStarts: boolean;
  save: (envText: string) => Promise<void>;
}): Promise<boolean> {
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
  const busy = await busyPorts(deps, ports, shellEnv);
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
  if (Object.keys(saved).length > 0) {
    await input.save(setEnvValues(envText, saved));
  }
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
    deps.error(busyPortsReport([app], portSettings(plan, [app])).join("\n"));
    return false;
  }
  return true;
}
