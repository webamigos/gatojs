import path from "node:path";
import { Client } from "pg";
import type { TestProject } from "vitest/node";
import { assertTestDatabase, integrationDatabaseUrl } from "./database-url";
import {
  createExtensions,
  extensionsInMigrations,
} from "./migration-extensions";
import { purgeJobQueues } from "./purge-job-queues";
import { pushSchema } from "./push-schema";
import { quotedIdentifier } from "./quoted-identifier";
import { prepareWorkerDatabases } from "./worker-databases";
import { readRunSize } from "./workers";

async function withMaintenanceClient(
  databaseUrl: string,
  work: (client: Client) => Promise<void>,
): Promise<void> {
  const adminUrl = new URL(databaseUrl);
  adminUrl.pathname = "/postgres";
  const client = new Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    await work(client);
  } finally {
    await client.end();
  }
}

async function ensureDatabaseExists(
  client: Client,
  name: string,
): Promise<void> {
  const existing = await client.query(
    "SELECT 1 FROM pg_database WHERE datname = $1",
    [name],
  );
  if (existing.rowCount === 0) {
    await client.query(`CREATE DATABASE ${quotedIdentifier(name)}`);
  }
}

export default async function globalSetup(project: TestProject): Promise<void> {
  const size = readRunSize(project.config.env);
  const databaseUrl = integrationDatabaseUrl();
  const name = assertTestDatabase(databaseUrl);
  await withMaintenanceClient(databaseUrl, (client) =>
    ensureDatabaseExists(client, name),
  );
  await createExtensions(
    databaseUrl,
    extensionsInMigrations(path.join("prisma", "migrations")),
  );
  pushSchema(databaseUrl);
  await withMaintenanceClient(databaseUrl, (client) =>
    prepareWorkerDatabases({
      databaseUrl,
      workers: size.workers,
      query: async (sql) => {
        await client.query(sql);
      },
    }),
  );
  await purgeJobQueues(size);
}
