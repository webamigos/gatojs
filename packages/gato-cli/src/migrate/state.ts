import { DEFAULT_KIT_REPO, kitStateSchema } from "../manifest/schema.js";
import type { KitState } from "../manifest/schema.js";

export const GATO_REPO = "https://github.com/webamigos/gatojs.git";
const FIRST_GATO_FORMAT = 13;
const LAST_LEGACY_FORMAT = FIRST_GATO_FORMAT - 1;

export type MigratedState = Omit<
  KitState,
  "kitVersion" | "kitRepo" | "kitFormat"
> & {
  gatoVersion: string;
  gatoRepo: string;
  gatoFormat: number;
};

function parseJson(raw: string, path: string): unknown {
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`${path}: ${(error as Error).message}`, { cause: error });
  }
}

export function migrateLegacyState(raw: string, path: string): MigratedState {
  const parsed = kitStateSchema.safeParse(parseJson(raw, path));
  if (!parsed.success) {
    throw new Error(`${path}: ${parsed.error.message}`, {
      cause: parsed.error,
    });
  }
  const { kitVersion, kitRepo, kitFormat, ...rest } = parsed.data;
  if (kitFormat > LAST_LEGACY_FORMAT) {
    throw new Error(
      `${path} has format ${kitFormat}; only formats 1 to ${LAST_LEGACY_FORMAT} use the .wa/ layout`,
    );
  }
  return {
    gatoVersion: kitVersion,
    gatoRepo: kitRepo === DEFAULT_KIT_REPO ? GATO_REPO : kitRepo,
    gatoFormat: kitFormat,
    ...rest,
  };
}
