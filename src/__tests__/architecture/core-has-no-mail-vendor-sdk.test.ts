// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const VENDOR_SDKS = ["resend", "@aws-sdk/client-sesv2", "@aws-sdk/client-ses"];

const SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["']([^"']+)["']/g;

function sourceFiles(directory: string): string[] {
  if (!fs.existsSync(directory)) {
    return [];
  }
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "node_modules" || entry.name === "__tests__"
        ? []
        : sourceFiles(full);
    }
    return /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(entry.name) ? [full] : [];
  });
}

function isVendorSdk(specifier: string): boolean {
  return VENDOR_SDKS.some(
    (sdk) => specifier === sdk || specifier.startsWith(`${sdk}/`),
  );
}

function isMailModule(relative: string): boolean {
  return /^src\/features\/mail-[^/]+\//.test(relative);
}

function findVendorSdkImports(root: string): string[] {
  return sourceFiles(path.join(root, "src"))
    .map((file) => path.relative(root, file).split(path.sep).join("/"))
    .filter((relative) => !isMailModule(relative))
    .flatMap((relative) => {
      const text = fs.readFileSync(path.join(root, relative), "utf8");
      return [...text.matchAll(SPECIFIER)]
        .map((match) => match[1] ?? "")
        .filter(isVendorSdk)
        .map((specifier) => `${relative} imports ${specifier}`);
    });
}

describe("findVendorSdkImports", () => {
  let root: string;

  const write = (relative: string, content: string) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "mail-vendor-sdk-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("flags the Resend SDK imported by a core mail file", () => {
    write("src/shared/lib/mail/x.ts", 'import { Resend } from "resend";\n');

    expect(findVendorSdkImports(root)).toEqual([
      "src/shared/lib/mail/x.ts imports resend",
    ]);
  });

  it.each([
    [
      "a SESv2 client",
      'import { SESv2Client } from "@aws-sdk/client-sesv2";\n',
      "@aws-sdk/client-sesv2",
    ],
    [
      "a SES v1 client",
      'import { SESClient } from "@aws-sdk/client-ses";\n',
      "@aws-sdk/client-ses",
    ],
    [
      "a dynamic import",
      'export const load = () => import("resend");\n',
      "resend",
    ],
    ["a side-effect import", 'import "resend";\n', "resend"],
    ["a re-export", 'export { Resend } from "resend";\n', "resend"],
    [
      "a require call",
      'const sdk = require("resend");\nexport default sdk;\n',
      "resend",
    ],
    [
      "a subpath",
      'import x from "resend/build/x";\nexport default x;\n',
      "resend/build/x",
    ],
  ])("flags %s outside a mail module", (_label, content, specifier) => {
    write("src/features/billing/services/x.ts", content);

    expect(findVendorSdkImports(root)).toEqual([
      `src/features/billing/services/x.ts imports ${specifier}`,
    ]);
  });

  it("allows the SDKs inside a mail-* module", () => {
    write(
      "src/features/mail-resend/mail-transport.ts",
      'export const load = () => import("resend");\n',
    );
    write(
      "src/features/mail-ses/mail-transport.ts",
      'export const load = () => import("@aws-sdk/client-sesv2");\n',
    );

    expect(findVendorSdkImports(root)).toEqual([]);
  });

  it("flags a feature whose name only starts with mail", () => {
    write("src/features/mailbox/x.ts", 'import { Resend } from "resend";\n');

    expect(findVendorSdkImports(root)).toEqual([
      "src/features/mailbox/x.ts imports resend",
    ]);
  });

  it("passes a package whose name only starts with resend", () => {
    write(
      "src/shared/lib/mail/x.ts",
      'import { x } from "resend-helpers";\nimport { y } from "@aws-sdk/client-s3";\nexport const z = [x, y];\n',
    );

    expect(findVendorSdkImports(root)).toEqual([]);
  });

  it("ignores test files under __tests__, which mock SDKs and do not ship", () => {
    write(
      "src/shared/lib/mail/__tests__/x.test.ts",
      'import { Resend } from "resend";\nexport const x = Resend;\n',
    );

    expect(findVendorSdkImports(root)).toEqual([]);
  });

  it("reports every offending file", () => {
    write("src/shared/lib/mail/a.ts", 'import { Resend } from "resend";\n');
    write(
      "src/shared/lib/mail/b.ts",
      'import { SESv2Client } from "@aws-sdk/client-sesv2";\n',
    );

    expect(findVendorSdkImports(root).sort()).toEqual([
      "src/shared/lib/mail/a.ts imports resend",
      "src/shared/lib/mail/b.ts imports @aws-sdk/client-sesv2",
    ]);
  });
});

describe("the repository", () => {
  it("imports no mail vendor SDK outside src/features/mail-*", () => {
    expect(findVendorSdkImports(repoRoot)).toEqual([]);
  });

  it("declares no mail vendor SDK in the core manifest", () => {
    const core = JSON.parse(
      fs.readFileSync(path.join(repoRoot, "gato/modules/core.json"), "utf8"),
    ) as { dependencies?: Record<string, string> };

    expect(Object.keys(core.dependencies ?? {})).not.toContain("resend");
  });
});
