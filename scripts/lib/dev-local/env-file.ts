import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PortKey, Ports } from "./ports";

const portKeyOrder: PortKey[] = [
  "DB_PORT",
  "MAILPIT_UI_PORT",
  "MAILPIT_SMTP_PORT",
  "REDIS_PORT",
  "MINIO_PORT",
  "MINIO_CONSOLE_PORT",
];

const urlKeys: Record<string, PortKey> = {
  DATABASE_URL: "DB_PORT",
  SMTP_URL: "MAILPIT_SMTP_PORT",
  REDIS_URL: "REDIS_PORT",
  S3_ENDPOINT: "MINIO_PORT",
};

const localUrlPort =
  /^(["']?[a-z][a-z0-9+.-]*:\/\/(?:[^@/]*@)?(?:localhost|127\.0\.0\.1)):\d+/i;

function rewriteLine(line: string, ports: Ports, seen: Set<PortKey>) {
  const carriageReturn = line.endsWith("\r") ? "\r" : "";
  const body = carriageReturn === "" ? line : line.slice(0, -1);
  const separator = body.indexOf("=");
  if (separator === -1) {
    return line;
  }
  const name = body.slice(0, separator);
  const portKey = portKeyOrder.find((key) => key === name);
  if (portKey !== undefined && ports[portKey] !== undefined) {
    if (seen.has(portKey)) {
      return null;
    }
    seen.add(portKey);
    return `${name}=${ports[portKey]}${carriageReturn}`;
  }
  const urlPortKey = urlKeys[name];
  const port = urlPortKey === undefined ? undefined : ports[urlPortKey];
  if (port === undefined) {
    return line;
  }
  const value = body.slice(separator + 1);
  return `${name}=${value.replace(localUrlPort, `$1:${port}`)}${carriageReturn}`;
}

export function applyPortKeys(text: string, ports: Ports): string {
  const seen = new Set<PortKey>();
  const rewritten = text
    .split("\n")
    .map((line) => rewriteLine(line, ports, seen))
    .filter((line): line is string => line !== null)
    .join("\n");
  const missing = portKeyOrder.filter(
    (key) => ports[key] !== undefined && !seen.has(key),
  );
  if (missing.length === 0) {
    return rewritten;
  }
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const separator = rewritten === "" || rewritten.endsWith("\n") ? "" : eol;
  const appended = missing.map((key) => `${key}=${ports[key]}${eol}`).join("");
  return `${rewritten}${separator}${appended}`;
}

export function prepareEnv(root: string, ports: Ports): void {
  const envPath = join(root, ".env");
  const examplePath = join(root, ".env.example");
  if (!existsSync(envPath) && !existsSync(examplePath)) {
    throw new Error(
      ".env.example not found: run the command from the project root",
    );
  }
  const current = readFileSync(
    existsSync(envPath) ? envPath : examplePath,
    "utf8",
  );
  const next = applyPortKeys(current, ports);
  if (!existsSync(envPath) || next !== current) {
    writeFileSync(envPath, next);
  }
}
