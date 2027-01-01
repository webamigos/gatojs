import { findUnprotectedPublicWork } from "../../../scripts/lib/architecture/public-pages";

export const PAGE = "src/app/[locale]/(shared)/shared/quotes/[token]/page.tsx";
export const ACTIONS = "src/features/quotes/services/commands/accept-quote.ts";
export const QUERY = "src/features/quotes/services/queries/read-quote.ts";

export const IMPORT_PRISMA = 'import { prisma } from "@/shared/lib/prisma";';
export const IMPORT_LINK =
  'import { withShareLink } from "@/features/share-links/server";';
export const IMPORT_QUERY =
  'import { readQuote } from "@/features/quotes/services/queries/read-quote";';

export const REQUEST = '{ token, target: "quotes.version" }';

export const lines = (...rows: string[]) => rows.join("\n");

export const QUERY_SOURCE = lines(
  IMPORT_PRISMA,
  "export async function readQuote(id: string) {",
  "  return prisma.quote.findFirst({ where: { id } });",
  "}",
);

export const pageWith = (imports: readonly string[], ...body: string[]) =>
  lines(
    ...imports,
    "export default async function Page({ token }: { token: string }) {",
    ...body,
    "}",
  );

export function check(files: Record<string, string>): string[] {
  return findUnprotectedPublicWork(new Map(Object.entries(files))).toSorted();
}
