export type PublishedPort = {
  service: string;
  variable: string | null;
  port: number;
};

export const FREE_PORT_SEARCH_LIMIT = 100;
const MAX_PORT = 65535;

const SERVICE_LINE = /^ {2}([A-Za-z0-9_.-]+):\s*$/;
const TOP_LEVEL_LINE = /^\S/;
const PROFILES_LINE = /^ {4}profiles:\s*\[(.*)\]\s*$/;
const PORTS_LINE = /^ {4}ports:\s*$/;
const KEY_LINE = /^ {4}\S/;
const PORT_ITEM =
  /^\s+-\s*["']?(?:\$\{([A-Za-z0-9_]+):-(\d+)\}|(\d+)):\d+(?:\/\w+)?["']?\s*$/;
const DIGITS = /^\d+$/;

function parsePort(value: string | undefined): number | null {
  const port = DIGITS.test(value ?? "") ? Number(value) : 0;
  return port >= 1 && port <= MAX_PORT ? port : null;
}

type ServiceEntry = {
  name: string;
  profiles: string[];
  ports: PublishedPort[];
};

function parseProfiles(list: string): string[] {
  return list
    .split(",")
    .map((item) => item.trim().replace(/^["']|["']$/g, ""))
    .filter((item) => item !== "");
}

function portFor(
  variable: string,
  fallback: string,
  env: Record<string, string | undefined>,
): number {
  return parsePort(env[variable]) ?? Number(fallback);
}

function parseServices(
  composeText: string,
  env: Record<string, string | undefined>,
): ServiceEntry[] {
  const services: ServiceEntry[] = [];
  let inServices = false;
  let current: ServiceEntry | null = null;
  let inPorts = false;
  for (const line of composeText.split(/\r?\n/)) {
    if (TOP_LEVEL_LINE.test(line)) {
      inServices = line.startsWith("services:");
      current = null;
      inPorts = false;
      continue;
    }
    if (!inServices) {
      continue;
    }
    const service = SERVICE_LINE.exec(line);
    if (service) {
      current = { name: service[1] as string, profiles: [], ports: [] };
      services.push(current);
      inPorts = false;
      continue;
    }
    if (current === null) {
      continue;
    }
    const profiles = PROFILES_LINE.exec(line);
    if (profiles) {
      current.profiles = parseProfiles(profiles[1] as string);
      inPorts = false;
      continue;
    }
    if (PORTS_LINE.test(line)) {
      inPorts = true;
      continue;
    }
    if (KEY_LINE.test(line)) {
      inPorts = false;
      continue;
    }
    const item = inPorts ? PORT_ITEM.exec(line) : null;
    if (item) {
      const [, variable, fallback, literal] = item;
      current.ports.push(
        variable === undefined
          ? { service: current.name, variable: null, port: Number(literal) }
          : {
              service: current.name,
              variable,
              port: portFor(variable, fallback as string, env),
            },
      );
    }
  }
  return services;
}

export function publishedPorts(
  composeText: string,
  input: { profiles: string[]; env: Record<string, string | undefined> },
): PublishedPort[] {
  return parseServices(composeText, input.env)
    .filter(
      (service) =>
        service.profiles.length === 0 ||
        service.profiles.some((profile) => input.profiles.includes(profile)),
    )
    .flatMap((service) => service.ports);
}

const DEFAULT_APP_PORT = 3000;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

function appUrlPort(appUrl: string | undefined): number | null {
  if (appUrl === undefined) {
    return null;
  }
  try {
    const url = new URL(appUrl);
    return LOCAL_HOSTS.has(url.hostname) && url.port !== ""
      ? Number(url.port)
      : null;
  } catch {
    return null;
  }
}

export function appPublishedPort(
  env: Record<string, string | undefined>,
): PublishedPort {
  return {
    service: "app",
    variable: "PORT",
    port: parsePort(env.PORT) ?? appUrlPort(env.APP_URL) ?? DEFAULT_APP_PORT,
  };
}

const DEFAULT_WORKER_PORT = 3100;

export function workerPublishedPort(
  env: Record<string, string | undefined>,
): PublishedPort {
  return {
    service: "jobs-worker",
    variable: "JOBS_WORKER_PORT",
    port: parsePort(env.JOBS_WORKER_PORT) ?? DEFAULT_WORKER_PORT,
  };
}

export async function suggestFreePort(
  port: number,
  isPortBusy: (port: number) => Promise<boolean>,
  taken: number[],
): Promise<number | null> {
  const last = Math.min(port + FREE_PORT_SEARCH_LIMIT, MAX_PORT);
  for (let candidate = port + 1; candidate <= last; candidate += 1) {
    if (!taken.includes(candidate) && !(await isPortBusy(candidate))) {
      return candidate;
    }
  }
  return null;
}

type ShellEnv = Record<string, string | undefined>;

export type PortChange = { variable: string; from: number; to: number };

const HOST_PORT = /((?:localhost|127\.0\.0\.1):)(\d+)/g;

function lastValues(envText: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const line of envText.split(/\r?\n/)) {
    const separator = line.indexOf("=");
    if (separator > 0 && !line.startsWith("#")) {
      values.set(line.slice(0, separator), line.slice(separator + 1));
    }
  }
  return values;
}

function changeValues(
  envText: string,
  change: PortChange,
  changes: PortChange[],
): [string, string][] {
  const targets = new Map(changes.map(({ from, to }) => [`${from}`, `${to}`]));
  const dependent = [...lastValues(envText)]
    .filter(([, value]) =>
      [...value.matchAll(HOST_PORT)].some(
        ([, , port]) => port === `${change.from}`,
      ),
    )
    .map(([key, value]): [string, string] => [
      key,
      value.replace(
        HOST_PORT,
        (_match, host: string, port: string) =>
          `${host}${targets.get(port) ?? port}`,
      ),
    ]);
  return [[change.variable, `${change.to}`], ...dependent];
}

export function portValues(
  envText: string,
  changes: PortChange[],
): Record<string, string> {
  return Object.fromEntries(
    changes.flatMap((change) => changeValues(envText, change, changes)),
  );
}

export function shellPortChanges(
  ports: PublishedPort[],
  shellEnv: ShellEnv,
): PortChange[] {
  return ports.flatMap(({ variable, port }) => {
    if (variable === null) {
      return [];
    }
    const chosen = parsePort(shellEnv[variable]);
    return chosen === null || chosen === port
      ? []
      : [{ variable, from: port, to: chosen }];
  });
}

export function shellPortValues(input: {
  ports: PublishedPort[];
  envText: string;
  shellEnv: ShellEnv;
}): Record<string, string> {
  return portValues(
    input.envText,
    shellPortChanges(input.ports, input.shellEnv),
  );
}

export function invalidShellPorts(
  ports: PublishedPort[],
  shellEnv: ShellEnv,
): { variable: string; value: string }[] {
  return ports.flatMap(({ variable }) => {
    if (variable === null) {
      return [];
    }
    const value = shellEnv[variable];
    return !value || parsePort(value) !== null ? [] : [{ variable, value }];
  });
}

type BusyPorts = {
  busy: PublishedPort[];
  free: ReadonlyMap<number, number | null>;
  envText: string;
  chosen?: PortChange[];
};

export function portSettings(
  input: BusyPorts & { configured?: PublishedPort[] },
  reported: PublishedPort[] = input.busy,
): string[] {
  const { busy, free, envText, chosen = [], configured = [] } = input;
  const suggestions = new Map<PublishedPort, PortChange>();
  for (const published of busy) {
    const { variable, port } = published;
    const to = free.get(port) ?? null;
    if (variable !== null && to !== null) {
      const from =
        configured.find((item) => item.variable === variable)?.port ?? port;
      suggestions.set(published, { variable, from, to });
    }
  }
  const changes = [...chosen, ...suggestions.values()];
  return reported.flatMap((published) => {
    const suggestion = suggestions.get(published);
    if (suggestion !== undefined) {
      return changeValues(envText, suggestion, changes).map(
        ([key, value]) => `${key}=${value}`,
      );
    }
    return published.variable === null
      ? []
      : [`${published.variable}=<free port>`];
  });
}

type PortInput = BusyPorts & { shellEnv: ShellEnv };

type PortMove = PortChange & { service: string };

function portMoves({ busy, free, shellEnv }: PortInput): {
  moves: PortMove[];
  unresolved: PublishedPort[];
} {
  const moves: PortMove[] = [];
  const unresolved: PublishedPort[] = [];
  for (const published of busy) {
    const { service, variable, port } = published;
    const to = free.get(port) ?? null;
    if (variable === null || shellEnv[variable] !== undefined || to === null) {
      unresolved.push(published);
      continue;
    }
    moves.push({ service, variable, from: port, to });
  }
  return { moves, unresolved };
}

export function portAssignments(input: PortInput): {
  values: Record<string, string>;
  unresolved: PublishedPort[];
} {
  const { moves, unresolved } = portMoves(input);
  return {
    values: portValues(input.envText, [...(input.chosen ?? []), ...moves]),
    unresolved,
  };
}

const SERVICE_NAMES: Record<string, string> = {
  app: "the app",
  db: "the database",
  "jobs-worker": "the jobs worker",
  mail: "mailpit",
  minio: "MinIO",
  redis: "Redis",
};

function serviceName(service: string): string {
  return Object.hasOwn(SERVICE_NAMES, service)
    ? (SERVICE_NAMES[service] as string)
    : `the ${service} service`;
}

export function movedPortsReport(input: PortInput): string[] {
  return portMoves(input).moves.map(
    ({ service, from, to }) =>
      `Port ${from} was taken: ${serviceName(service)} uses ${to} (saved in .env).`,
  );
}

function portOwner({ service, variable }: PublishedPort): string {
  return variable === null
    ? `service ${service}`
    : `${variable}, service ${service}`;
}

export function busyPortsReport(
  busy: PublishedPort[],
  settings: string[],
): string[] {
  const lines = busy.map(
    (published) =>
      `Port ${published.port} (${portOwner(published)}) is already in use, so the Docker services were not started.`,
  );
  if (settings.length > 0) {
    lines.push(
      "Set free ports in .env, then run the remaining steps below:",
      ...settings.map((setting) => `  ${setting}`),
    );
  }
  return lines;
}

export function laterPortsReport(
  busy: PublishedPort[],
  settings: string[],
  shellEnv: ShellEnv,
): string[] {
  const lines = busy.map(
    (published) =>
      `Port ${published.port} (${portOwner(published)}) is already in use.`,
  );
  if (settings.length > 0) {
    lines.push(
      "Set free ports in .env before you run docker compose:",
      ...settings.map((setting) => `  ${setting}`),
    );
  }
  for (const { variable } of busy) {
    if (variable !== null && shellEnv[variable] !== undefined) {
      lines.push(`Unset ${variable} in your shell too: it wins over .env.`);
    }
  }
  return lines;
}

export function workerPortReport(
  { port, variable }: PublishedPort,
  shellEnv: ShellEnv,
): string[] {
  return [
    `Port ${port} (${variable}, the jobs worker) is already in use.`,
    ...(shellEnv.JOBS_WORKER_PORT === undefined
      ? []
      : ["Unset JOBS_WORKER_PORT in your shell: it wins over .env."]),
    "Set JOBS_WORKER_PORT in .env to a free port before you run npm run worker:dev.",
  ];
}

export function appPortReport(
  app: PublishedPort,
  settings: string[],
  shellEnv: ShellEnv,
): string[] {
  const shell =
    shellEnv.PORT === undefined
      ? []
      : ["Unset PORT in your shell: it wins over .env."];
  return [
    `Port ${app.port} (${portOwner(app)}) is already in use.`,
    ...shell,
    "Set a free port in .env before you run npm run dev:",
    ...settings.map((setting) => `  ${setting}`),
  ];
}
