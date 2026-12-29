import { importErrorName } from "@/shared/lib/import/import-error-name";
import { ImportRefusedError } from "@/shared/lib/import/import-refused-error";
import {
  assertImportTarget,
  databaseTarget,
} from "@/shared/lib/import/import-target";
import { clientDatabaseUrl } from "@/shared/lib/prisma";

export interface ImportOutput {
  log: (line: string) => void;
  error: (line: string) => void;
}

export interface ImportTargetArguments {
  target?: string;
  apply: boolean;
}

export class ImportCommandError extends Error {
  name = "ImportCommandError";
}

export function checkedDatabase({
  target,
  apply,
}: ImportTargetArguments): string {
  if (!clientDatabaseUrl) {
    throw new ImportCommandError(
      "DATABASE_URL is not set, so no database was contacted.",
    );
  }
  if (apply || target !== undefined) {
    assertImportTarget(clientDatabaseUrl, target);
  }
  return databaseTarget(clientDatabaseUrl);
}

export function introductionLines(database: string, apply: boolean): string[] {
  return [
    `Database: ${database}`,
    apply ? "Import" : "Dry run: nothing is saved without --apply",
  ];
}

// WHY: other errors, of a JSON file or a query for example, can quote the imported data.
export function importErrorMessage(error: unknown): string {
  return error instanceof ImportRefusedError ||
    error instanceof ImportCommandError
    ? error.message
    : `The import failed: ${importErrorName(error, {})}`;
}
