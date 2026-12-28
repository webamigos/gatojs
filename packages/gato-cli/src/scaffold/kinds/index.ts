import type { ScaffoldKind } from "../types.js";
import { commandKind } from "./command.js";
import { featureKind } from "./feature.js";
import { mcpToolKind } from "./mcp-tool.js";
import { modelKind } from "./model.js";
import { pageKind } from "./page.js";
import { queryKind } from "./query.js";
import { workflowKind } from "./workflow.js";

export const SCAFFOLD_KINDS: readonly ScaffoldKind[] = [
  featureKind,
  modelKind,
  pageKind,
  queryKind,
  commandKind,
  mcpToolKind,
  workflowKind,
];
