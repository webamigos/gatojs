// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

function read(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

function readJson(relativePath: string): Record<string, unknown> {
  return JSON.parse(read(relativePath)) as Record<string, unknown>;
}

type Combo = { name: string; modules?: string };

function collectCombos(node: unknown): Combo[] {
  if (Array.isArray(node)) {
    return node.flatMap(collectCombos);
  }
  if (node !== null && typeof node === "object") {
    const record = node as Record<string, unknown>;
    const own =
      typeof record.name === "string" && typeof record.modules === "string"
        ? [record as unknown as Combo]
        : [];
    return [...own, ...Object.values(record).flatMap(collectCombos)];
  }
  return [];
}

describe("the mail-resend manifest", () => {
  const manifest = readJson("gato/modules/mail-resend.json");

  it("names the module and describes it", () => {
    expect(manifest.name).toBe("mail-resend");
    expect(manifest.version).toBe("0.1.1");
    expect(manifest.description).toBe(
      "Send mail through Resend (MAIL_PROVIDER=resend, or RESEND_API_KEY alone)",
    );
  });

  it("owns only its feature directory", () => {
    expect(manifest.files).toEqual(["src/features/mail-resend/**"]);
  });

  it("claims the resend dependency at ^6.50.0 and nothing else", () => {
    expect(manifest.dependencies).toEqual({ resend: "^6.50.0" });
  });

  it("declares RESEND_API_KEY as an optional variable with an empty example", () => {
    expect(manifest.env).toEqual([
      { name: "RESEND_API_KEY", example: "", required: false },
    ]);
  });

  it("requires no other module and brings no schema, compose or workspace", () => {
    expect(manifest.requires).toEqual([]);
    expect(manifest.schemaRelations).toEqual([]);
    expect(manifest.compose).toBeNull();
    expect(manifest.workspaces).toEqual([]);
  });
});

describe("the root package.json", () => {
  it("depends on resend ^6.50.0 again, claimed by the mail-resend module", () => {
    const dependencies = readJson("package.json").dependencies as Record<
      string,
      string
    >;

    expect(dependencies.resend).toBe("^6.50.0");
  });
});

describe("the module registration in .gato/state.json", () => {
  it("lists mail-resend among the modules with its version", () => {
    const state = readJson(".gato/state.json");
    const modules = state.modules as Record<string, { version?: string }>;

    expect(modules["mail-resend"]?.version).toBe("0.1.1");
  });
});

describe("the gatojs workflow", () => {
  it("adds mail-resend to every combo that installs all modules", () => {
    const combos = collectCombos(parse(read(".github/workflows/gatojs.yml")));
    const everything = combos.filter((combo) =>
      ["legal", "uploads", "jobs", "encryption"].every((name) =>
        combo.modules?.split(",").includes(name),
      ),
    );

    expect(everything.length).toBeGreaterThanOrEqual(2);
    for (const combo of everything) {
      expect(combo.modules?.split(",")).toContain("mail-resend");
    }
  });
});
