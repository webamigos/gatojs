import { prisma } from "@/shared/lib/prisma";
import { quotedIdentifier } from "./quoted-identifier";

interface TableRows {
  rows: number;
  digest: string;
}

async function tablesOfOrganizations(): Promise<string[]> {
  const columns = await prisma.$queryRaw<{ name: string }[]>`
    SELECT table_name::text AS name FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name = 'organization_id'
    ORDER BY table_name`;
  return columns.map(({ name }) => name);
}

function selectRows(table: string): string {
  return `SELECT '${table}' AS name, count(*)::int AS rows,
    md5(coalesce(string_agg(line::text, '|' ORDER BY line::text), '')) AS digest
    FROM ${quotedIdentifier(table)} AS line WHERE organization_id::text = $1`;
}

export async function rowsOfOrganization(
  organizationId: string,
): Promise<Record<string, TableRows>> {
  const tables = await tablesOfOrganizations();
  const found = await prisma.$queryRawUnsafe<(TableRows & { name: string })[]>(
    tables.map(selectRows).join(" UNION ALL "),
    organizationId,
  );
  return Object.fromEntries(
    found.map(({ name, rows, digest }) => [name, { rows, digest }]),
  );
}
