import { GATO_COMMAND } from "../../cli.js";
import { addTool } from "../mcp-tools-file.js";
import {
  displayName,
  existingFeatureNameProblem,
  kebabNameProblem,
} from "../names.js";
import { type QueryParameters, readQuerySignature } from "../query-file.js";
import { addRowType } from "../templates/contracts.js";
import { addCatalogEntries } from "../templates/extension-points.js";
import {
  type McpToolInput,
  toolEntry,
  toolImports,
  toolsFileTemplate,
} from "../templates/mcp-tool.js";
import { modelWords, snakePlural } from "../templates/prisma-model.js";
import { queryExportName, queryTemplate } from "../templates/query.js";
import type {
  ProjectFacts,
  ScaffoldKind,
  ScaffoldPlan,
  ScaffoldRefusal,
  TestHint,
} from "../types.js";
import {
  bindModel,
  type FileChanges,
  fileChange,
  isolationTestHint,
  kindProblem,
  mergeChanges,
  permissionProblem,
  queryFilePath,
  readOptional,
  readOptionalJson,
  readQuery,
} from "./data-access.js";

const TOOL_KINDS = ["list", "get"] as const;
const MAX_KEY_LENGTH = 64;
const MCP_MODULE = "mcp";

type ToolKindName = (typeof TOOL_KINDS)[number];

type ToolRequest = {
  feature: string;
  name: string;
  key: string;
  kind: ToolKindName;
  model: string | undefined;
  query: string | undefined;
  permission: string | undefined;
};

type PlannedQuery = {
  tool: Pick<McpToolInput, "title" | "description" | "query" | "fields">;
  changes: FileChanges[];
};

function keyLengthProblem(key: string): string | null {
  return key.length > MAX_KEY_LENGTH
    ? `Tool key "${key}" is longer than ${MAX_KEY_LENGTH} characters; use a shorter name`
    : null;
}

function queryOptionProblem(
  values: Record<string, string | boolean | undefined>,
): string | null {
  return values.query !== undefined &&
    (values.kind !== undefined || values.model !== undefined)
    ? "--query uses an existing query; drop --kind and --model"
    : null;
}

function newQueryTitle({ name, kind }: ToolRequest, model: string): string {
  if (name.includes("-")) {
    return displayName(name);
  }
  const subject =
    kind === "get"
      ? modelWords(model, " ")
      : snakePlural(model).replaceAll("_", " ");
  return `${displayName(name)} ${subject}`;
}

function existingQueryTitle(
  { name, feature }: ToolRequest,
  query: string,
): string {
  const described = [name, query].find((candidate) => candidate.includes("-"));
  return displayName(described ?? `${name}-${feature}`);
}

async function planNewQuery(
  facts: ProjectFacts,
  request: ToolRequest,
): Promise<PlannedQuery | { problem: string }> {
  const { feature, name, kind } = request;
  const path = queryFilePath(feature, name);
  if ((await readOptional(facts.projectDir, path)) !== null) {
    return {
      problem: `Query ${name} already exists: ${path}; pass --query ${name} to use it`,
    };
  }
  const binding = await bindModel(facts.projectDir, {
    feature,
    requested: request.model,
    noModelProblem: `Feature ${feature} has no model; run: ${GATO_COMMAND} new model ${feature} <Name>, or pass --query <name>`,
  });
  if ("problem" in binding) {
    return binding;
  }
  const model = binding.block.name;
  const isGet = kind === "get";
  const words = modelWords(model, " ");
  const typesPath = `src/features/${feature}/contracts/${feature}.types.ts`;
  const previousTypes = await readOptional(facts.projectDir, typesPath);
  return {
    tool: {
      title: newQueryTitle(request, model),
      description: isGet
        ? `Returns one ${words} record of the organization by its id.`
        : `Lists the ${words} records of the organization, newest first.`,
      query: { name, parameters: isGet ? "id" : "limit-offset" },
      fields: "row",
    },
    changes: [
      fileChange(
        path,
        null,
        queryTemplate({
          feature,
          name,
          kind: isGet ? "get" : "paged-list",
          model,
        }),
      ),
      fileChange(typesPath, previousTypes, addRowType(previousTypes, model)),
    ],
  };
}

async function useExistingQuery(
  facts: ProjectFacts,
  request: ToolRequest,
  name: string,
): Promise<PlannedQuery | { problem: string }> {
  const { feature } = request;
  const existing = await readQuery(facts.projectDir, feature, name);
  if ("problem" in existing) {
    return existing;
  }
  const { source, exportName, path } = existing;
  const signature = readQuerySignature(source, exportName);
  if (signature === null) {
    return {
      problem: `Cannot read the signature of ${exportName} in ${path}; use a query that takes no parameter, (limit: number), (limit: number, offset: number) or (id: string)`,
    };
  }
  const { parameters, returnsRows } = signature;
  if (!returnsRows) {
    return {
      problem: `${exportName} in ${path} does not return rows; use a query that returns a list, or one record or null for (id: string)`,
    };
  }
  return {
    tool: {
      title: existingQueryTitle(request, name),
      description:
        parameters === "id"
          ? `Returns one record of the organization from the ${feature} module by its id.`
          : `Lists records of the organization from the ${feature} module.`,
      query: { name, parameters },
      fields: "id",
    },
    changes: [],
  };
}

async function toolsFileChange(
  facts: ProjectFacts,
  path: string,
  tool: McpToolInput,
): Promise<FileChanges | { problem: string }> {
  const previous = await readOptional(facts.projectDir, path);
  if (previous === null) {
    return fileChange(path, null, toolsFileTemplate(tool));
  }
  const added = addTool(previous, {
    feature: tool.feature,
    path,
    key: tool.key,
    entry: toolEntry(tool),
    imports: toolImports(tool),
  });
  return "problem" in added ? added : fileChange(path, previous, added.next);
}

