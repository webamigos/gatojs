import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import {
  memberDirectoryInputSchema,
  memberDirectorySchema,
} from "./contracts/member-directory.schemas";
import { listMembersQuery } from "./services/queries/list-members-query";

export const mcpTools = defineMcpTools("organizations", {
  "organizations.list-members": defineQueryTool({
    title: "List members",
    description:
      "Lists the members of the organization by name: user id, name, role and whether the account is suspended. When hasMore is true, add the number of returned items to offset to read on.",
    input: memberDirectoryInputSchema,
    output: memberDirectorySchema,
    permission: "organizations.view-members",
    run: listMembersQuery,
  }),
});
