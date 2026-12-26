import { assertTestDatabase } from "./database-url";
import { quotedIdentifier } from "./quoted-identifier";
import { workerDatabaseUrl } from "./workers";

export async function prepareWorkerDatabases(input: {
  databaseUrl: string;
  workers: number;
  query: (sql: string) => Promise<void>;
}): Promise<void> {
  const template = quotedIdentifier(assertTestDatabase(input.databaseUrl));
  for (let worker = 1; worker <= input.workers; worker += 1) {
    const copy = quotedIdentifier(
      assertTestDatabase(workerDatabaseUrl(input.databaseUrl, worker)),
    );
    await input.query(`DROP DATABASE IF EXISTS ${copy} WITH (FORCE)`);
    await input.query(`CREATE DATABASE ${copy} TEMPLATE ${template}`);
  }
}
