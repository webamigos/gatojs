import "server-only";

import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/config";
import { auditActor, trackAudit } from "@/shared/lib/audit";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type {
  ExportFormat,
  ExportTexts,
  ListExport,
} from "@/shared/lib/list/list-export";
import type { ListGroup } from "@/shared/lib/list/load-page";
import { calendarDayInTimeZone } from "@/shared/lib/timezone";
import type { ListInput } from "../contracts/export-request";
import { exportFileName } from "../file-name";
import { csvFile } from "../files/csv-file";
import { exportCells } from "../files/export-cells";
import { xlsxFile } from "../files/xlsx-file";

export interface ExportListInput<Row> {
  definition: ListExport<Row>;
  context: OrgContext;
  format: ExportFormat;
  locale: Locale;
  input: ListInput;
}

export type ExportListResult =
  { ok: true; file: Uint8Array; name: string } | { ok: false; maxRows: number };

const DEFAULT_MAX_ROWS = 10_000;
const MAX_SAVED_FILTERS = 20;
const MAX_SAVED_LENGTH = 200;

async function readRows<Row>(
  groups: readonly ListGroup<Row>[],
  take: number,
): Promise<Row[]> {
  const rows: Row[] = [];
  for (const group of groups) {
    if (rows.length < take) {
      rows.push(...(await group.find({ skip: 0, take: take - rows.length })));
    }
  }
  return rows;
}

function savedFilters(input: ListInput): ListInput {
  const shortened = (value: string) => value.slice(0, MAX_SAVED_LENGTH);
  return Object.fromEntries(
    Object.entries(input)
      .slice(0, MAX_SAVED_FILTERS)
      .map(([name, value]) => [
        shortened(name),
        typeof value === "string"
          ? shortened(value)
          : value.slice(0, MAX_SAVED_FILTERS).map(shortened),
      ]),
  );
}

export async function exportList<Row>({
  definition,
  context,
  format,
  locale,
  input,
}: ExportListInput<Row>): Promise<ExportListResult> {
  const { key, source, columns, maxRows = DEFAULT_MAX_ROWS } = definition;
  const rows = await readRows(source.groups(context, input), maxRows + 1);
  if (rows.length > maxRows) {
    return { ok: false, maxRows };
  }

  const [feature, name] = key.split(".");
  const t = await getTranslations({ locale });
  // WHY: the keys of messages are typed, and here they come from the definition of an export.
  const text: ExportTexts["text"] = (messageKey, values) =>
    t(messageKey as "list-export.yes", values);
  const title = text(`${feature}.export-${name}`);
  const headers = columns.map((column) =>
    text(`${feature}.export-${name}-${column.key}`),
  );
  const cells = exportCells(rows, columns, {
    timezone: context.timezone,
    yes: t("list-export.yes"),
    no: t("list-export.no"),
    texts: { locale, text },
  });
  const file =
    format === "xlsx"
      ? xlsxFile(title, headers, cells)
      : csvFile(headers, cells, locale);

  await trackAudit({
    ...auditActor(context),
    action: "list-export.downloaded",
    entityType: "list-export",
    entityId: key,
    newData: { format, rows: rows.length, filters: savedFilters(input) },
  });
  const day = calendarDayInTimeZone(new Date(), context.timezone);
  return { ok: true, file, name: exportFileName(title, day, format) };
}
