import { z } from "zod";
import { hasOpenObject } from "./open-output";
import type { McpTool, McpToolRegistryInput, RegisteredMcpTool } from "./types";
import { wireName } from "./wire-name";

const KEY_PATTERN = /^[a-z0-9-]+\.[a-z0-9-]+$/;
const MAX_KEY_LENGTH = 64;
const NOT_JSON =
  "cannot be described as JSON Schema; use types that JSON has, such as z.iso.datetime() for a date";
const OPEN_OUTPUT =
  "output must list every field; z.looseObject() and catchall() let other fields out";
const FIELD_SEPARATORS = /[_-]/g;
const CREDENTIAL_FIELDS: ReadonlySet<string> = new Set([
  "token",
  "sessiontoken",
  "accesstoken",
  "refreshtoken",
  "apikey",
  "authorization",
  "password",
  "secret",
  "clientsecret",
  "cookie",
]);

export class McpToolError extends Error {
  name = "McpToolError";
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(problems.join("\n"));
    this.problems = problems;
  }
}

function registeredTools(
  entries: McpToolRegistryInput["tools"],
): RegisteredMcpTool[] {
  return entries.flatMap(({ module, value }) =>
    Object.entries(value.tools).map(([key, definition]) => ({
      key,
      wireName: wireName(key),
      module,
      definition,
    })),
  );
}

type ToolEntry = McpToolRegistryInput["tools"][number];

function namesItsModule({ module, value }: ToolEntry): boolean {
  return value.module === module;
}

function declaredModuleProblems(entries: readonly ToolEntry[]): string[] {
  return entries
    .filter((entry) => !namesItsModule(entry))
    .map(
      ({ module, value }) =>
        `module ${module} declares its tools as module ${value.module}`,
    );
}

function keyProblems({ key, module }: RegisteredMcpTool): string[] {
  return [
    ...(key.startsWith(`${module}.`)
      ? []
      : [`tool key ${key} is not owned by module ${module}`]),
    ...(KEY_PATTERN.test(key)
      ? []
      : [`tool key ${key} must match ${KEY_PATTERN.source}`]),
    ...(key.length > MAX_KEY_LENGTH
      ? [`tool key ${key} is longer than ${MAX_KEY_LENGTH} characters`]
      : []),
  ];
}

function wireNameProblems([name, sameName]: [
  string,
  readonly RegisteredMcpTool[],
]): string[] {
  const [first, ...others] = sameName.map(({ key }) => key);
  return others.map(
    (key) => `tool keys ${first} and ${key} have the same wire name ${name}`,
  );
}

function isCredentialField(field: string): boolean {
  return CREDENTIAL_FIELDS.has(
    field.replace(FIELD_SEPARATORS, "").toLowerCase(),
  );
}

function schemaProblems(schema: z.ZodObject, io: "input" | "output"): string[] {
  try {
    z.toJSONSchema(schema, { io });
    return [];
  } catch {
    // WHY: Zod names only the type it cannot describe, and the problem already says what to use.
    return [`${io} ${NOT_JSON}`];
  }
}

function inputProblems(input: unknown): string[] {
  if (!(input instanceof z.ZodObject) || input.def.catchall !== undefined) {
    return ["input must be a z.object()"];
  }
  return [
    ...Object.keys(input.shape)
      .filter(isCredentialField)
      .map((field) => `input field ${field} looks like a credential`),
    ...schemaProblems(input, "input"),
  ];
}

function outputProblems(output: unknown): string[] {
  if (!(output instanceof z.ZodObject)) {
    return ["output must be a z.object()"];
  }
  const problems = schemaProblems(output, "output");
  // WHY: a schema that JSON Schema can describe has an end, so only then it is safe to walk it.
  return problems.length === 0 && hasOpenObject(output)
    ? [OPEN_OUTPUT]
    : problems;
}

function isQueryTool({ kind, annotations }: McpTool): boolean {
  return (
    kind === "query" &&
    annotations.readOnlyHint === true &&
    annotations.openWorldHint === false
  );
}

function permissionProblems(
  { module, definition: { permission } }: RegisteredMcpTool,
  modules: McpToolRegistryInput["modules"],
): string[] {
  if (permission === undefined) {
    return [];
  }
  const owners = modules.filter(({ permissions }) =>
    Object.keys(permissions ?? {}).includes(permission),
  );
  if (owners.length === 0) {
    return [`permission ${permission} is not declared by any module`];
  }
  return owners.some(({ key }) => key === module)
    ? []
    : [`permission ${permission} is not declared by module ${module}`];
}

function definitionProblems(
  tool: RegisteredMcpTool,
  modules: McpToolRegistryInput["modules"],
): string[] {
  const { key, definition } = tool;
  return [
    ...(isQueryTool(definition) ? [] : ["must be made with defineQueryTool"]),
    ...inputProblems(definition.input),
    ...outputProblems(definition.output),
    ...permissionProblems(tool, modules),
  ].map((problem) => `tool ${key}: ${problem}`);
}

export interface CheckedMcpTools {
  tools: readonly RegisteredMcpTool[];
  problems: readonly string[];
}

export function checkedMcpTools({
  tools: entries,
  modules,
}: McpToolRegistryInput): CheckedMcpTools {
  const checked = registeredTools(entries).map((tool) => ({
    tool,
    problems: [...keyProblems(tool), ...definitionProblems(tool, modules)],
  }));
  const byWireName = Map.groupBy(
    checked.map(({ tool }) => tool),
    ({ wireName: name }) => name,
  );
  const sharedWireNames = new Set(
    [...byWireName]
      .filter(([, sameName]) => sameName.length > 1)
      .map(([name]) => name),
  );
  const misnamedModules = new Set(
    entries
      .filter((entry) => !namesItsModule(entry))
      .map(({ module }) => module),
  );
  return {
    tools: checked
      .filter(
        ({ tool, problems }) =>
          problems.length === 0 &&
          !sharedWireNames.has(tool.wireName) &&
          !misnamedModules.has(tool.module),
      )
      .map(({ tool }) => tool),
    problems: [
      ...declaredModuleProblems(entries),
      ...checked.flatMap(({ problems }) => problems),
      ...[...byWireName].flatMap(wireNameProblems),
    ].sort(),
  };
}

export function mcpToolRegistry(
  input: McpToolRegistryInput,
): readonly RegisteredMcpTool[] {
  const { tools, problems } = checkedMcpTools(input);
  if (problems.length > 0) {
    throw new McpToolError(problems);
  }
  return tools;
}

export function toolKeyOfWireName(
  entries: McpToolRegistryInput["tools"],
  name: string | undefined,
): string | undefined {
  return registeredTools(entries).find((tool) => tool.wireName === name)?.key;
}
