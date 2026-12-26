import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { quotedIdentifier } from "./quoted-identifier";

const COMMENT = String.raw`--[^\n]*|/\*[\s\S]*?\*/`;
const CREATE_EXTENSION = String.raw`\bCREATE\s+EXTENSION\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:"(?<quoted>(?:[^"]|"")+)"|(?<unquoted>[\w$]+))`;
const QUOTED_TEXT = String.raw`'[^']*'|"[^"]*"`;

// WHY: comments and quoted text are matched too, so a CREATE EXTENSION inside them is
// consumed with them and never read as a statement.
const SQL_PARTS = new RegExp(
  `${COMMENT}|${CREATE_EXTENSION}|${QUOTED_TEXT}`,
  "gi",
);

function extensionsInSql(sql: string): string[] {
  return [...sql.matchAll(SQL_PARTS)].flatMap(({ groups }) => {
    const name =
      groups?.quoted?.replaceAll('""', '"') ?? groups?.unquoted?.toLowerCase();
    return name === undefined ? [] : [name];
  });
}

export function extensionsInMigrations(directory: string): string[] {
  if (!existsSync(directory)) {
    return [];
  }
  const names = readdirSync(directory)
    .sort()
    .map((migration) => path.join(directory, migration, "migration.sql"))
    .filter((file) => existsSync(file))
    .flatMap((file) => extensionsInSql(readFileSync(file, "utf8")));
  return [...new Set(names)];
}

export async function createExtensions(
  databaseUrl: string,
  names: readonly string[],
): Promise<void> {
  if (names.length === 0) {
    return;
  }
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    for (const name of names) {
      await createExtension(client, name);
    }
  } finally {
    await client.end();
  }
}

async function createExtension(client: Client, name: string): Promise<void> {
  try {
    await client.query(
      `CREATE EXTENSION IF NOT EXISTS ${quotedIdentifier(name)}`,
    );
  } catch (cause) {
    throw new Error(
      `The integration test database could not create the Postgres extension "${name}" that a migration in prisma/migrations creates. Check that the Postgres server has it and that the database user may create it.`,
      { cause },
    );
  }
}
