import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { generate } from "../index.js";
import { renderRegistry, type RegistryModule } from "../registry.js";

const base = {
  hasModuleTs: false,
  hasEnv: false,
  hasAuth: false,
  hasAuthClient: false,
  hasAuditSink: false,
  hasEvents: false,
  hasSubscribers: false,
  hasSlots: false,
  hasClientSlots: false,
  hasComponents: false,
  hasCommandHooks: false,
  hasSetup: false,
  hasJobs: false,
  hasJobRuntime: false,
  hasDevtoolsTabs: false,
  hasMailAttachments: false,
  hasLogSink: false,
  hasMailTransport: false,
  hasSignup: false,
  hasSignupServer: false,
  version: "1.0.0",
  locales: [],
};

function moduleWith(
  name: string,
  flags: Partial<RegistryModule>,
): RegistryModule {
  return { name, ...base, ...flags } as RegistryModule;
}

function exportLine(content: string, name: string): string | undefined {
  return content
    .split("\n")
    .find((line) => line.startsWith(`export const ${name}`));
}

function importsOf(content: string, specifier: string): string[] {
  return content
    .split("\n")
    .filter(
      (line) => line.startsWith("import ") && line.endsWith(`"${specifier}";`),
    );
}

const ENTRY_LIST = (name: string, modules: readonly string[]) =>
  new RegExp(
    `^export const ${name} = enabledModuleEntries\\(\\[${modules
      .map((module) => `\\{ module: "${module}", value: \\w+ \\}`)
      .join(", ")}\\], gatoConfig\\);$`,
  );

