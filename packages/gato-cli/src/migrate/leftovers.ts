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
