// @vitest-environment node
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  resolvedPath,
  specifiersOf,
} from "../../lib/architecture/import-specifiers";
import { listFiles, readRepoFile } from "../../lib/architecture/repo-files";

vi.mock("@/gato.config", () => ({
  default: { modules: { mcp: { enabled: false } } },
}));

import { moduleMcpTools } from "@/mcp-tools.generated";
import { modules } from "@/modules.data.generated";
import { mcpToolRegistry } from "@/shared/lib/mcp-tools/registry";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const SOURCE_FILE =
  /^src\/features\/(uploads|audit-logs|organizations|contacts|catalog)\/(?!.*__tests__).*\.tsx?$/;

describe("the read tools of a project without the mcp module", () => {
  it("are in the generated list and build a registry", () => {
    const tools = mcpToolRegistry({ tools: moduleMcpTools, modules });

    expect(
      tools
        .map(({ key, wireName, module, definition: { permission } }) => ({
          key,
          wireName,
          module,
          permission,
        }))
        .sort((left, right) => left.key.localeCompare(right.key)),
    ).toEqual([
      {
        key: "audit-logs.list",
        wireName: "audit-logs_list",
        module: "audit-logs",
        permission: undefined,
      },
      {
        key: "catalog.get-price",
        wireName: "catalog_get-price",
        module: "catalog",
        permission: "catalog.view",
      },
      {
        key: "catalog.search-products",
        wireName: "catalog_search-products",
        module: "catalog",
        permission: "catalog.view",
      },
      {
        key: "contacts.get-company",
        wireName: "contacts_get-company",
        module: "contacts",
        permission: "contacts.view",
      },
      {
        key: "contacts.get-person",
        wireName: "contacts_get-person",
        module: "contacts",
        permission: "contacts.view",
      },
      {
        key: "contacts.list-follow-ups",
        wireName: "contacts_list-follow-ups",
        module: "contacts",
        permission: "contacts.view",
      },
      {
        key: "contacts.search-companies",
        wireName: "contacts_search-companies",
        module: "contacts",
        permission: "contacts.view",
      },
      {
        key: "organizations.list-members",
        wireName: "organizations_list-members",
        module: "organizations",
        permission: "organizations.view-members",
      },
      {
        key: "uploads.list",
        wireName: "uploads_list",
        module: "uploads",
        permission: undefined,
      },
    ]);
  });

  it("come from modules that import nothing of the mcp module", () => {
    const imports = listFiles(repoRoot, "src/features", (file) =>
      SOURCE_FILE.test(file),
    ).flatMap((file) =>
      specifiersOf(file, readRepoFile(repoRoot, file))
        .filter((specifier) =>
          resolvedPath(file, specifier)?.startsWith("src/features/mcp/"),
        )
        .map((specifier) => `${file} imports ${specifier}`),
    );

    expect(imports).toEqual([]);
  });
});
