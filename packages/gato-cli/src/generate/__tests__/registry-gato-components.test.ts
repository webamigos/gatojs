import { describe, expect, it } from "vitest";
import { renderRegistry } from "../registry.js";

const COMPONENTS_IMPORT = 'import gatoComponents from "@/gato.components";';
const BOTH = ["pl", "en"] as ("pl" | "en")[];

const usersModule = {
  name: "users",
  hasModuleTs: true,
  hasEnv: false,
  hasAuth: false,
  hasAuthClient: false,
  hasAuditSink: false,
  hasEvents: true,
  hasSubscribers: true,
  hasSlots: false,
  hasClientSlots: false,
  hasComponents: true,
  hasCommandHooks: true,
  hasSetup: true,
  hasJobs: true,
  hasJobRuntime: false,
  hasDevtoolsTabs: true,
  hasMailAttachments: false,
  hasLogSink: false,
  hasMailTransport: false,
  version: "1.0.0",
  locales: [],
};

const WITH_COMPONENTS_LINE =
  'export const clientComponentOverrides = componentOverrideRegistry([{ module: "users", value: usersComponents }], gatoConfig, gatoComponents);';
const WITHOUT_COMPONENTS_LINE =
  'export const clientComponentOverrides = componentOverrideRegistry([{ module: "users", value: usersComponents }], gatoConfig);';

describe("renderRegistry: src/gato.components.ts", () => {
  it("with hasGatoComponents the client registry imports the components file and passes it as the third argument", () => {
    const { client } = renderRegistry([usersModule], BOTH, {
      hasGatoConfig: true,
      hasGatoComponents: true,
    });
    const lines = client.split("\n");
    expect(lines).toContain(COMPONENTS_IMPORT);
    expect(lines).toContain(WITH_COMPONENTS_LINE);
  });

  it("with hasGatoComponents and no project config the client registry still passes the empty config first", () => {
    const { client } = renderRegistry([usersModule], BOTH, {
      hasGatoConfig: false,
      hasGatoComponents: true,
    });
    const lines = client.split("\n");
    expect(lines).toContain(COMPONENTS_IMPORT);
    expect(lines).toContain(WITH_COMPONENTS_LINE);
    expect(client).not.toContain("@/gato.config");
  });

  it("with hasGatoComponents and no component module the registry call is empty with the components file as third argument", () => {
    const { client } = renderRegistry(
      [{ ...usersModule, hasComponents: false }],
      BOTH,
      { hasGatoConfig: true, hasGatoComponents: true },
    );
    expect(client.split("\n")).toContain(
      "export const clientComponentOverrides = componentOverrideRegistry([], gatoConfig, gatoComponents);",
    );
    expect(client.split("\n")).toContain(COMPONENTS_IMPORT);
  });

  it("the server registry, data, modules and devtools outputs never mention @/gato.components", () => {
    const { data, serverRegistry, server, devtools } = renderRegistry(
      [usersModule],
      BOTH,
      { hasGatoConfig: true, hasGatoComponents: true },
    );
    for (const output of [data, serverRegistry, server, devtools]) {
      expect(output).not.toContain("@/gato.components");
      expect(output).not.toContain("gatoComponents");
    }
  });

  it("without hasGatoComponents the registry call has two arguments and no components import", () => {
    const { client } = renderRegistry([usersModule], BOTH, {
      hasGatoConfig: true,
      hasGatoComponents: false,
    });
    expect(client.split("\n")).toContain(WITHOUT_COMPONENTS_LINE);
    expect(client).not.toContain("@/gato.components");
    expect(client).not.toContain("gatoComponents");
  });

  it("without the option the client registry does not import the components file", () => {
    const { client } = renderRegistry([usersModule], BOTH, {
      hasGatoConfig: true,
    });
    expect(client.split("\n")).toContain(WITHOUT_COMPONENTS_LINE);
    expect(client).not.toContain("@/gato.components");
  });
});
