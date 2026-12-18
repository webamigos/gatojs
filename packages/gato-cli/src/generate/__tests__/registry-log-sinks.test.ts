import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { renderRegistry } from "../registry.js";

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
  version: "1.0.0",
  locales: [],
};

const BILLING_IMPORT =
  'import { logSink as billingLogSink } from "@/features/billing/log-sink";';
const BILLING_ENTRY =
  'export const logSinks = enabledEntries([{ module: "billing", value: billingLogSink }], gatoConfig);';

describe("renderRegistry: logSinks", () => {
  it("a module with log-sink.ts imports its sink and enters it through enabledEntries", () => {
    const { serverRegistry } = renderRegistry(
      [{ name: "billing", ...base, hasLogSink: true }],
      ["pl"],
      { hasGatoConfig: true },
    );
    const lines = serverRegistry.split("\n");

    expect(lines).toContain(BILLING_IMPORT);
    expect(lines).toContain(BILLING_ENTRY);
  });

  it("names the sink after a hyphenated module in camel case", () => {
    const { serverRegistry } = renderRegistry(
      [{ name: "audit-logs", ...base, hasLogSink: true }],
      ["pl"],
      { hasGatoConfig: true },
    );
    const lines = serverRegistry.split("\n");

    expect(lines).toContain(
      'import { logSink as auditLogsLogSink } from "@/features/audit-logs/log-sink";',
    );
    expect(lines).toContain(
      'export const logSinks = enabledEntries([{ module: "audit-logs", value: auditLogsLogSink }], gatoConfig);',
    );
  });

  it("the enabledEntries helper import is emitted when a log sink is the only user", () => {
    const { serverRegistry } = renderRegistry(
      [{ name: "billing", ...base, hasLogSink: true }],
      ["pl"],
      { hasGatoConfig: true },
    );

    expect(serverRegistry.split("\n")).toContain(
      'import { enabledEntries } from "@/shared/lib/modules/gato-config";',
    );
  });

  it("places the import after the audit sink import and the list right after auditSinks", () => {
    const { serverRegistry } = renderRegistry(
      [{ name: "billing", ...base, hasAuditSink: true, hasLogSink: true }],
      ["pl"],
      { hasGatoConfig: true },
    );
    const lines = serverRegistry.split("\n");
    const importAt = lines.indexOf(BILLING_IMPORT);
    const entryAt = lines.indexOf(BILLING_ENTRY);

    expect(lines[importAt - 1]).toBe(
      'import { auditSink as billingAuditSink } from "@/features/billing/audit-sink";',
    );
    expect(lines[entryAt - 1]).toBe(
      'export const auditSinks = enabledEntries([{ module: "billing", value: billingAuditSink }], gatoConfig);',
    );
    expect(lines[entryAt + 1]).toBe("export const moduleEvents: never[] = [];");
  });

  it("two modules with log-sink.ts keep the input order", () => {
    const { serverRegistry } = renderRegistry(
      [
        { name: "alpha", ...base, hasLogSink: true },
        { name: "beta", ...base, hasLogSink: true },
      ],
      ["pl"],
      { hasGatoConfig: true },
    );

    expect(serverRegistry.split("\n")).toContain(
      'export const logSinks = enabledEntries([{ module: "alpha", value: alphaLogSink }, { module: "beta", value: betaLogSink }], gatoConfig);',
    );
    expect(serverRegistry).toContain(
      'import { logSink as alphaLogSink } from "@/features/alpha/log-sink";\nimport { logSink as betaLogSink } from "@/features/beta/log-sink";',
    );
  });

  it("a module without log-sink.ts is left out of the imports and the list", () => {
    const { serverRegistry } = renderRegistry(
      [
        { name: "billing", ...base, hasLogSink: true },
        { name: "other", ...base, hasModuleTs: true, hasAuditSink: true },
      ],
      ["pl"],
      { hasGatoConfig: true },
    );

    expect(serverRegistry).not.toContain("@/features/other/log-sink");
    expect(serverRegistry).not.toContain("otherLogSink");
    expect(serverRegistry.split("\n")).toContain(BILLING_ENTRY);
  });

  it("with no module declaring log-sink.ts the list is never[] and nothing imports a sink", () => {
    const { serverRegistry } = renderRegistry(
      [{ name: "billing", ...base, hasModuleTs: true, hasAuditSink: true }],
      ["pl"],
    );

    expect(serverRegistry.split("\n")).toContain(
      "export const logSinks: never[] = [];",
    );
    expect(serverRegistry).not.toContain("log-sink");
    expect(serverRegistry).not.toContain("LogSink");
  });

  it("keeps the sink list out of the modules, client and data files", () => {
    const { serverRegistry, ...others } = renderRegistry(
      [{ name: "billing", ...base, hasModuleTs: true, hasLogSink: true }],
      ["pl"],
      { hasGatoConfig: true },
    );

    expect(serverRegistry).toContain("logSinks");
    for (const content of Object.values(others)) {
      expect(String(content)).not.toContain("log-sink");
      expect(String(content)).not.toContain("LogSink");
      expect(String(content)).not.toContain("logSinks");
    }
  });
});

const generatedRegistry = join(
  resolve(import.meta.dirname, "../../../../.."),
  "src/server-registry.generated.ts",
);

describe.skipIf(!existsSync(generatedRegistry))(
  "src/server-registry.generated.ts",
  () => {
    it("declares logSinks right after auditSinks", () => {
      const lines = readFileSync(generatedRegistry, "utf8").split("\n");
      const auditAt = lines.findIndex((line) =>
        line.startsWith("export const auditSinks"),
      );

      expect(lines[auditAt + 1]).toMatch(/^export const logSinks\b/);
    });
  },
);
