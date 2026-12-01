import { isDeepStrictEqual } from "node:util";
import { migrateLegacyState } from "./state.js";

export const LEGACY_STATE_PATH = ".wa/kit.json";
export const STATE_PATH = ".gato/state.json";

export interface StateFileSide {
  present: boolean;
  tracked: boolean;
  content: string | null;
}

export type StateResolution =
  "migrate" | "use-current" | "drop-legacy" | "backup-current-then-migrate";

function contentOf(side: StateFileSide, path: string): string {
  if (side.content === null) {
    throw new Error(`${path} is present but its content was not read`);
  }
  return side.content;
}

function parseCurrent(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`${STATE_PATH}: ${(error as Error).message}`, {
      cause: error,
    });
  }
}

function sameState(legacy: StateFileSide, current: StateFileSide): boolean {
  const migrated = migrateLegacyState(
    contentOf(legacy, LEGACY_STATE_PATH),
    LEGACY_STATE_PATH,
  );
  return isDeepStrictEqual(
    JSON.parse(JSON.stringify(migrated)),
    parseCurrent(contentOf(current, STATE_PATH)),
  );
}

export function resolveStateFiles({
  dir,
  legacy,
  current,
}: {
  dir: string;
  legacy: StateFileSide;
  current: StateFileSide;
}): StateResolution {
  if (!legacy.present && !current.present) {
    throw new Error(`No ${STATE_PATH} in ${dir}; this is not a GatoJS project`);
  }
  if (!current.present) {
    return "migrate";
  }
  if (!legacy.present) {
    return "use-current";
  }
  if (sameState(legacy, current)) {
    return "drop-legacy";
  }
  if (legacy.tracked && !current.tracked) {
    return "backup-current-then-migrate";
  }
  if (current.tracked && !legacy.tracked) {
    return "drop-legacy";
  }
  throw new Error(
    `Both ${LEGACY_STATE_PATH} and ${STATE_PATH} exist and differ; keep the right one, commit, and run update again`,
  );
}
