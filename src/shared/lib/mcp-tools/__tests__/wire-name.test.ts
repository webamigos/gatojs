import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { wireName } from "../wire-name";

const name = fc.stringMatching(/^[a-z0-9-]{1,20}$/);

describe("wireName", () => {
  it.each([
    ["uploads.delete", "uploads_delete"],
    ["uploads.list", "uploads_list"],
    ["audit-logs.list", "audit-logs_list"],
    ["organizations.list-members", "organizations_list-members"],
    ["mcp.whoami", "mcp_whoami"],
  ])("sends %s as %s", (key, expected) => {
    expect(wireName(key)).toBe(expected);
  });

  test.prop([name, name])(
    "keeps the module and the tool name around one underscore",
    (module, tool) => {
      const wire = wireName(`${module}.${tool}`);
      expect(wire).toMatch(/^[a-z0-9_-]+$/);
      expect(wire.split("_")).toEqual([module, tool]);
    },
  );
});
