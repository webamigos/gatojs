import type { ModuleKey, PermissionKey } from "@/extension-points.generated";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { LoadPageInput } from "./load-page";

export interface ExportTexts {
  locale: string;
  text(key: string, values?: Record<string, string>): string;
}

export type ExportColumn<Row> = { key: string } & (
  | { type: "text"; value: (row: Row, texts: ExportTexts) => string | null }
  | { type: "number"; value: (row: Row) => number | string | null }
  | { type: "amount"; value: (row: Row) => string | null }
  | { type: "day"; value: (row: Row) => string | null }
  | { type: "moment"; value: (row: Row) => Date | null }
  | { type: "yes-no"; value: (row: Row) => boolean | null }
);

export const EXPORT_FORMATS = ["xlsx", "csv"] as const;

export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export interface ListSource<Row> {
  module: ModuleKey;
  groups(context: OrgContext, input: unknown): LoadPageInput<Row>["groups"];
}

export interface ListExport<Row> {
  key: string;
  source: ListSource<Row>;
  permission: PermissionKey;
  columns: readonly ExportColumn<Row>[];
  formats?: readonly ExportFormat[];
  maxRows?: number;
}

export class ListExportError extends Error {
  name = "ListExportError";
}

const DEFAULT_MAX_ROWS = 10_000;
const HIGHEST_MAX_ROWS = 50_000;
const LOWER_CASE_WITH_DASHES = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

function hasKeyOfModule(key: string, module: string): boolean {
  const start = `${module}.`;
  return (
    key.startsWith(start) &&
    LOWER_CASE_WITH_DASHES.test(key.slice(start.length))
  );
}

function hasRepeatedKey(columns: readonly { key: string }[]): boolean {
  return new Set(columns.map(({ key }) => key)).size < columns.length;
}

function areDifferentFormats(formats: readonly ExportFormat[]): boolean {
  return formats.length > 0 && new Set(formats).size === formats.length;
}

function isAllowedLimit(maxRows: number): boolean {
  return (
    Number.isInteger(maxRows) && maxRows >= 1 && maxRows <= HIGHEST_MAX_ROWS
  );
}

export function defineListSource<Row>(
  source: ListSource<Row>,
): ListSource<Row> {
  return source;
}

export function defineListExport<Row>(
  definition: ListExport<Row>,
): ListExport<Row> {
  const {
    key,
    source,
    columns,
    formats = EXPORT_FORMATS,
    maxRows = DEFAULT_MAX_ROWS,
  } = definition;
  const refuse = (problem: string): never => {
    throw new ListExportError(`The export ${key} ${problem}`);
  };

  if (!hasKeyOfModule(key, source.module)) {
    refuse(
      `needs a key such as ${source.module}.my-list: the module of its source, a dot and a name in lower case with dashes`,
    );
  }
  if (columns.length === 0) {
    refuse("has no columns");
  }
  if (hasRepeatedKey(columns)) {
    refuse("has two columns with the same key");
  }
  if (!areDifferentFormats(formats)) {
    refuse("needs one or more different formats");
  }
  if (!isAllowedLimit(maxRows)) {
    refuse(`needs a whole number from 1 to ${HIGHEST_MAX_ROWS} as maxRows`);
  }
  return { ...definition, formats, maxRows };
}
