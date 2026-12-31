import { z } from "zod";
import { defaultLocale, locales, type Locale } from "@/i18n/config";
import {
  EXPORT_FORMATS,
  type ExportFormat,
} from "@/shared/lib/list/list-export";

export type ListInput = Record<string, string | string[]>;

export interface ExportRequest {
  format: ExportFormat;
  locale: Locale;
  input: ListInput;
}

const NOT_FILTERS = new Set(["format", "locale", "page", "pageSize"]);

const formatSchema = z.enum(EXPORT_FORMATS);
const localeSchema = z.enum(locales);

function listInput(params: URLSearchParams): ListInput {
  const names = [...new Set(params.keys())].filter(
    (name) => !NOT_FILTERS.has(name),
  );
  return Object.fromEntries(
    names.map((name) => {
      const values = params.getAll(name);
      return [name, values.length === 1 ? values[0] : values];
    }),
  );
}

export function readExportRequest(
  params: URLSearchParams,
): ExportRequest | null {
  const format = formatSchema.safeParse(params.get("format"));
  const locale = localeSchema.safeParse(params.get("locale") ?? defaultLocale);
  return format.success && locale.success
    ? { format: format.data, locale: locale.data, input: listInput(params) }
    : null;
}

export function requestLocale(params: URLSearchParams): Locale {
  const locale = localeSchema.safeParse(params.get("locale"));
  return locale.success ? locale.data : defaultLocale;
}
