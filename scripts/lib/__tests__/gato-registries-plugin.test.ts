// @vitest-environment node
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { gatoRegistriesPlugin } from "../gato-registries-plugin";

const HOOK = Symbol.for("gato.test.registry-config");
const GENERATED = "/app/src/modules.data.generated.ts";
const IMPORT = 'import gatoConfig from "@/gato.config";';

function transform(code: string, id: string): string | null {
  return gatoRegistriesPlugin().transform(code, id)?.code ?? null;
}

function configOf(source: string, projectConfig: unknown): unknown {
  const body = source.replace('import projectConfig from "@/gato.config";', "");
  return new Function("projectConfig", `${body}\nreturn gatoConfig;`)(
    projectConfig,
  );
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, HOOK);
});

describe("gatoRegistriesPlugin", () => {
  it("lets a generated registry read the config through the hook of the test", () => {
    const code = transform(IMPORT, GENERATED) ?? "";
    Object.assign(globalThis, {
      [HOOK]: (config: object) => ({ ...config, timezone: "UTC" }),
    });

    expect(configOf(code, { modules: {} })).toEqual({
      modules: {},
      timezone: "UTC",
    });
  });

  it("keeps the project's config when the test has no hook", () => {
    const projectConfig = { modules: {} };

    expect(configOf(transform(IMPORT, GENERATED) ?? "", projectConfig)).toBe(
      projectConfig,
    );
  });

  it.each([
    "src/modules.data.generated.ts",
    "src/modules.client.generated.ts",
    "src/modules.generated.ts",
    "src/server-registry.generated.ts",
    "src/devtools.generated.ts",
    "src/mcp-tools.generated.ts",
  ])("changes %s", (file) => {
    expect(transform(readFileSync(file, "utf8"), `/app/${file}?v=1`)).toContain(
      "import projectConfig from",
    );
  });

  it("changes a generated registry whose id has a query", () => {
    expect(transform(IMPORT, `${GENERATED}?v=1`)).toContain(
      "import projectConfig from",
    );
  });

  it.each([
    "/app/src/x.generated.ts.bak",
    "/app/src/x.generated.tsx",
    "/app/src/features/x.generated.ts",
  ])("leaves %s alone", (id) => {
    expect(transform(IMPORT, id)).toBeNull();
  });

  it("leaves other files alone", () => {
    expect(transform(IMPORT, "/app/src/proxy.ts")).toBeNull();
    expect(transform("export {};", GENERATED)).toBeNull();
  });
});
