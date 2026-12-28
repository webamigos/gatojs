import type { NamedImport } from "./templates/contracts.js";

export declare function addWorkflow(
  source: string,
  input: {
    path: string;
    workflow: string;
    entry: string;
    imports: readonly NamedImport[];
  },
): { next: string } | { problem: string };
