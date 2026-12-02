import { compareCodePoint } from "../compare.js";
import { hasLegacyRegionMarker } from "./regions.js";

const LEGACY_STATE_DIR = /\.wa\//;
const LEGACY_SCRIPT = /(?<![\w-])npm run (--silent )?wa(?![\w:.-])/;

export interface ProjectFile {
  path: string;
  content: string;
}

function mentionsLegacyName(content: string): boolean {
  return (
    LEGACY_STATE_DIR.test(content) ||
    LEGACY_SCRIPT.test(content) ||
    hasLegacyRegionMarker(content)
  );
}

export function findLegacyMentions(files: ProjectFile[]): string[] {
  const paths = new Set(
    files
      .filter((file) => mentionsLegacyName(file.content))
      .map((file) => file.path),
  );
  return [...paths].sort(compareCodePoint);
}

const PROJECT_OWNED_HASHES = new Set(["managed", "seed"]);
const BUNDLE_PREFIX = ".gato/bin/";

export interface OwnershipState {
  modules?: Record<string, { files?: Record<string, unknown> } | undefined>;
  ejected?: Record<string, unknown>;
}

export function isGatoOwned(state: OwnershipState, path: string): boolean {
  if (path.startsWith(BUNDLE_PREFIX)) {
    return true;
  }
  if (Object.hasOwn(state.ejected ?? {}, path)) {
    return false;
  }
  return Object.values(state.modules ?? {}).some((module) => {
    const hash =
      module?.files && Object.hasOwn(module.files, path)
        ? module.files[path]
        : undefined;
    return hash !== undefined && !PROJECT_OWNED_HASHES.has(String(hash));
  });
}

const CONFLICT_MARKER = /^<{7}( |$)/m;

export function hasConflictMarker(content: string): boolean {
  return CONFLICT_MARKER.test(content);
}