describe("renderRegistry: sign-up fields and handlers", () => {
  it("a module with signup.ts and signup.server.ts enters the server registry through enabledModuleEntries", () => {
    const { serverRegistry } = renderRegistry(
      [moduleWith("fixture", { hasSignup: true, hasSignupServer: true })],
      ["pl"],
      { hasGatoConfig: true },
    );

    expect(importsOf(serverRegistry, "@/features/fixture/signup")).toHaveLength(
      1,
    );
    expect(
      importsOf(serverRegistry, "@/features/fixture/signup.server"),
    ).toHaveLength(1);
    expect(exportLine(serverRegistry, "signupFieldDefinitions")).toMatch(
      ENTRY_LIST("signupFieldDefinitions", ["fixture"]),
    );
    expect(exportLine(serverRegistry, "signupHandlers")).toMatch(
      ENTRY_LIST("signupHandlers", ["fixture"]),
    );
  });

  it("the client registry exports signupFields through enabledModuleEntries and never imports signup.server", () => {
    const { client } = renderRegistry(
      [moduleWith("fixture", { hasSignup: true, hasSignupServer: true })],
      ["pl"],
      { hasGatoConfig: true },
    );

    expect(importsOf(client, "@/features/fixture/signup")).toHaveLength(1);
    expect(client).not.toContain("signup.server");
    expect(exportLine(client, "signupFields")).toMatch(
      ENTRY_LIST("signupFields", ["fixture"]),
    );
  });

  it("a module with only signup.ts gets field definitions on both sides and no handler entry", () => {
    const { serverRegistry, client } = renderRegistry(
      [moduleWith("fixture", { hasSignup: true })],
      ["pl"],
      { hasGatoConfig: true },
    );

    expect(exportLine(serverRegistry, "signupFieldDefinitions")).toMatch(
      ENTRY_LIST("signupFieldDefinitions", ["fixture"]),
    );
    expect(exportLine(serverRegistry, "signupHandlers")).not.toContain(
      '"fixture"',
    );
    expect(serverRegistry).not.toContain("signup.server");
    expect(exportLine(client, "signupFields")).toMatch(
      ENTRY_LIST("signupFields", ["fixture"]),
    );
  });

  it("two modules keep the input order in every list", () => {
    const { serverRegistry, client } = renderRegistry(
      [
        moduleWith("fixture", { hasSignup: true, hasSignupServer: true }),
        moduleWith("legal", { hasSignup: true, hasSignupServer: true }),
      ],
      ["pl"],
      { hasGatoConfig: true },
    );

    expect(exportLine(serverRegistry, "signupFieldDefinitions")).toMatch(
      ENTRY_LIST("signupFieldDefinitions", ["fixture", "legal"]),
    );
    expect(exportLine(serverRegistry, "signupHandlers")).toMatch(
      ENTRY_LIST("signupHandlers", ["fixture", "legal"]),
    );
    expect(exportLine(client, "signupFields")).toMatch(
      ENTRY_LIST("signupFields", ["fixture", "legal"]),
    );
  });

  it("with no module declaring sign-up fields the three lists still exist and nothing imports a signup file", () => {
    const { serverRegistry, client } = renderRegistry(
      [moduleWith("storage", { hasModuleTs: true })],
      ["pl"],
    );

    expect(exportLine(serverRegistry, "signupFieldDefinitions")).toBeDefined();
    expect(exportLine(serverRegistry, "signupHandlers")).toBeDefined();
    expect(exportLine(client, "signupFields")).toBeDefined();
    expect(serverRegistry).not.toMatch(/\/signup(\.server)?";/);
    expect(client).not.toMatch(/\/signup(\.server)?";/);
  });

  it("keeps sign-up entries out of the data and modules files", () => {
    const { data, server } = renderRegistry(
      [
        moduleWith("fixture", {
          hasModuleTs: true,
          hasSignup: true,
          hasSignupServer: true,
        }),
      ],
      ["pl"],
      { hasGatoConfig: true },
    );

    expect(data).not.toContain("/signup");
    expect(server).not.toContain("/signup");
  });
});

describe("renderRegistry: literal sign-up lines", () => {
  const SERVER_FIELDS_IMPORT =
    'import { signupFields as fixtureSignupFields } from "@/features/fixture/signup";';
  const SERVER_HANDLER_IMPORT =
    'import { signupHandler as fixtureSignupHandler } from "@/features/fixture/signup.server";';
  const SERVER_HELPER_IMPORT =
    'import { enabledModuleEntries } from "@/shared/lib/modules/gato-config";';
  const CLIENT_HELPER_IMPORT =
    'import { enabledModuleEntries, gatoBrandingOf } from "@/shared/lib/modules/gato-config";';

  function lines(content: string): string[] {
    return content.split("\n");
  }

  it("the server registry imports the handler under a module-scoped name and lists it as the fixture entry", () => {
    const { serverRegistry } = renderRegistry(
      [moduleWith("fixture", { hasSignup: true, hasSignupServer: true })],
      ["pl"],
      { hasGatoConfig: true },
    );

    expect(lines(serverRegistry)).toContain(SERVER_HANDLER_IMPORT);
    expect(exportLine(serverRegistry, "signupHandlers")).toBe(
      'export const signupHandlers = enabledModuleEntries([{ module: "fixture", value: fixtureSignupHandler }], gatoConfig);',
    );
  });

  it("the server registry imports the fields under a module-scoped name and lists them as the fixture entry", () => {
    const { serverRegistry } = renderRegistry(
      [moduleWith("fixture", { hasSignup: true, hasSignupServer: true })],
      ["pl"],
      { hasGatoConfig: true },
    );

    expect(lines(serverRegistry)).toContain(SERVER_FIELDS_IMPORT);
    expect(exportLine(serverRegistry, "signupFieldDefinitions")).toBe(
      'export const signupFieldDefinitions = enabledModuleEntries([{ module: "fixture", value: fixtureSignupFields }], gatoConfig);',
    );
  });

  it("the client registry imports the fields under a module-scoped name and lists them as the fixture entry", () => {
    const { client } = renderRegistry(
      [moduleWith("fixture", { hasSignup: true, hasSignupServer: true })],
      ["pl"],
      { hasGatoConfig: true },
    );

    expect(lines(client)).toContain(SERVER_FIELDS_IMPORT);
    expect(exportLine(client, "signupFields")).toBe(
      'export const signupFields = enabledModuleEntries([{ module: "fixture", value: fixtureSignupFields }], gatoConfig);',
    );
  });

  it("a module with only signup.ts makes both registries import enabledModuleEntries from the gato config module", () => {
    const { serverRegistry, client } = renderRegistry(
      [moduleWith("fixture", { hasSignup: true })],
      ["pl"],
      { hasGatoConfig: true },
    );

    expect(lines(serverRegistry)).toContain(SERVER_HELPER_IMPORT);
    expect(lines(client)).toContain(CLIENT_HELPER_IMPORT);
  });

  it("a module with only signup.server.ts makes the server registry import enabledModuleEntries", () => {
    const { serverRegistry } = renderRegistry(
      [moduleWith("fixture", { hasSignupServer: true })],
      ["pl"],
      { hasGatoConfig: true },
    );

    expect(lines(serverRegistry)).toContain(SERVER_HELPER_IMPORT);
    expect(lines(serverRegistry)).toContain(SERVER_HANDLER_IMPORT);
  });

  it("without any sign-up module the client registry imports only gatoBrandingOf from the gato config module", () => {
    const { client } = renderRegistry(
      [moduleWith("storage", { hasModuleTs: true })],
      ["pl"],
      { hasGatoConfig: true },
    );

    expect(lines(client)).toContain(
      'import { gatoBrandingOf } from "@/shared/lib/modules/gato-config";',
    );
  });
});

const tmpDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    tmpDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function put(dir: string, path: string, content: string): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), content);
}

