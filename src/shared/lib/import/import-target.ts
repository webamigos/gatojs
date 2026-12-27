import { Client } from "pg";
import { ImportRefusedError } from "./import-refused-error";

const POSTGRES_PROTOCOLS = ["postgres:", "postgresql:"];
const MAY_HOLD_CREDENTIALS = /[@?=\s]/;

function unreadable(): ImportRefusedError {
  return new ImportRefusedError(
    "target-unreadable",
    "DATABASE_URL must look like postgresql://<user>:<password>@<host>:<port>/<database>",
  );
}

// WHY: a "/", "?" or "#" in a password that is not percent-encoded ends the host part early, and
// the rest of the password, with the "@" after it, moves behind the host.
function holdsRestOfPassword({ pathname, search, hash }: URL): boolean {
  return `${pathname}${search}${hash}`.includes("@");
}

function readAddress(url: string): URL {
  const address = URL.parse(url);
  if (
    address === null ||
    !POSTGRES_PROTOCOLS.includes(address.protocol) ||
    address.pathname.length <= 1 ||
    holdsRestOfPassword(address)
  ) {
    throw unreadable();
  }
  return address;
}

function namesPort({ port, searchParams }: URL): boolean {
  return Boolean(port || searchParams.getAll("port").at(-1));
}

// WHY: the driver has its own rules for the host, the port and their parameters and variables,
// so the driver itself says which server it would use. A new client does not connect.
function driverConnection({ host, pathname, search }: URL): Client {
  try {
    return new Client({
      connectionString: `postgresql://${host}${pathname}${search}`,
    });
  } catch {
    throw unreadable();
  }
}

export function databaseTarget(url: string): string {
  const address = readAddress(url);
  if (!namesPort(address) && process.env.PGPORT) {
    throw new ImportRefusedError(
      "port-missing",
      "PGPORT is set and DATABASE_URL has no port. Write the port in DATABASE_URL.",
    );
  }
  const { host, port, database } = driverConnection(address);
  return `${host}:${port}/${database}`;
}

function shownTarget(target: string): string {
  return MAY_HOLD_CREDENTIALS.test(target)
    ? "an address with a user or parameters"
    : target;
}

export function assertImportTarget(
  url: string,
  target: string | undefined,
): void {
  const connected = databaseTarget(url);
  if (!target) {
    throw new ImportRefusedError(
      "target-missing",
      `Name the database with --target ${connected}`,
    );
  }
  if (target !== connected) {
    throw new ImportRefusedError(
      "target-mismatch",
      `--target is ${shownTarget(target)}, but DATABASE_URL is ${connected}`,
    );
  }
}
