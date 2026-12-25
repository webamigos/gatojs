import type { PermissionKey } from "@/extension-points.generated";
import { modules } from "@/modules.data.generated";
import { checkModuleAccess } from "@/shared/lib/auth/require-module-access";
import { checkPermission } from "@/shared/lib/auth/require-permission";
import { logger } from "@/shared/lib/logger";
import { checkedMcpTools } from "@/shared/lib/mcp-tools/registry";
import type {
  McpToolRegistryInput,
  RegisteredMcpTool,
} from "@/shared/lib/mcp-tools/types";
import { oncePerKey } from "./once-per-key";

export type ToolsOfCaller = ReadonlyMap<string, RegisteredMcpTool>;

async function allowedKeys<K extends string>(
  keys: readonly K[],
  check: (key: K) => Promise<object | null>,
): Promise<ReadonlySet<string>> {
  const distinct = [...new Set(keys)];
  const allowed = await Promise.all(
    distinct.map(async (key) => (await check(key)) !== null),
  );
  return new Set(distinct.filter((_key, index) => allowed[index]));
}

const usableTools = oncePerKey(
  (entries: McpToolRegistryInput["tools"]): readonly RegisteredMcpTool[] => {
    const { tools, problems } = checkedMcpTools({ tools: entries, modules });
    if (problems.length > 0) {
      logger.error("[MCP] Tools that break the rules are left out", {
        problems,
      });
    }
    return tools;
  },
);

export async function toolsOfCaller(
  entries: McpToolRegistryInput["tools"],
): Promise<ToolsOfCaller> {
  const tools = usableTools(entries);
  const permissionKeys = tools.flatMap(({ definition: { permission } }) =>
    permission === undefined ? [] : [permission as PermissionKey],
  );
  const openModules = await allowedKeys(
    tools.map(({ module }) => module),
    checkModuleAccess,
  );
  const permissions = await allowedKeys(permissionKeys, checkPermission);
  return new Map(
    tools
      .filter(
        ({ module, definition: { permission } }) =>
          openModules.has(module) &&
          (permission === undefined || permissions.has(permission)),
      )
      .map((tool) => [tool.wireName, tool]),
  );
}
