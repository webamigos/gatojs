import { createServer } from "node:net";

export type PortKey =
  | "DB_PORT"
  | "MAILPIT_UI_PORT"
  | "MAILPIT_SMTP_PORT"
  | "REDIS_PORT"
  | "MINIO_PORT"
  | "MINIO_CONSOLE_PORT";

export type Ports = Partial<Record<PortKey, number>>;

const MAX_PORT = 65535;

const serviceKeys: Record<
  string,
  { key: PortKey; base: number; composeDefault: number }[]
> = {
  db: [{ key: "DB_PORT", base: 5470, composeDefault: 5432 }],
  mail: [
    { key: "MAILPIT_UI_PORT", base: 8045, composeDefault: 8025 },
    { key: "MAILPIT_SMTP_PORT", base: 1045, composeDefault: 1025 },
  ],
  redis: [{ key: "REDIS_PORT", base: 6390, composeDefault: 6379 }],
  minio: [
    { key: "MINIO_PORT", base: 9020, composeDefault: 9000 },
    { key: "MINIO_CONSOLE_PORT", base: 9021, composeDefault: 9001 },
  ],
};

export function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => {
      server.close(() => resolve(true));
    });
  });
}

function existingPort(key: PortKey, value: string | undefined) {
  if (value === undefined || value === "") {
    return undefined;
  }
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > MAX_PORT) {
    throw new Error(
      `${key} must be a port number from 1 to ${MAX_PORT} (got: "${value}")`,
    );
  }
  return port;
}

export async function takeFreePort(
  name: string,
  base: number,
  used: Set<number>,
  isFree: (port: number) => Promise<boolean>,
): Promise<number> {
  let port = base;
  while (port <= MAX_PORT && (used.has(port) || !(await isFree(port)))) {
    port += 1;
  }
  if (port > MAX_PORT) {
    throw new Error(`No free port found for ${name} from ${base}`);
  }
  used.add(port);
  return port;
}

export async function pickPorts(
  env: Record<string, string | undefined>,
  services: string[],
  isFree: (port: number) => Promise<boolean>,
): Promise<Ports> {
  const wanted = services.flatMap((service) => serviceKeys[service] ?? []);
  const ports: Ports = {};
  const used = new Set<number>();
  for (const { key } of wanted) {
    const existing = existingPort(key, env[key]);
    if (existing !== undefined) {
      ports[key] = existing;
      used.add(existing);
    }
  }
  for (const { key, base } of wanted) {
    if (ports[key] !== undefined) {
      continue;
    }
    ports[key] = await takeFreePort(key, base, used, isFree);
  }
  return ports;
}

export function composePorts(
  env: Record<string, string | undefined>,
  services: string[],
): Ports {
  const ports: Ports = {};
  for (const { key, composeDefault } of services.flatMap(
    (service) => serviceKeys[service] ?? [],
  )) {
    ports[key] = existingPort(key, env[key]) ?? composeDefault;
  }
  return ports;
}
