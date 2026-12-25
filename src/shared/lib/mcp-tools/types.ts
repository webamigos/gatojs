import type { z } from "zod";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import type { ModuleEntry } from "@/shared/lib/modules/gato-config";

export type McpObjectSchema = z.ZodObject<
  z.core.$ZodShape,
  z.core.$ZodObjectConfig
>;

export interface McpQueryToolDeclaration<
  I extends McpObjectSchema = McpObjectSchema,
  O extends McpObjectSchema = McpObjectSchema,
> {
  title: string;
  description: string;
  input: I;
  output: O;
  permission?: string;
  run(input: z.output<I>): Promise<z.input<O>> | z.input<O>;
}

export interface McpQueryTool<
  I extends McpObjectSchema = McpObjectSchema,
  O extends McpObjectSchema = McpObjectSchema,
> extends McpQueryToolDeclaration<I, O> {
  readonly kind: "query";
  readonly annotations: {
    readonly readOnlyHint: true;
    readonly openWorldHint: false;
  };
}

export type McpTool = McpQueryTool;

export type McpToolMap = Record<string, McpTool>;

export interface ModuleMcpTools {
  module: string;
  tools: McpToolMap;
}

export interface McpToolRegistryInput {
  tools: readonly ModuleEntry<ModuleMcpTools>[];
  modules: readonly Pick<ModuleDef, "key" | "permissions">[];
}

export interface RegisteredMcpTool {
  key: string;
  wireName: string;
  module: string;
  definition: McpTool;
}
