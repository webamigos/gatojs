// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { removeTempDirs } from "../../../packages/gato-cli/src/__tests__/helpers";
import {
  closeGeneratedProjects,
  generatedProject,
  INVOICES_REGISTRATION,
  invoiceDefinition,
  REQUESTS_REGISTRATION,
} from "./workflow-registry-project";

const LOADED = Symbol.for("gato.test.loaded-registrations");
const shared = globalThis as unknown as { [LOADED]: string[] };

const recorded = (feature: string, source: string) =>
  `${source}globalThis[Symbol.for("gato.test.loaded-registrations")].push("${feature}");\n`;

async function projectWithConfig(config: string) {
  shared[LOADED] = [];
  return generatedProject({
    "src/gato.config.ts": `export default ${config};\n`,
    "src/features/invoices/invoice-workflow.ts": invoiceDefinition(),
    "src/features/invoices/workflows.ts": recorded(
      "invoices",
      INVOICES_REGISTRATION,
    ),
    "src/features/requests/workflows.ts": recorded(
      "requests",
      REQUESTS_REGISTRATION,
    ),
  });
}

afterEach(async () => {
  await closeGeneratedProjects();
  await removeTempDirs();
});

describe("the generated list of workflows", () => {
  it("has the workflows of every enabled module", async () => {
    const project = await projectWithConfig("{}");

    expect(await project.registeredKeys()).toEqual([
      "invoices.invoice",
      "requests.sample",
    ]);
    expect([...shared[LOADED]].sort()).toEqual(["invoices", "requests"]);
  });

  it("does not load a registration together with the registry", async () => {
    const project = await projectWithConfig("{}");
    await project.load("src/server-registry.generated.ts");

    expect(shared[LOADED]).toEqual([]);
  });

  it("leaves out a disabled module and never loads its registration", async () => {
    const project = await projectWithConfig(
      "{ modules: { invoices: { enabled: false } } }",
    );

    expect(await project.registeredKeys()).toEqual(["requests.sample"]);
    expect(shared[LOADED]).toEqual(["requests"]);
  });

  it("is empty and loads nothing when every module with workflows is disabled", async () => {
    const project = await projectWithConfig(
      "{ modules: { invoices: { enabled: false }, requests: { enabled: false } } }",
    );

    expect(await project.registeredKeys()).toEqual([]);
    expect(shared[LOADED]).toEqual([]);
  });
});
