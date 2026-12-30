import type { OptionPage, SearchOptions } from "./option-page";
import type { SelectOption } from "./select-option";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isSelectOption(value: unknown): value is SelectOption {
  return (
    isRecord(value) &&
    typeof value.value === "string" &&
    typeof value.label === "string"
  );
}

function isOptionPage(body: unknown): body is OptionPage {
  return (
    isRecord(body) &&
    Array.isArray(body.options) &&
    body.options.every(isSelectOption) &&
    typeof body.hasMore === "boolean"
  );
}

function withQuery(path: string, query: string): string {
  if (query === "") {
    return path;
  }
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}${new URLSearchParams({ query })}`;
}

export function fetchOptions(path: string): SearchOptions {
  return async (query, signal) => {
    const response = await fetch(withQuery(path, query), {
      signal,
      redirect: "error",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      throw new Error(`Options request failed: ${response.status}`);
    }
    const body: unknown = await response.json();
    if (!isOptionPage(body)) {
      throw new Error("Options response has another shape");
    }
    return body;
  };
}
