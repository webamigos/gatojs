import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  isShippedLocale,
  type FillState,
  planLocaleFill,
  type PlannedWrite,
  type SourceOverrides,
} from "./files.js";

const CORE_SOURCE_PATH = "src/app/messages/en.json";

function hasEnglishSource(
  projectDir: string,
  overrides: SourceOverrides,
): boolean {
  return (
    overrides.has(CORE_SOURCE_PATH) ||
    existsSync(join(projectDir, CORE_SOURCE_PATH))
  );
}

export async function planProjectFill(
  projectDir: string,
  state: FillState,
  overrides: SourceOverrides,
): Promise<PlannedWrite[]> {
  const planned: PlannedWrite[] = [];
  if (!hasEnglishSource(projectDir, overrides)) {
    return planned;
  }
  for (const locale of state.locales) {
    if (isShippedLocale(state, locale)) {
      continue;
    }
    planned.push(
      ...(await planLocaleFill(projectDir, state, locale, overrides)),
    );
  }
  return planned;
}

export function previewReport(planned: readonly PlannedWrite[]): string[] {
  return planned.flatMap(({ preview }) => preview);
}

export function filledReport(lines: readonly string[]): string[] {
  return lines.length === 0
    ? []
    : ["Texts to translate:", ...lines.map((line) => `  ${line}`)];
}
