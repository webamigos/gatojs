import type { SelectOption } from "./select-option";

export const OPTIONS_LIMIT = 20;
export const OPTIONS_TO_READ = OPTIONS_LIMIT + 1;

export interface OptionPage {
  options: SelectOption[];
  hasMore: boolean;
}

export type SearchOptions = (
  query: string,
  signal: AbortSignal,
) => Promise<OptionPage>;

export function toOptionPage(rows: readonly SelectOption[]): OptionPage {
  return {
    options: rows.slice(0, OPTIONS_LIMIT),
    hasMore: rows.length > OPTIONS_LIMIT,
  };
}
