import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import {
  uploadListInputSchema,
  uploadListSchema,
} from "./contracts/upload-list.schemas";
import { listUploadsQuery } from "./services/queries/list-uploads-query";

export const mcpTools = defineMcpTools("uploads", {
  "uploads.list": defineQueryTool({
    title: "List files",
    description:
      "Lists the files of the organization, newest first: name, MIME type, size in bytes, purpose, upload time and the name of the uploader. Without the permission to see all files it lists only your own files. When hasMore is true, add the number of returned items to offset to read on.",
    input: uploadListInputSchema,
    output: uploadListSchema,
    run: listUploadsQuery,
  }),
});
