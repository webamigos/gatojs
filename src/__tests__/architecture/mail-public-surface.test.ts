// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findMailSurfaceViolations } from "../../../scripts/lib/architecture/mail-public-surface";

const PRODUCTION = "src/features/invoices/services/x.ts";
const TEST_FILE = "src/features/invoices/services/__tests__/x.test.ts";
const GUIDANCE = "import from @/shared/lib/mail";

describe("findMailSurfaceViolations", () => {
  let root: string;

  const write = (relative: string, content: string) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "mail-surface-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("flags an alias import of the render internals", () => {
    write(
      PRODUCTION,
      'import { renderEmail } from "@/shared/lib/mail/render";\nexport const x = renderEmail;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([
      `${PRODUCTION} imports @/shared/lib/mail/render; ${GUIDANCE}`,
    ]);
  });

  it("flags an alias import of send-email", () => {
    write(
      PRODUCTION,
      'import { sendEmail } from "@/shared/lib/mail/send-email";\nexport const x = sendEmail;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([
      `${PRODUCTION} imports @/shared/lib/mail/send-email; ${GUIDANCE}`,
    ]);
  });

  it("flags a relative import of deliver", () => {
    write(
      PRODUCTION,
      'import { deliverThroughTransport } from "../../../shared/lib/mail/deliver";\nexport const x = deliverThroughTransport;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([
      `${PRODUCTION} imports ../../../shared/lib/mail/deliver; ${GUIDANCE}`,
    ]);
  });

  it("passes a value import of define-email from production code", () => {
    write(
      PRODUCTION,
      'import { defineEmail } from "@/shared/lib/mail/define-email";\nexport const x = defineEmail;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([]);
  });

  it("passes a type-only import of define-email from production code", () => {
    write(
      PRODUCTION,
      'import type { EmailDefinition } from "@/shared/lib/mail/define-email";\nexport type X = EmailDefinition;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([]);
  });

  it("flags a re-export from an internal file", () => {
    write(
      PRODUCTION,
      'export { sendEmail } from "@/shared/lib/mail/send-email";\n',
    );

    expect(findMailSurfaceViolations(root)).toHaveLength(1);
  });

  it("flags a dynamic import of an internal file", () => {
    write(
      PRODUCTION,
      'export const load = () => import("@/shared/lib/mail/render");\n',
    );

    expect(findMailSurfaceViolations(root)).toHaveLength(1);
  });

  it("reports one violation per offending import", () => {
    write(
      PRODUCTION,
      'import "@/shared/lib/mail/render";\nimport "@/shared/lib/mail/send-email";\nimport "@/shared/lib/mail";\n',
    );

    expect(findMailSurfaceViolations(root)).toHaveLength(2);
  });

  it("passes the public entry point", () => {
    write(
      PRODUCTION,
      'import { sendEmail } from "@/shared/lib/mail";\nexport const x = sendEmail;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([]);
  });

  it("passes the emails entry point", () => {
    write(
      PRODUCTION,
      'import { x } from "@/shared/lib/mail/emails";\nexport const y = x;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([]);
  });

  it("passes the testing helper imported from a test file", () => {
    write(
      TEST_FILE,
      'import { captureMail } from "@/shared/lib/mail/testing";\nexport const x = captureMail;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([]);
  });

  it("flags the testing helper imported from production code", () => {
    write(
      PRODUCTION,
      'import { captureMail } from "@/shared/lib/mail/testing";\nexport const x = captureMail;\n',
    );

    const violations = findMailSurfaceViolations(root);

    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain(PRODUCTION);
    expect(violations[0]).toContain("@/shared/lib/mail/testing");
    expect(violations[0]).toContain("testing helper in production code");
  });

  it("flags the testing helper imported by a .tsx production file", () => {
    write(
      "src/features/invoices/components/panel.tsx",
      'import { captureMail } from "@/shared/lib/mail/testing";\nexport const x = captureMail;\n',
    );

    expect(findMailSurfaceViolations(root)).toHaveLength(1);
  });

  it("passes internal imports between files inside the mail directory", () => {
    write(
      "src/shared/lib/mail/send-email.ts",
      'import { renderEmail } from "./render";\nimport { deliverThroughTransport } from "@/shared/lib/mail/deliver";\nexport const x = [renderEmail, deliverThroughTransport];\n',
    );
    write(
      "src/shared/lib/mail/__tests__/send-email.test.ts",
      'import { sendEmail } from "@/shared/lib/mail/send-email";\nimport { captureMail } from "@/shared/lib/mail/testing";\nexport const x = [sendEmail, captureMail];\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([]);
  });

  it("passes a sibling directory whose name only starts with mail", () => {
    write(
      PRODUCTION,
      'import { extra } from "@/shared/lib/mail-extras";\nimport { more } from "@/shared/lib/mail-extras/render";\nexport const x = [extra, more];\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([]);
  });

  it("passes a relative import of a sibling directory whose name only starts with mail", () => {
    write(
      PRODUCTION,
      'import { extra } from "../../../shared/lib/mail-extras/send-email";\nexport const x = extra;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([]);
  });

  it("passes a file under the emails directory", () => {
    write(
      PRODUCTION,
      'import { welcome } from "@/shared/lib/mail/emails/welcome";\nexport const x = welcome;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([]);
  });

  it("flags a directory whose name only starts with emails", () => {
    write(
      PRODUCTION,
      'import { foo } from "@/shared/lib/mail/emailsx/foo";\nexport const x = foo;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([
      `${PRODUCTION} imports @/shared/lib/mail/emailsx/foo; ${GUIDANCE}`,
    ]);
  });

  it("passes the react-email-paths entry point", () => {
    write(
      PRODUCTION,
      'import { paths } from "@/shared/lib/mail/react-email-paths";\nexport const x = paths;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([]);
  });

  it("flags a relative import of send-email from a sibling directory of mail", () => {
    write(
      "src/shared/lib/foo.ts",
      'import x from "./mail/send-email";\nexport const y = x;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([
      `src/shared/lib/foo.ts imports ./mail/send-email; ${GUIDANCE}`,
    ]);
  });

  it("ignores a plain call with a mail path and a file that exports a name twice over", () => {
    write(
      "src/x/a.ts",
      'export const a = 1;\nexport { a };\nfoo("@/shared/lib/mail/send-email");\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([]);
  });

  it("ignores files whose extension only contains ts or tsx", () => {
    write("src/x/a.ts.snap", 'import "@/shared/lib/mail/send-email";\n');
    write("src/x/a.tsx.bak", 'import "@/shared/lib/mail/send-email";\n');

    expect(findMailSurfaceViolations(root)).toEqual([]);
  });

  it("passes a module transport that imports defineMailTransport from the public entry", () => {
    write(
      "src/features/mail-ses/mail-transport.ts",
      'import { MailTransportError, defineMailTransport } from "@/shared/lib/mail";\nexport default defineMailTransport({ id: "ses", send: async () => { throw new MailTransportError("x", { permanent: true }); } });\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([]);
  });

  it.each(["transport", "smtp-transport", "transports"])(
    "flags a module transport that imports the internal %s file",
    (file) => {
      write(
        "src/features/mail-ses/mail-transport.ts",
        `import { x } from "@/shared/lib/mail/${file}";\nexport const y = x;\n`,
      );

      expect(findMailSurfaceViolations(root)).toEqual([
        `src/features/mail-ses/mail-transport.ts imports @/shared/lib/mail/${file}; ${GUIDANCE}`,
      ]);
    },
  );

  it("passes useMailTransport imported from the testing helper in a test file", () => {
    write(
      "src/features/mail-ses/__tests__/mail-transport.test.ts",
      'import { useMailTransport } from "@/shared/lib/mail/testing";\nexport const x = useMailTransport;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([]);
  });

  it("flags every offending file separately", () => {
    write(PRODUCTION, 'import "@/shared/lib/mail/render";\n');
    write(
      "src/features/billing/services/y.ts",
      'import "@/shared/lib/mail/deliver";\n',
    );

    expect(findMailSurfaceViolations(root).sort()).toEqual([
      `src/features/billing/services/y.ts imports @/shared/lib/mail/deliver; ${GUIDANCE}`,
      `${PRODUCTION} imports @/shared/lib/mail/render; ${GUIDANCE}`,
    ]);
  });

  it("passes a generated registry importing mail internals", () => {
    write(
      "src/server-registry.generated.ts",
      'import { mailTransportDescriptorsOf } from "@/shared/lib/mail/transport-descriptors";\nexport const x = mailTransportDescriptorsOf;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([]);
  });

  it("passes another src-level generated file importing mail internals", () => {
    write(
      "src/modules.generated.ts",
      'import { renderEmail } from "@/shared/lib/mail/render";\nexport const x = renderEmail;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([]);
  });

  it("still flags a hand-written module transport importing the same internal", () => {
    write(
      "src/features/x/mail-transport.ts",
      'import { mailTransportDescriptorsOf } from "@/shared/lib/mail/transport-descriptors";\nexport const x = mailTransportDescriptorsOf;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([
      `src/features/x/mail-transport.ts imports @/shared/lib/mail/transport-descriptors; ${GUIDANCE}`,
    ]);
  });

  it("still flags a .generated.tsx file, which is not a generated registry", () => {
    write(
      "src/x.generated.tsx",
      'import { mailTransportDescriptorsOf } from "@/shared/lib/mail/transport-descriptors";\nexport const x = mailTransportDescriptorsOf;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([
      `src/x.generated.tsx imports @/shared/lib/mail/transport-descriptors; ${GUIDANCE}`,
    ]);
  });

  it("still flags a generated file under a nested src directory", () => {
    write(
      "src/features/x/src/y.generated.ts",
      'import { mailTransportDescriptorsOf } from "@/shared/lib/mail/transport-descriptors";\nexport const x = mailTransportDescriptorsOf;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([
      `src/features/x/src/y.generated.ts imports @/shared/lib/mail/transport-descriptors; ${GUIDANCE}`,
    ]);
  });

  it("still flags a generated-looking file below src/features", () => {
    write(
      "src/features/x/server-registry.generated.ts",
      'import { mailTransportDescriptorsOf } from "@/shared/lib/mail/transport-descriptors";\nexport const x = mailTransportDescriptorsOf;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([
      `src/features/x/server-registry.generated.ts imports @/shared/lib/mail/transport-descriptors; ${GUIDANCE}`,
    ]);
  });

  it("flags a test file importing mail internals next to a generated registry that is allowed", () => {
    write(
      "src/server-registry.generated.ts",
      'import { mailTransportDescriptorsOf } from "@/shared/lib/mail/transport-descriptors";\nexport const x = mailTransportDescriptorsOf;\n',
    );
    write(
      "src/features/x/__tests__/delivery.test.ts",
      'import { mailTransportDescriptorsOf } from "@/shared/lib/mail/transport-descriptors";\nexport const x = mailTransportDescriptorsOf;\n',
    );

    expect(findMailSurfaceViolations(root)).toEqual([
      `src/features/x/__tests__/delivery.test.ts imports @/shared/lib/mail/transport-descriptors; ${GUIDANCE}`,
    ]);
  });
});

describe("the repository", () => {
  it("has no module reaching into mail internals", () => {
    const repoRoot = path.resolve(import.meta.dirname, "../../..");

    expect(findMailSurfaceViolations(repoRoot)).toEqual([]);
  });
});
