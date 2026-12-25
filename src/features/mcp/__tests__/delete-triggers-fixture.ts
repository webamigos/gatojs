import { prisma } from "@/shared/lib/prisma";

type CleanedTable =
  "mcp_connect_selections" | "oauth_clients" | "oauth_refresh_tokens";

const TABLES: readonly CleanedTable[] = [
  "mcp_connect_selections",
  "oauth_clients",
  "oauth_refresh_tokens",
];

async function beforeEachDeleteFrom(
  table: CleanedTable,
  statement: string,
): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE OR REPLACE FUNCTION test_before_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${statement} RETURN OLD; END $$`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE TRIGGER test_before_delete BEFORE DELETE ON "${table}" FOR EACH ROW EXECUTE FUNCTION test_before_delete()`,
  );
}

// WHY: the error has the whole row in its text, so a log that repeats the text shows personal data.
export function failDeletesFrom(table: CleanedTable): Promise<void> {
  return beforeEachDeleteFrom(
    table,
    "RAISE EXCEPTION 'cannot delete %', OLD::text;",
  );
}

export function slowDownDeletesFrom(table: CleanedTable): Promise<void> {
  return beforeEachDeleteFrom(table, "PERFORM pg_sleep(0.4);");
}

export async function failUpdatesOfApps(): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE OR REPLACE FUNCTION test_before_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'cannot update %', OLD::text; END $$`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE TRIGGER test_before_update BEFORE UPDATE ON "oauth_clients" FOR EACH ROW EXECUTE FUNCTION test_before_update()`,
  );
}

export async function allowUpdatesOfApps(): Promise<void> {
  await prisma.$executeRawUnsafe(
    `DROP TRIGGER IF EXISTS test_before_update ON "oauth_clients"`,
  );
}

export async function allowDeletes(): Promise<void> {
  for (const table of TABLES) {
    await prisma.$executeRawUnsafe(
      `DROP TRIGGER IF EXISTS test_before_delete ON "${table}"`,
    );
  }
}
