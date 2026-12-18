import type { ParseArgsOptionsConfig } from "node:util";
import type { CliDistribution } from "../cli.js";
import type { GatoState } from "../manifest/schema.js";

export type ScaffoldKindName =
  "feature" | "model" | "query" | "command" | "page";

export type PlannedCreate = { path: string; content: string };

export type PlannedEdit = { path: string; previous: string; next: string };

export type SkippedEntry = { path: string; reason: string };

export type TranslateEntry = { path: string; keys: string[] };

export type TestHint = {
  kind: "isolation" | "unit" | "page";
  path: string;
  subjects: string[];
};

export type ScaffoldPlan = {
  creates: PlannedCreate[];
  edits: PlannedEdit[];
  problems: string[];
  skipped: SkippedEntry[];
  toTranslate: TranslateEntry[];
  nextSteps: string[];
  tests: TestHint[];
  generate: boolean;
};

export type ScaffoldRefusal = { refused: string[] };

export type ProjectFacts = {
  projectDir: string;
  state: GatoState;
  gatoFiles: ReadonlyMap<string, string>;
  generatedFiles: readonly string[];
};

export type ScaffoldKind = {
  name: ScaffoldKindName;
  usage: string;
  positionals: readonly string[];
  options: ParseArgsOptionsConfig;
  plan(input: {
    facts: ProjectFacts;
    positionals: string[];
    values: Record<string, string | boolean | undefined>;
    distribution: CliDistribution;
  }): Promise<ScaffoldPlan | ScaffoldRefusal>;
};

export type ScaffoldReport =
  | {
      ok: true;
      dryRun: boolean;
      created: string[];
      updated: string[];
      skipped: SkippedEntry[];
      toTranslate: TranslateEntry[];
      nextSteps: string[];
      tests: TestHint[];
    }
  | { ok: false; problems: string[] };
