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

const STORAGE_IMPORT =
  'import { mailAttachmentSources as storageMailAttachmentSources } from "@/features/storage/mail-attachments";';
const STORAGE_ENTRY =
  'export const moduleMailAttachmentSources = enabledModuleEntries([{ module: "storage", value: storageMailAttachmentSources }], gatoConfig);';

describe("renderRegistry: moduleMailAttachmentSources", () => {
  it("a module with mail-attachments.ts imports its source and enters it through enabledModuleEntries", () => {
    const { serverRegistry } = renderRegistry(
      [{ name: "storage", ...base, hasMailAttachments: true }],
      ["pl"],
      { hasGatoConfig: true },
    );
    const lines = serverRegistry.split("\n");

    expect(lines).toContain(STORAGE_IMPORT);
    expect(lines).toContain(STORAGE_ENTRY);
    expect(lines).toContain(
      'import { enabledModuleEntries } from "@/shared/lib/modules/gato-config";',
    );
  });

  it("places the list after jobRuntimes and before the mail transport list", () => {
    const { serverRegistry } = renderRegistry(
      [{ name: "storage", ...base, hasMailAttachments: true }],
      ["pl"],
      { hasGatoConfig: true },
    );
    const lines = serverRegistry.split("\n");
    const at = lines.indexOf(STORAGE_ENTRY);

    expect(lines[at - 1]).toBe("export const jobRuntimes: never[] = [];");
    expect(lines[at + 1]).toBe(
      "export const moduleMailTransports: never[] = [];",
    );
  });

  it("with no module declaring mail-attachments.ts the list is never[] and nothing imports a source", () => {
    const { serverRegistry } = renderRegistry(
      [{ name: "invoices", ...base, hasModuleTs: true, hasJobs: true }],
      ["pl"],
    );

    expect(serverRegistry.split("\n")).toContain(
      "export const moduleMailAttachmentSources: never[] = [];",
    );
    expect(serverRegistry).not.toContain("mail-attachments");
  });

  it("keeps the source list out of the modules, client and data files", () => {
    const rendered = renderRegistry(
      [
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
    const { serverRegistry, ...others } = rendered;

    expect(serverRegistry).toContain("moduleMailAttachmentSources");
    for (const content of Object.values(others)) {
      expect(String(content)).not.toContain("mail-attachments");
      expect(String(content)).not.toContain("MailAttachment");
    }
  });
});