function existingQuerySteps(
  key: string,
  exportName: string,
  parameters: QueryParameters,
): string[] {
  const readsEveryRow = `${exportName} reads every row before the limit applies; let it take (limit: number, offset: number) when the list can grow`;
  const asksOneMore = `${key} asks ${exportName} for one row more than the limit to set hasMore; the query must allow 101 rows and keep a stable order (createdAt, then id)`;
  const cannotPage = `${key} cannot page: ${exportName} takes no offset, so AI apps read at most the first 100 rows`;
  const steps: Record<QueryParameters, string[]> = {
    none: [readsEveryRow, cannotPage],
    limit: [asksOneMore, cannotPage],
    "limit-offset": [asksOneMore],
    id: [],
  };
  return steps[parameters];
}

function nextSteps(input: {
  facts: ProjectFacts;
  request: ToolRequest;
  parameters: QueryParameters;
  toolsPath: string;
}): string[] {
  const { facts, request, parameters, toolsPath } = input;
  const { key, query, permission } = request;
  return [
    `Edit ${key} in ${toolsPath}: say in title and description what it returns and when to use it, and list in output and run the fields AI apps may read`,
    ...(query === undefined
      ? []
      : existingQuerySteps(key, queryExportName(query), parameters)),
    ...(permission === undefined
      ? [
          `Every member can use ${key}; to limit it, add permission: "<key>" to it in ${toolsPath}`,
        ]
      : []),
    ...(Object.hasOwn(facts.state.modules, MCP_MODULE)
      ? []
      : [`Serve the tool to AI apps: ${GATO_COMMAND} add ${MCP_MODULE}`]),
    "npm run verify",
  ];
}

async function requestProblems(
  facts: ProjectFacts,
  request: ToolRequest,
  values: Record<string, string | boolean | undefined>,
): Promise<string[]> {
  const { feature, name, kind, key, query } = request;
  return [
    await existingFeatureNameProblem(feature, facts),
    kebabNameProblem("Tool", name),
    query === undefined ? null : kebabNameProblem("Query", query),
    queryOptionProblem(values),
    kindProblem(kind, TOOL_KINDS),
    keyLengthProblem(key),
  ].filter((problem) => problem !== null);
}

function toolTests(request: ToolRequest): TestHint[] {
  const { feature, name, key, query } = request;
  const newQuery = query === undefined ? [queryExportName(name)] : [];
  return [
    isolationTestHint(feature, ...newQuery, key),
    {
      kind: "unit",
      path: `src/features/${feature}/__tests__/mcp-tools.test.ts`,
      subjects: [key],
    },
  ];
}

async function planTool(
  facts: ProjectFacts,
  request: ToolRequest,
): Promise<ScaffoldPlan | ScaffoldRefusal> {
  const { feature, key, permission, query } = request;
  const featureDir = `src/features/${feature}`;
  const modulePath = `${featureDir}/module.ts`;
  const toolsPath = `${featureDir}/mcp-tools.ts`;
  const catalogPath = `${featureDir}/extension-points.json`;
  const refusedPermission = permissionProblem({
    feature,
    permission,
    moduleSource: await readOptional(facts.projectDir, modulePath),
    modulePath,
    subject: "tool",
  });
  const planned =
    query === undefined
      ? await planNewQuery(facts, request)
      : await useExistingQuery(facts, request, query);
  const toolsChange =
    "problem" in planned
      ? planned
      : await toolsFileChange(facts, toolsPath, {
          feature,
          key,
          permission,
          ...planned.tool,
        });
  if (
    refusedPermission !== null ||
    "problem" in planned ||
    "problem" in toolsChange
  ) {
    return {
      refused: [
        refusedPermission,
        "problem" in toolsChange ? toolsChange.problem : null,
      ].filter((problem) => problem !== null),
    };
  }
  const { tool, changes } = planned;
  const previousCatalog = await readOptionalJson(facts.projectDir, catalogPath);
  const catalog = addCatalogEntries(previousCatalog, {
    feature,
    mcpTools: { [key]: tool.description },
  });
  return {
    ...mergeChanges([
      ...changes,
      toolsChange,
      fileChange(catalogPath, previousCatalog, catalog),
    ]),
    problems: [],
    skipped: [],
    toTranslate: [],
    nextSteps: nextSteps({
      facts,
      request,
      parameters: tool.query.parameters,
      toolsPath,
    }),
    tests: toolTests(request),
    generate: true,
  };
}

export const mcpToolKind: ScaffoldKind = {
  name: "mcp-tool",
  usage:
    "mcp-tool <feature> <name> [--kind list|get] [--model <Name>] [--query <name>] [--permission <key>]",
  positionals: ["feature", "name"],
  options: {
    kind: { type: "string" },
    model: { type: "string" },
    query: { type: "string" },
    permission: { type: "string" },
  },
  async plan({ facts, positionals, values }) {
    const [feature, name] = positionals;
    const request: ToolRequest = {
      feature,
      name,
      key: `${feature}.${name}`,
      kind: (values.kind ?? "list") as ToolKindName,
      model: values.model as string | undefined,
      query: values.query as string | undefined,
      permission: values.permission as string | undefined,
    };
    const problems = await requestProblems(facts, request, values);
    if (problems.length > 0) {
      return { refused: problems };
    }
    return planTool(facts, request);
  },
};
