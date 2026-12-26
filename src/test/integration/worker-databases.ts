import { assertTestDatabase } from "./database-url";
import { workerDatabaseUrl } from "./workers";

function quoted(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

export async function prepareWorkerDatabases(input: {
  databaseUrl: string;
  workers: number;
  query: (sql: string) => Promise<void>;
}): Promise<void> {
  const template = quoted(assertTestDatabase(input.databaseUrl));
  for (let worker = 1; worker <= input.workers; worker += 1) {
    const copy = quoted(
      assertTestDatabase(workerDatabaseUrl(input.databaseUrl, worker)),
    );
    await input.query(`DROP DATABASE IF EXISTS ${copy} WITH (FORCE)`);
    await input.query(`CREATE DATABASE ${copy} TEMPLATE ${template}`);
  }
}
