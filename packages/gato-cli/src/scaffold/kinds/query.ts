import { commandPrefix } from "../../cli.js";
import { existingFeatureNameProblem, kebabNameProblem } from "../names.js";
import { addRowType } from "../templates/contracts.js";
import { queryExportName, queryTemplate } from "../templates/query.js";
import type { ScaffoldKind } from "../types.js";
import {
  bindModel,
  fileChange,
  isolationTestHint,
  kindProblem,
  mergeChanges,
  readOptional,
} from "./data-access.js";

const QUERY_KINDS = ["list", "get"] as const;

type QueryKindName = (typeof QUERY_KINDS)[number];

export const queryKind: ScaffoldKind = {
  name: "query",
  usage: "query <feature> <name> [--kind list|get] [--model <Name>]",
  positionals: ["feature", "name"],
  options: {
    kind: { type: "string", default: "list" },
    model: { type: "string" },
  },
  async plan({ facts, positionals, values, distribution }) {
    const [feature, name] = positionals;
    const kind = String(values.kind);
    const problems = [
      await existingFeatureNameProblem(feature, facts, distribution),
      kebabNameProblem("Query", name),
      kindProblem(kind, QUERY_KINDS),
    ].filter((problem) => problem !== null);
    if (problems.length > 0) {
      return { refused: problems };
    }
    const binding = await bindModel(facts.projectDir, {
      feature,
      requested: values.model as string | undefined,
      noModelProblem: `Feature ${feature} has no model; run: ${commandPrefix(distribution)} new model ${feature} <Name>`,
    });
    if ("problem" in binding) {
      return { refused: [binding.problem] };
    }
    const model = binding.block.name;
    const featureDir = `src/features/${feature}`;
    const typesPath = `${featureDir}/contracts/${feature}.types.ts`;
    const previousTypes = await readOptional(facts.projectDir, typesPath);
    const { creates, edits } = mergeChanges([
      fileChange(
        `${featureDir}/services/queries/${name}-query.ts`,
        null,
        queryTemplate({ feature, name, kind: kind as QueryKindName, model }),
      ),
      fileChange(typesPath, previousTypes, addRowType(previousTypes, model)),
    ]);
    return {
      creates,
      edits,
      problems: [],
      skipped: [],
      toTranslate: [],
      nextSteps: ["npm run verify"],
      tests: [isolationTestHint(feature, queryExportName(name))],
      generate: false,
    };
  },
};
