// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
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

function modulesRegion(relativePath: string): string[] {
  const region = read(relativePath)
    .split("# gato:modules:start")[1]
    ?.split("# gato:modules:end")[0];
  if (region === undefined) {
    throw new Error(`${relativePath} has no gato:modules region`);
  }
  return region.split(/\r?\n/);
}

function blockUnder(lines: string[], header: string): string[] {
  const start = lines.indexOf(header);
  if (start === -1) {
    return [];
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.trim() === "");
  return end === -1 ? rest : rest.slice(0, end);
}

type Combo = { name: string; modules: string };
type Workflow = {
  jobs: Record<string, { strategy?: { matrix?: { combo?: Combo[] } } }>;
};

function allCombos(): { job: string; modules: string[] }[] {
  const workflow = parse(read(".github/workflows/gatojs.yml")) as Workflow;
  return Object.entries(workflow.jobs).flatMap(([job, definition]) =>
    (definition.strategy?.matrix?.combo ?? [])
      .filter((combo) => combo.name === "all")
      .map((combo) => ({ job, modules: combo.modules.split(",") })),
  );
}

const SES_ENV = [
  { name: "SES_REGION", example: "", required: false },
  { name: "SES_CONFIGURATION_SET", example: "", required: false },
];

describe("the mail-ses manifest", () => {
  const manifest = () => readJson("gato/modules/mail-ses.json");

  it("names the module and starts at version 0.1.0", () => {
    expect(manifest().name).toBe("mail-ses");
    expect(manifest().version).toBe("0.1.0");
  });

  it("describes SES over the AWS API", () => {
    expect(manifest().description).toBe(
      "Send mail through Amazon SES over the AWS API (MAIL_PROVIDER=ses)",
    );
  });

  it("owns only src/features/mail-ses and requires no other module", () => {
    expect(manifest().files).toEqual(["src/features/mail-ses/**"]);
    expect(manifest().requires).toEqual([]);
  });

  it("depends on @aws-sdk/client-sesv2 only", () => {
    expect(manifest().dependencies).toEqual({
      "@aws-sdk/client-sesv2": "^3.1192.0",
    });
  });

  it("lists SES_REGION and SES_CONFIGURATION_SET as optional env, not the AWS keys", () => {
    expect(manifest().env).toEqual(SES_ENV);
  });

  it("has no schema relations, compose file or workspaces", () => {
    expect(manifest().schemaRelations).toEqual([]);
    expect(manifest().compose).toBeNull();
    expect(manifest().workspaces).toEqual([]);
  });
});

describe("mail-ses in the repository", () => {
  it("is recorded in .gato/state.json with its 0.1.0 manifest", () => {
    const state = readJson(".gato/state.json") as {
      modules: Record<string, { manifest: { name: string; version: string } }>;
    };

    expect(state.modules["mail-ses"]?.manifest).toMatchObject({
      name: "mail-ses",
      version: "0.1.0",
    });
  });

  it("has an extension-points.json object", () => {
    const file = "src/features/mail-ses/extension-points.json";

    expect(existsSync(path.join(repoRoot, file))).toBe(true);
    expect(readJson(file)).toBeTypeOf("object");
  });

  it("adds the SDK to the root package.json with the manifest range", () => {
    const pkg = readJson("package.json") as {
      dependencies: Record<string, string>;
    };

    expect(pkg.dependencies["@aws-sdk/client-sesv2"]).toBe("^3.1192.0");
  });

  it("puts SES_REGION and SES_CONFIGURATION_SET under a mail-ses block in .env.example", () => {
    expect(blockUnder(modulesRegion(".env.example"), "# mail-ses")).toEqual([
      "SES_REGION=",
      "SES_CONFIGURATION_SET=",
    ]);
  });

  it("does not add the AWS access keys to .env.example", () => {
    expect(read(".env.example")).not.toContain("AWS_ACCESS_KEY_ID");
    expect(read(".env.example")).not.toContain("AWS_SECRET_ACCESS_KEY");
  });

  it("registers the transport and the env schema in the generated server registry", () => {
    const registry = read("src/server-registry.generated.ts");

    expect(registry).toContain('from "@/features/mail-ses/mail-transport"');
    expect(registry).toContain('from "@/features/mail-ses/env"');
    const transportsLine = registry
      .split("\n")
      .find((line) => line.startsWith("export const moduleMailTransports ="));
    expect(transportsLine).toContain('{ module: "mail-ses", value: ');
  });

  it("adds mail-ses to every all combo of the GatoJS workflow", () => {
    const combos = allCombos();

    expect(combos.length).toBeGreaterThan(0);
    expect(
      combos.filter((combo) => !combo.modules.includes("mail-ses")),
    ).toEqual([]);
  });
});
