const PERF_DATABASE_SUFFIX = "_perf";
const POSTGRES_PROTOCOLS = ["postgres:", "postgresql:"];

function parseDatabaseUrl(databaseUrl: string): { name: string; host: string } {
  const url = URL.parse(databaseUrl);
  if (url === null || !POSTGRES_PROTOCOLS.includes(url.protocol)) {
    throw new Error("The database URL is not valid");
  }
  return { name: url.pathname.replace(/^\//, ""), host: url.host };
}

export function assertPerfDatabase(databaseUrl: string): void {
  const { name } = parseDatabaseUrl(databaseUrl);
  if (!name.endsWith(PERF_DATABASE_SUFFIX)) {
    throw new Error(`Database "${name}" must end with ${PERF_DATABASE_SUFFIX}`);
  }
}

export function databaseLabel(databaseUrl: string): string {
  const { name, host } = parseDatabaseUrl(databaseUrl);
  return `${name} on ${host}`;
}
