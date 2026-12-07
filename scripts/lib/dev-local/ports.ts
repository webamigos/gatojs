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

const serviceKeys: Record<string, { key: PortKey; base: number }[]> = {
  db: [{ key: "DB_PORT", base: 5470 }],
  mail: [
    { key: "MAILPIT_UI_PORT", base: 8045 },
    { key: "MAILPIT_SMTP_PORT", base: 1045 },
  ],
  redis: [{ key: "REDIS_PORT", base: 6390 }],
  minio: [
    { key: "MINIO_PORT", base: 9020 },
    { key: "MINIO_CONSOLE_PORT", base: 9021 },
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
    let port = base;
    while (port <= MAX_PORT && (used.has(port) || !(await isFree(port)))) {
      port += 1;
    }
    if (port > MAX_PORT) {
      throw new Error(`No free port found for ${key} from ${base}`);
    }
    ports[key] = port;
    used.add(port);
  }
  return ports;
}
