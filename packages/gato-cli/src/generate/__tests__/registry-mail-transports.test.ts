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

const SES_IMPORT =
  'import { mailTransport as mailSesMailTransport } from "@/features/mail-ses/mail-transport";';
const SES_TRANSPORTS =
  'export const moduleMailTransports = enabledModuleEntries([{ module: "mail-ses", value: mailSesMailTransport }], gatoConfig);';
const SES_DESCRIPTORS =
  'export const mailTransportDescriptors = mailTransportDescriptorsOf([{ module: "mail-ses", value: mailSesMailTransport }], gatoConfig);';
const DESCRIPTORS_IMPORT =
  'import { mailTransportDescriptorsOf } from "@/shared/lib/mail/transport-descriptors";';
const EMPTY_TRANSPORTS = "export const moduleMailTransports: never[] = [];";
const EMPTY_DESCRIPTORS =
  "export const mailTransportDescriptors: never[] = [];";
const ENV_EXPORT =
  "export const env = createEnv(moduleEnvSchemas, { mailTransports: mailTransportDescriptors });";

describe("renderRegistry: moduleMailTransports and mailTransportDescriptors", () => {
  it("a module with mail-transport.ts imports its transport, enters it through enabledModuleEntries and builds descriptors from the full list", () => {
    const { serverRegistry } = renderRegistry(
      [{ name: "mail-ses", ...base, hasMailTransport: true }],
      ["pl"],
      { hasGatoConfig: true },
    );
    const lines = serverRegistry.split("\n");

    expect(lines).toContain(SES_IMPORT);
    expect(lines).toContain(SES_TRANSPORTS);
    expect(lines).toContain(SES_DESCRIPTORS);
    expect(lines).toContain(DESCRIPTORS_IMPORT);
  });

  it("the enabledModuleEntries helper import is emitted when a mail transport is its only user", () => {
    const { serverRegistry } = renderRegistry(
      [{ name: "mail-ses", ...base, hasMailTransport: true }],
      ["pl"],
      { hasGatoConfig: true },
    );

    expect(serverRegistry.split("\n")).toContain(
      'import { enabledModuleEntries } from "@/shared/lib/modules/gato-config";',
    );
  });

  it("imports the descriptor helper exactly once", () => {
    const { serverRegistry } = renderRegistry(
      [
        { name: "mail-ses", ...base, hasMailTransport: true },
        { name: "acme-mail", ...base, hasMailTransport: true },
      ],
      ["pl"],
      { hasGatoConfig: true },
    );

    expect(
      serverRegistry
        .split("\n")
        .filter((line) => line.includes("mailTransportDescriptorsOf }")),
    ).toEqual([DESCRIPTORS_IMPORT]);
  });

  it("places the transport import after the mail attachment import and both lists right after moduleMailAttachmentSources", () => {
    const { serverRegistry } = renderRegistry(
      [
        {
          name: "mail-ses",
          ...base,
          hasMailAttachments: true,
          hasMailTransport: true,
        },
      ],
      ["pl"],
      { hasGatoConfig: true },
    );
    const lines = serverRegistry.split("\n");
    const importAt = lines.indexOf(SES_IMPORT);
    const transportsAt = lines.indexOf(SES_TRANSPORTS);

    expect(lines[importAt - 1]).toBe(
      'import { mailAttachmentSources as mailSesMailAttachmentSources } from "@/features/mail-ses/mail-attachments";',
    );
    expect(lines[transportsAt - 1]).toBe(
      'export const moduleMailAttachmentSources = enabledModuleEntries([{ module: "mail-ses", value: mailSesMailAttachmentSources }], gatoConfig);',
    );
    expect(lines[transportsAt + 1]).toBe(SES_DESCRIPTORS);
    expect(lines[transportsAt + 2]).toBe(
      "export const signupFieldDefinitions: never[] = [];",
    );
    expect(lines[transportsAt + 3]).toBe(
      "export const signupHandlers: never[] = [];",
    );
    expect(lines[transportsAt + 4]).toBe(
      "export const moduleWorkflows: never[] = [];",
    );
    expect(lines[transportsAt + 5]).toBe(
      "export type MessageLoader = { key: string; load: () => Promise<Record<string, unknown>> };",
    );
  });

  it("two modules with mail-transport.ts keep the input order in the imports and in both lists", () => {
    const { serverRegistry } = renderRegistry(
      [
        { name: "mail-ses", ...base, hasMailTransport: true },
        { name: "acme-mail", ...base, hasMailTransport: true },
      ],
      ["pl"],
      { hasGatoConfig: true },
    );
    const lines = serverRegistry.split("\n");

    expect(serverRegistry).toContain(
      'import { mailTransport as mailSesMailTransport } from "@/features/mail-ses/mail-transport";\nimport { mailTransport as acmeMailMailTransport } from "@/features/acme-mail/mail-transport";',
    );
    expect(lines).toContain(
      'export const moduleMailTransports = enabledModuleEntries([{ module: "mail-ses", value: mailSesMailTransport }, { module: "acme-mail", value: acmeMailMailTransport }], gatoConfig);',
    );
    expect(lines).toContain(
      'export const mailTransportDescriptors = mailTransportDescriptorsOf([{ module: "mail-ses", value: mailSesMailTransport }, { module: "acme-mail", value: acmeMailMailTransport }], gatoConfig);',
    );
  });

  it("a module without mail-transport.ts is left out of the imports and both lists", () => {
    const { serverRegistry } = renderRegistry(
      [
        { name: "mail-ses", ...base, hasMailTransport: true },
        {
          name: "storage",
          ...base,
          hasModuleTs: true,
          hasMailAttachments: true,
        },
      ],
      ["pl"],
      { hasGatoConfig: true },
    );
    const lines = serverRegistry.split("\n");

    expect(serverRegistry).not.toContain("@/features/storage/mail-transport");
    expect(serverRegistry).not.toContain("storageMailTransport");
    expect(lines).toContain(SES_TRANSPORTS);
    expect(lines).toContain(SES_DESCRIPTORS);
  });

  it("with no module declaring mail-transport.ts both lists are never[] and nothing imports a transport or the descriptor helper", () => {
    const { serverRegistry } = renderRegistry(
      [
        {
          name: "storage",
          ...base,
          hasModuleTs: true,
          hasMailAttachments: true,
        },
      ],
      ["pl"],
    );
    const lines = serverRegistry.split("\n");

    expect(lines).toContain(EMPTY_TRANSPORTS);
    expect(lines).toContain(EMPTY_DESCRIPTORS);
    expect(serverRegistry).not.toContain("mailTransportDescriptorsOf");
    expect(serverRegistry).not.toContain("/mail-transport");
    expect(serverRegistry).not.toContain("transport-descriptors");
  });

  it("with no modules at all both lists are never[] right after moduleMailAttachmentSources", () => {
    const lines = renderRegistry([], ["pl"]).serverRegistry.split("\n");
    const attachmentsAt = lines.indexOf(
      "export const moduleMailAttachmentSources: never[] = [];",
    );

    expect(lines[attachmentsAt + 1]).toBe(EMPTY_TRANSPORTS);
    expect(lines[attachmentsAt + 2]).toBe(EMPTY_DESCRIPTORS);
  });

  it("binds env to the transport descriptors when a module has mail-transport.ts", () => {
    const lines = renderRegistry(
      [{ name: "mail-ses", ...base, hasMailTransport: true }],
      ["pl"],
      { hasGatoConfig: true },
    ).serverRegistry.split("\n");

    expect(lines.filter((line) => line.includes("createEnv("))).toEqual([
      ENV_EXPORT,
    ]);
    expect(lines.at(-2)).toBe(ENV_EXPORT);
  });

  it("binds env to the transport descriptors when no module has mail-transport.ts", () => {
    const lines = renderRegistry([], ["pl"]).serverRegistry.split("\n");

    expect(lines.filter((line) => line.includes("createEnv("))).toEqual([
      ENV_EXPORT,
    ]);
    expect(lines.at(-2)).toBe(ENV_EXPORT);
  });

  it("keeps transports and descriptors out of the modules, client and data files", () => {
    const { serverRegistry, ...others } = renderRegistry(
      [
        {
          name: "mail-ses",
          ...base,
          hasModuleTs: true,
          hasMailTransport: true,
        },
      ],
      ["pl"],
      { hasGatoConfig: true },
    );

    expect(serverRegistry).toContain("moduleMailTransports");
    for (const content of Object.values(others)) {
      expect(String(content)).not.toContain("mail-transport");
      expect(String(content)).not.toContain("MailTransport");
      expect(String(content)).not.toContain("mailTransportDescriptors");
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
    it("declares the transport lists right after moduleMailAttachmentSources with the registered modules and binds env to the descriptors", () => {
      const lines = readFileSync(generatedRegistry, "utf8").split("\n");
      const attachmentsAt = lines.findIndex((line) =>
        line.startsWith("export const moduleMailAttachmentSources"),
      );
      const resendEntry =
        '{ module: "mail-resend", value: mailResendMailTransport }';
      const sesEntry = '{ module: "mail-ses", value: mailSesMailTransport }';

      expect(lines[attachmentsAt + 1]).toMatch(
        /^export const moduleMailTransports = enabledModuleEntries\(\[/,
      );
      expect(lines[attachmentsAt + 1]).toContain(resendEntry);
      expect(lines[attachmentsAt + 1]).toMatch(/\], gatoConfig\);$/);
      expect(lines[attachmentsAt + 2]).toMatch(
        /^export const mailTransportDescriptors = mailTransportDescriptorsOf\(\[/,
      );
      expect(lines[attachmentsAt + 2]).toContain(resendEntry);
      expect(lines[attachmentsAt + 2]).toMatch(/\], gatoConfig\);$/);
      expect(lines).toContain(
        'import { mailTransport as mailResendMailTransport } from "@/features/mail-resend/mail-transport";',
      );
      expect(lines[attachmentsAt + 1]).toContain(sesEntry);
      expect(lines[attachmentsAt + 2]).toContain(sesEntry);
      expect(lines).toContain(SES_IMPORT);
      expect(lines).toContain(DESCRIPTORS_IMPORT);
      expect(lines).toContain(ENV_EXPORT);
    });
  },
);
