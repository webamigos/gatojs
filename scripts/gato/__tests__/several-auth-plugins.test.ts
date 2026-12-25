// @vitest-environment node
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it } from "vitest";
import {
  projectWithAuthFiles,
  readServerRegistry,
} from "../../../packages/gato-cli/src/__tests__/auth-plugins-kit";
import { removeTempDirs } from "../../../packages/gato-cli/src/__tests__/helpers";
import { generate } from "../../../packages/gato-cli/src/generate/index";
import {
  enabledEntries,
  type GatoConfig,
} from "@/shared/lib/modules/gato-config";

const LIST = "export const authPlugins = ";

afterEach(async () => {
  await removeTempDirs();
});

async function pluginIds(
  config: GatoConfig,
  mcpAuthPlugins: readonly { id: string }[] = [
    { id: "jwt" },
    { id: "mcp" },
    { id: "guard" },
  ],
): Promise<string[]> {
  const dir = await projectWithAuthFiles({
    alpha: "export const authPlugin = {};\n",
    mcp: "export const authPlugins = [];\n",
    zeta: "export const authPlugin = {};\n",
  });
  await generate(dir);
  const line = (await readServerRegistry(dir))
    .split("\n")
    .find((candidate) => candidate.startsWith(LIST));
  const plugins = runInNewContext((line ?? "").slice(LIST.length), {
    enabledEntries,
    gatoConfig: config,
    alphaAuthPlugin: { id: "alpha" },
    mcpAuthPlugin: { id: "authPlugin, which mcp does not export" },
    mcpAuthPlugins,
    zetaAuthPlugin: { id: "zeta" },
  }) as { id: string }[];
  return Array.from(plugins, (plugin) => plugin.id);
}

describe("the auth plugins the generated registry gives to better-auth", () => {
  it("come in the order of the array, after the plugins of earlier modules", async () => {
    expect(await pluginIds({})).toEqual([
      "alpha",
      "jwt",
      "mcp",
      "guard",
      "zeta",
    ]);
  });

  it("leave out every plugin of a disabled module", async () => {
    expect(await pluginIds({ modules: { mcp: { enabled: false } } })).toEqual([
      "alpha",
      "zeta",
    ]);
  });

  it("keep the whole array when only another module is disabled", async () => {
    expect(await pluginIds({ modules: { alpha: { enabled: false } } })).toEqual(
      ["jwt", "mcp", "guard", "zeta"],
    );
  });

  it("take an empty array", async () => {
    expect(await pluginIds({}, [])).toEqual(["alpha", "zeta"]);
  });
});