async function makeProject(names: readonly string[]): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "gato-signup-"));
  tmpDirs.push(dir);
  const modules = Object.fromEntries(
    names.map((name) => [
      name,
      {
        version: "1.0.0",
        manifest: {
          name,
          version: "1.0.0",
          description: name,
          files: [`src/features/${name}/**`],
          env: [],
          schemaRelations: [],
          compose: null,
        },
        files: {},
      },
    ]),
  );
  await put(
    dir,
    ".gato/state.json",
    JSON.stringify({
      gatoVersion: "0.0.0",
      gatoFormat: 13,
      locales: ["pl"],
      modules,
    }),
  );
  await put(
    dir,
    "prisma/schema/auth.prisma",
    "// gato:relations:start\n// gato:relations:end\n",
  );
  await put(
    dir,
    "prisma/schema/organizations.prisma",
    "// gato:relations:start\n// gato:relations:end\n",
  );
  await put(
    dir,
    ".env.example",
    "A=1\n# gato:modules:start\n# gato:modules:end\n",
  );
  await put(
    dir,
    "docker-compose.yml",
    "services:\n  # gato:services:start\n  # gato:services:end\n",
  );
  return dir;
}

describe("generate: detecting signup.ts and signup.server.ts", () => {
  it("a module with both files lands in signupFields, signupFieldDefinitions and signupHandlers; a module without them does not", async () => {
    const dir = await makeProject(["fixture", "beta"]);
    await put(dir, "src/features/fixture/module.ts", "export default {};");
    await put(
      dir,
      "src/features/fixture/signup.ts",
      "export const signupFields = [];",
    );
    await put(
      dir,
      "src/features/fixture/signup.server.ts",
      "export const signupHandler = async () => {};",
    );
    await put(dir, "src/features/beta/module.ts", "export default {};");

    await generate(dir);

    const serverRegistry = await readFile(
      join(dir, "src/server-registry.generated.ts"),
      "utf8",
    );
    const client = await readFile(
      join(dir, "src/modules.client.generated.ts"),
      "utf8",
    );
    expect(exportLine(serverRegistry, "signupFieldDefinitions")).toMatch(
      ENTRY_LIST("signupFieldDefinitions", ["fixture"]),
    );
    expect(exportLine(serverRegistry, "signupHandlers")).toMatch(
      ENTRY_LIST("signupHandlers", ["fixture"]),
    );
    expect(exportLine(client, "signupFields")).toMatch(
      ENTRY_LIST("signupFields", ["fixture"]),
    );
    expect(serverRegistry).not.toContain("@/features/beta/signup");
  });

  it("files named signups.ts or signup-server.ts do not count", async () => {
    const dir = await makeProject(["fixture"]);
    await put(dir, "src/features/fixture/module.ts", "export default {};");
    await put(
      dir,
      "src/features/fixture/signups.ts",
      "export const signupFields = [];",
    );
    await put(
      dir,
      "src/features/fixture/signup-server.ts",
      "export const signupHandler = async () => {};",
    );

    await generate(dir);

    const serverRegistry = await readFile(
      join(dir, "src/server-registry.generated.ts"),
      "utf8",
    );
    expect(serverRegistry).not.toContain("@/features/fixture/signup");
    expect(exportLine(serverRegistry, "signupFieldDefinitions")).not.toContain(
      '"fixture"',
    );
  });
});
