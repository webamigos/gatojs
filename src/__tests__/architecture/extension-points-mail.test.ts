// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findExtensionPointProblems } from "../../../scripts/lib/architecture/extension-points";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const MAIL_INDEX = "src/shared/lib/mail/index.ts";
const MISSING_EXPORT =
  "mail.send: no sendEmail export (expected in src/shared/lib/mail/index.ts)";

describe("the mail extension point", () => {
  let root: string;

  const write = (relative: string, content: string) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };

  const problems = () => findExtensionPointProblems(root);

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "extension-points-mail-"));
    write(
      "src/extension-points.generated.ts",
      `export const extensionPoints = ${JSON.stringify(
        {
          mail: [
            {
              key: "mail.send",
              module: "app",
              stability: "stable",
              description: "x",
            },
          ],
        },
        null,
        2,
      )};\n`,
    );
    write(MAIL_INDEX, 'export { sendEmail } from "./send-email";\n');
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("passes when sendEmail is re-exported from the mail index", async () => {
    await expect(problems()).resolves.toEqual([]);
  });

  it("passes when the mail index declares sendEmail itself", async () => {
    write(MAIL_INDEX, "export async function sendEmail() {}\n");
    await expect(problems()).resolves.toEqual([]);
  });

  it("reports mail.send when the mail index does not exist", async () => {
    fs.rmSync(path.join(root, MAIL_INDEX));
    await expect(problems()).resolves.toEqual([MISSING_EXPORT]);
  });

  it("reports mail.send when the mail index exports something else", async () => {
    write(MAIL_INDEX, 'export { defineEmail } from "./define-email";\n');
    await expect(problems()).resolves.toEqual([MISSING_EXPORT]);
  });

  it("does not count a commented-out sendEmail export", async () => {
    write(MAIL_INDEX, '// export { sendEmail } from "./send-email";\n');
    await expect(problems()).resolves.toEqual([MISSING_EXPORT]);
  });

  it("does not count an export whose name only starts with sendEmail", async () => {
    write(MAIL_INDEX, 'export { sendEmailLater } from "./later";\n');
    await expect(problems()).resolves.toEqual([MISSING_EXPORT]);
  });

  it("does not count sendEmail exported from another file than the mail index", async () => {
    write(MAIL_INDEX, "export {};\n");
    write(
      "src/shared/lib/mail/send-email.ts",
      "export async function sendEmail() {}\n",
    );
    await expect(problems()).resolves.toEqual([MISSING_EXPORT]);
  });

  it("passes on the real tree", { timeout: 20_000 }, async () => {
    await expect(findExtensionPointProblems(repoRoot)).resolves.toEqual([]);
  });
});

const TRANSPORT_MISSING =
  "mail.transport: no defineMailTransport export (expected in src/shared/lib/mail/index.ts)";
const TRANSPORT_ROW =
  "| `mail.transport` | app | stable | Add a mail transport in src/features/<x>/mail-transport.ts with defineMailTransport; select it with MAIL_PROVIDER=<id> |";

describe("the mail transport extension point", () => {
  let root: string;

  const write = (relative: string, content: string) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };

  const catalog = (keys: readonly string[]) =>
    write(
      "src/extension-points.generated.ts",
      `export const extensionPoints = ${JSON.stringify(
        {
          mail: keys.map((key) => ({
            key,
            module: "app",
            stability: "stable",
            description: "x",
          })),
        },
        null,
        2,
      )};\n`,
    );

  const problems = () => findExtensionPointProblems(root);

  beforeEach(() => {
    root = fs.mkdtempSync(
      path.join(os.tmpdir(), "extension-points-transport-"),
    );
    catalog(["mail.send", "mail.transport"]);
    write(
      MAIL_INDEX,
      'export { sendEmail } from "./send-email";\nexport { MailTransportError, defineMailTransport } from "./transport";\n',
    );
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("passes when defineMailTransport is re-exported from the mail index", async () => {
    await expect(problems()).resolves.toEqual([]);
  });

  it("passes when the mail index declares defineMailTransport itself", async () => {
    write(
      MAIL_INDEX,
      'export { sendEmail } from "./send-email";\nexport function defineMailTransport<T>(transport: T): T {\n  return transport;\n}\n',
    );
    await expect(problems()).resolves.toEqual([]);
  });

  it("reports mail.transport when the mail index has no defineMailTransport export", async () => {
    write(MAIL_INDEX, 'export { sendEmail } from "./send-email";\n');
    await expect(problems()).resolves.toEqual([TRANSPORT_MISSING]);
  });

  it("does not count a commented-out defineMailTransport export", async () => {
    write(
      MAIL_INDEX,
      'export { sendEmail } from "./send-email";\n// export { defineMailTransport } from "./transport";\n',
    );
    await expect(problems()).resolves.toEqual([TRANSPORT_MISSING]);
  });

  it("does not count an export whose name only starts with defineMailTransport", async () => {
    write(
      MAIL_INDEX,
      'export { sendEmail } from "./send-email";\nexport { defineMailTransportLater } from "./later";\n',
    );
    await expect(problems()).resolves.toEqual([TRANSPORT_MISSING]);
  });

  it("reports both keys when the mail index does not exist", async () => {
    fs.rmSync(path.join(root, MAIL_INDEX));
    const result = await problems();
    expect(result).toHaveLength(2);
    expect(result).toContain(MISSING_EXPORT);
    expect(result).toContain(TRANSPORT_MISSING);
  });

  it("names sendEmail for an unknown mail catalog key", async () => {
    catalog(["mail.send", "mail.transport", "mail.other"]);
    await expect(problems()).resolves.toEqual([
      "mail.other: no sendEmail export (expected in src/shared/lib/mail/index.ts)",
    ]);
  });

  it("reports a defineMailTransport export that the catalog does not list", async () => {
    catalog(["mail.send"]);
    await expect(problems()).resolves.toEqual([
      "mail.transport: missing from EXTENSION_POINTS.md (src/shared/lib/mail/index.ts)",
    ]);
  });
});

describe("the extension point catalog", () => {
  it("lists mail.transport under Mail in EXTENSION_POINTS.md", () => {
    const catalogText = fs.readFileSync(
      path.join(repoRoot, "EXTENSION_POINTS.md"),
      "utf8",
    );
    expect(catalogText.split("\n")).toContain(TRANSPORT_ROW);
  });

  it("declares mail.transport as stable in the extension point source", () => {
    const declared = JSON.parse(
      fs.readFileSync(
        path.join(repoRoot, "src/shared/lib/modules/extension-points.json"),
        "utf8",
      ),
    ) as { mail: Record<string, { stability: string; description: string }> };
    expect(declared.mail["mail.transport"]).toEqual({
      stability: "stable",
      description:
        "Add a mail transport in src/features/<x>/mail-transport.ts with defineMailTransport; select it with MAIL_PROVIDER=<id>",
    });
  });
});
