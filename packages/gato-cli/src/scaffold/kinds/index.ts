import type { ScaffoldKind } from "../types.js";
import { featureKind } from "./feature.js";
import { modelKind } from "./model.js";

export const SCAFFOLD_KINDS: readonly ScaffoldKind[] = [featureKind, modelKind];
