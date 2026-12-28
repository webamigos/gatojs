// @vitest-environment node
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it } from "vitest";
import {
  projectWithAuthFiles,
  readServerRegistry,
  writeProjectFile,
} from "../../../packages/gato-cli/src/__tests__/auth-plugins-kit";
import { removeTempDirs } from "../../../packages/gato-cli/src/__tests__/helpers";
import { generate } from "../../../packages/gato-cli/src/generate/index";
import {
  enabledModuleEntries,
  type GatoConfig,
} from "@/shared/lib/modules/gato-config";

const LIST = "export const moduleWorkflows = ";

interface Entry {
  module: string;
  value: { workflow: { key: string } }[];
}

afterEach(async () => {
  await removeTempDirs();
});

async function listedWorkflows(gatoConfig: GatoConfig): Promise<string[]> {
  const dir = await projectWithAuthFiles({
    invoices: "export const authPlugin = {};\n",
    requests: "export const authPlugin = {};\n",
  });
  for (const name of ["invoices", "requests"]) {
    await writeProjectFile(
      dir,
      `src/features/${name}/workflows.ts`,
      "export const workflows = [];\n",
    );
  }
  await generate(dir);
  const line = (await readServerRegistry(dir))
    .split("\n")
    .find((candidate) => candidate.startsWith(LIST));
  expect(line).toBeDefined();
  const entries = runInNewContext((line ?? "").slice(LIST.length), {
    enabledModuleEntries,
    gatoConfig,
    invoicesWorkflows: [{ workflow: { key: "invoices.invoice" } }],
    requestsWorkflows: [{ workflow: { key: "requests.sample" } }],
  }) as Entry[];
  return Array.from(entries, ({ module, value }) => [
    module,
    ...value.map(({ workflow }) => workflow.key),
  ]).flat();
}

describe("the generated list of workflows", () => {
  it("has the workflows of every enabled module", async () => {
    expect(await listedWorkflows({})).toEqual([
      "invoices",
      "invoices.invoice",
      "requests",
      "requests.sample",
    ]);
  });

  it("leaves out the workflows of a disabled module", async () => {
    expect(
      await listedWorkflows({ modules: { invoices: { enabled: false } } }),
    ).toEqual(["requests", "requests.sample"]);
  });

  it("is empty when every module with workflows is disabled", async () => {
    expect(
      await listedWorkflows({
        modules: {
          invoices: { enabled: false },
          requests: { enabled: false },
        },
      }),
    ).toEqual([]);
  });
});
