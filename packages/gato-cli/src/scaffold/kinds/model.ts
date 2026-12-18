import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { GATO_STATE_PATH, renderState } from "../../manifest/state.js";
import { existingFeatureNameProblem, modelNameProblem } from "../names.js";
import { readPrismaModels } from "../prisma-models.js";
import { addManifestEntries } from "../state-edit.js";
import {
  modelTemplate,
  modelKebab,
  relationFieldName,
  snakePlural,
} from "../templates/prisma-model.js";
import type {
  PlannedCreate,
  PlannedEdit,
  ProjectFacts,
  ScaffoldKind,
} from "../types.js";

const TABLE_NAME = /^[a-z][a-z0-9_]*$/;
const ORGANIZATION = "Organization";

function tableProblem(table: string): string | null {
  return TABLE_NAME.test(table)
    ? null
    : `Table name "${table}": use lowercase letters, digits and underscores, start with a letter`;
}

function relationDeclaredBy(facts: ProjectFacts, field: string): string | null {
  const declared = {
    ...facts.state.modules,
    ...facts.state.projectModules,
  };
  for (const [module, entry] of Object.entries(declared)) {
    const clashes = entry.manifest.schemaRelations.some(
      (relation) =>
        relation.model === ORGANIZATION &&
        relation.field.split(" ")[0] === field,
    );
    if (clashes) {
      return module;
    }
  }
  return null;
}

function relationProblem(facts: ProjectFacts, field: string): string | null {
  const module = relationDeclaredBy(facts, field);
  return module === null
    ? null
    : `Relation field ${ORGANIZATION}.${field} is already declared by module ${module}; pass another model name`;
}

async function modelProblem(
  facts: ProjectFacts,
  model: string,
): Promise<string | null> {
  const nameProblem = modelNameProblem(model);
  if (nameProblem !== null) {
    return nameProblem;
  }
  const existing = (await readPrismaModels(facts.projectDir)).find(
    (block) => block.name === model,
  );
  if (existing !== undefined) {
    return `Model ${model} already exists in ${existing.file}`;
  }
  return relationProblem(facts, relationFieldName(model));
}

export const modelKind: ScaffoldKind = {
  name: "model",
  usage: "model <feature> <Name> [--table <name>]",
  positionals: ["feature", "Name"],
  options: { table: { type: "string" } },
  async plan({ facts, positionals, values, distribution }) {
    const [feature, model] = positionals;
    const table =
      typeof values.table === "string" ? values.table : snakePlural(model);
    const relationField = relationFieldName(model);
    const problems = [
      await existingFeatureNameProblem(feature, facts, distribution),
      await modelProblem(facts, model),
      typeof values.table === "string" ? tableProblem(table) : null,
    ].filter((problem) => problem !== null);
    if (problems.length > 0) {
      return { refused: problems };
    }
    const file = `prisma/schema/${feature}.prisma`;
    const block = modelTemplate({ model, table });
    const creates: PlannedCreate[] = [];
    const edits: PlannedEdit[] = [];
    if (existsSync(join(facts.projectDir, file))) {
      const previous = await readFile(join(facts.projectDir, file), "utf8");
      edits.push({ path: file, previous, next: `${previous}\n${block}` });
    } else {
      creates.push({ path: file, content: block });
    }
    const previousState = await readFile(
      join(facts.projectDir, GATO_STATE_PATH),
      "utf8",
    );
    const nextState = renderState(
      addManifestEntries(facts.state, feature, {
        files: [file],
        schemaRelations: [
          { model: ORGANIZATION, field: `${relationField} ${model}[]` },
        ],
      }),
    );
    edits.push({
      path: GATO_STATE_PATH,
      previous: previousState,
      next: nextState,
    });
    return {
      creates,
      edits,
      problems: [],
      skipped: [],
      toTranslate: [],
      nextSteps: [
        `npx prisma migrate dev --name add-${modelKebab(model)}`,
        "npm run db:generate",
      ],
      tests: [],
      generate: true,
    };
  },
};
