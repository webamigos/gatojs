// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  WORKER_SESSION_FILES,
  findWorkerGraphViolations,
} from "../../../scripts/lib/architecture/worker-graph";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const SUBSCRIBERS = "src/features/x/subscribers.ts";

describe("WORKER_SESSION_FILES", () => {
  it("lists the session layer and the i18n routing the worker bundle stubs", () => {
    expect([...WORKER_SESSION_FILES].sort()).toEqual([
      "src/i18n/routing.ts",
      "src/shared/lib/auth/helpers.ts",
      "src/shared/lib/auth/org-context.ts",
      "src/shared/lib/auth/require-module-access.ts",
    ]);
  });
});

describe("findWorkerGraphViolations", () => {
  let root: string;

  const write = (relative: string, content: string) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };

  const viaPart = (line: string) => line.slice(line.indexOf(" via ") + 5);

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "worker-graph-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("passes a subscriber that reaches only plain server files", () => {
    write(
      SUBSCRIBERS,
      'import { format } from "./lib/format";\nimport { prisma } from "@/shared/lib/prisma";\nexport const subscribers = { format, prisma };\n',
    );
    write("src/features/x/lib/format.ts", "export const format = 1;\n");
    write("src/shared/lib/prisma.ts", "export const prisma = {};\n");
    expect(findWorkerGraphViolations(root)).toEqual([]);
  });

  it("flags a subscriber importing a .tsx component with one line naming the subscriber and the .tsx", () => {
    write(
      SUBSCRIBERS,
      'import { Badge } from "./components/badge";\nexport const subscribers = { Badge };\n',
    );
    write("src/features/x/components/badge.tsx", "export const Badge = 1;\n");

    const violations = findWorkerGraphViolations(root);

    expect(violations).toHaveLength(1);
    expect(violations[0].startsWith(`${SUBSCRIBERS} reaches `)).toBe(true);
    expect(violations[0]).toContain("src/features/x/components/badge.tsx");
  });

  it("shows the chain when a subscriber reaches react through .ts helpers", () => {
    write(
      SUBSCRIBERS,
      'import { a } from "./lib/a";\nexport const subscribers = { a };\n',
    );
    write(
      "src/features/x/lib/a.ts",
      'import { b } from "./b";\nexport const a = b;\n',
    );
    write(
      "src/features/x/lib/b.ts",
      'import { useState } from "react";\nexport const b = useState;\n',
    );

    const violations = findWorkerGraphViolations(root);

    expect(violations).toHaveLength(1);
    const [line] = violations;
    expect(line.startsWith(`${SUBSCRIBERS} reaches react via `)).toBe(true);
    expect(viaPart(line)).toContain(
      "src/features/x/lib/a.ts → src/features/x/lib/b.ts",
    );
  });

  it("follows a relative import to a directory index file", () => {
    write(
      SUBSCRIBERS,
      'import { helper } from "./lib";\nexport const subscribers = { helper };\n',
    );
    write(
      "src/features/x/lib/index.ts",
      'import { createElement } from "react";\nexport const helper = createElement;\n',
    );

    const violations = findWorkerGraphViolations(root);

    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("src/features/x/lib/index.ts");
  });

  it("follows a relative import that climbs out of the feature directory", () => {
    write(
      SUBSCRIBERS,
      'import { shared } from "../../shared/lib/shared";\nexport const subscribers = { shared };\n',
    );
    write(
      "src/shared/lib/shared.ts",
      'import { cookies } from "next/headers";\nexport const shared = cookies;\n',
    );

    const violations = findWorkerGraphViolations(root);

    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("next/headers");
    expect(violations[0]).toContain("src/shared/lib/shared.ts");
  });

  it("flags next/headers imported by a file outside WORKER_SESSION_FILES", () => {
    write(
      SUBSCRIBERS,
      'import { helper } from "@/shared/lib/helper";\nexport const subscribers = { helper };\n',
    );
    write(
      "src/shared/lib/helper.ts",
      'import { headers } from "next/headers";\nexport const helper = headers;\n',
    );

    const violations = findWorkerGraphViolations(root);

    expect(violations).toHaveLength(1);
    expect(
      violations[0].startsWith(`${SUBSCRIBERS} reaches next/headers via `),
    ).toBe(true);
    expect(viaPart(violations[0])).toContain("src/shared/lib/helper.ts");
  });

  it("flags a module mail-transport.ts that reaches next/headers through a shared helper", () => {
    write(
      "src/features/acme-mail/mail-transport.ts",
      'import { helper } from "@/shared/lib/helper";\nexport const mailTransport = { id: "acme", helper };\n',
    );
    write(
      "src/shared/lib/helper.ts",
      'import { headers } from "next/headers";\nexport const helper = headers;\n',
    );

    const violations = findWorkerGraphViolations(root);

    expect(violations).toHaveLength(1);
    expect(
      violations[0].startsWith(
        "src/features/acme-mail/mail-transport.ts reaches next/headers via ",
      ),
    ).toBe(true);
    expect(viaPart(violations[0])).toContain("src/shared/lib/helper.ts");
  });

  it("does not treat a file named mail-transports.ts as a worker root", () => {
    write(
      "src/features/acme-mail/mail-transports.ts",
      'import { headers } from "next/headers";\nexport const mailTransport = headers;\n',
    );

    expect(findWorkerGraphViolations(root)).toEqual([]);
  });

  it("does not flag next and next-intl imported by the session layer and the i18n routing", () => {
    write(
      SUBSCRIBERS,
      'import { getOrgContext } from "@/shared/lib/auth/org-context";\nimport { requireModuleAccess } from "@/shared/lib/auth/require-module-access";\nimport { getAdminUserOrNull } from "@/shared/lib/auth/helpers";\nexport const subscribers = { getOrgContext, requireModuleAccess, getAdminUserOrNull };\n',
    );
    write(
      "src/shared/lib/auth/org-context.ts",
      'import { headers } from "next/headers";\nimport { getLocale } from "next-intl/server";\nimport { redirect } from "@/i18n/routing";\nexport const getOrgContext = [headers, getLocale, redirect];\n',
    );
    write(
      "src/shared/lib/auth/require-module-access.ts",
      'import { notFound } from "next/navigation";\nimport { getLocale } from "next-intl/server";\nexport const requireModuleAccess = [notFound, getLocale];\n',
    );
    write(
      "src/shared/lib/auth/helpers.ts",
      'import { headers } from "next/headers";\nexport const getAdminUserOrNull = headers;\n',
    );
    write(
      "src/i18n/routing.ts",
      'import { defineRouting } from "next-intl/routing";\nimport { createNavigation } from "next-intl/navigation";\nexport const redirect = [defineRouting, createNavigation];\n',
    );

    expect(findWorkerGraphViolations(root)).toEqual([]);
  });

  it("still follows the imports of a session file and flags what they reach", () => {
    write(
      SUBSCRIBERS,
      'import { getOrgContext } from "@/shared/lib/auth/org-context";\nexport const subscribers = { getOrgContext };\n',
    );
    write(
      "src/shared/lib/auth/org-context.ts",
      'import { headers } from "next/headers";\nimport { Banner } from "@/shared/components/banner";\nexport const getOrgContext = [headers, Banner];\n',
    );
    write("src/shared/components/banner.tsx", "export const Banner = 1;\n");

    const violations = findWorkerGraphViolations(root);

    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("src/shared/components/banner.tsx");
  });

  it.each(["@/modules.generated", "@/modules.client.generated"])(
    "flags %s reached through a helper",
    (specifier) => {
      write(
        SUBSCRIBERS,
        'import { list } from "./lib/registry";\nexport const subscribers = { list };\n',
      );
      write(
        "src/features/x/lib/registry.ts",
        `import { modules } from "${specifier}";\nexport const list = modules;\n`,
      );

      const violations = findWorkerGraphViolations(root);

      expect(violations).toHaveLength(1);
      expect(
        violations[0].startsWith(`${SUBSCRIBERS} reaches ${specifier} via `),
      ).toBe(true);
    },
  );

  it("does not flag the data registry or the server registry specifiers", () => {
    write(
      SUBSCRIBERS,
      'import { modules } from "@/modules.data.generated";\nexport const subscribers = { modules };\n',
    );
    write("src/modules.data.generated.ts", "export const modules = [];\n");
    expect(findWorkerGraphViolations(root)).toEqual([]);
  });

  it("does not flag a mail template under src/app/emails importing react and @react-email", () => {
    write(
      SUBSCRIBERS,
      'import { WelcomeEmail } from "@/app/emails/welcome";\nexport const subscribers = { WelcomeEmail };\n',
    );
    write(
      "src/app/emails/welcome.tsx",
      'import { createElement } from "react";\nimport { Html } from "@react-email/components";\nimport { Layout } from "./components/layout";\nexport const WelcomeEmail = [createElement, Html, Layout];\n',
    );
    write(
      "src/app/emails/components/layout.tsx",
      'import { Fragment } from "react";\nexport const Layout = Fragment;\n',
    );

    expect(findWorkerGraphViolations(root)).toEqual([]);
  });

  it("does not flag an import type of a .tsx component", () => {
    write(
      SUBSCRIBERS,
      'import type { Badge } from "./components/badge";\nexport const subscribers: Badge[] = [];\n',
    );
    write(
      "src/features/x/components/badge.tsx",
      'import { useState } from "react";\nexport type Badge = string;\nexport const unused = useState;\n',
    );

    expect(findWorkerGraphViolations(root)).toEqual([]);
  });

  it("does not flag an export type from a .tsx component", () => {
    write(
      SUBSCRIBERS,
      'export type { Badge } from "./components/badge";\nexport const subscribers = {};\n',
    );
    write(
      "src/features/x/components/badge.tsx",
      "export type Badge = string;\n",
    );

    expect(findWorkerGraphViolations(root)).toEqual([]);
  });

  it("flags a literal dynamic import of a .tsx file", () => {
    write(
      SUBSCRIBERS,
      'export const subscribers = { load: () => import("./widget") };\n',
    );
    write("src/features/x/widget.tsx", "export const Widget = 1;\n");

    const violations = findWorkerGraphViolations(root);

    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("src/features/x/widget.tsx");
  });

  it("flags a literal dynamic import of a forbidden package", () => {
    write(
      SUBSCRIBERS,
      'export const subscribers = { load: () => import("next/cache") };\n',
    );

    const violations = findWorkerGraphViolations(root);

    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("next/cache");
  });

  it("follows export from and flags what the re-exported file reaches", () => {
    write(SUBSCRIBERS, 'export { helper } from "./lib/reexported";\n');
    write(
      "src/features/x/lib/reexported.ts",
      'import { renderToString } from "react-dom/server";\nexport const helper = renderToString;\n',
    );

    const violations = findWorkerGraphViolations(root);

    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("react-dom/server");
    expect(violations[0]).toContain("src/features/x/lib/reexported.ts");
  });

  it.each([
    "next",
    "next/headers",
    "next/navigation",
    "next-intl",
    "next-intl/server",
    "react",
    "react/jsx-runtime",
    "react-dom",
    "react-dom/client",
    "@react-email/components",
  ])("flags %s imported by a subscriber", (specifier) => {
    write(
      SUBSCRIBERS,
      `import * as forbidden from "${specifier}";\nexport const subscribers = { forbidden };\n`,
    );

    const violations = findWorkerGraphViolations(root);

    expect(violations).toHaveLength(1);
    expect(
      violations[0].startsWith(`${SUBSCRIBERS} reaches ${specifier} via `),
    ).toBe(true);
  });

  it.each([
    "next-themes",
    "nextjs-toploader",
    "react-hook-form",
    "react-day-picker",
    "@react-emailx/components",
    "zod",
    "@gatojs/env",
    "server-only",
  ])("does not flag the lookalike or unrelated package %s", (specifier) => {
    write(
      SUBSCRIBERS,
      `import * as allowed from "${specifier}";\nexport const subscribers = { allowed };\n`,
    );

    expect(findWorkerGraphViolations(root)).toEqual([]);
  });

  it.each([
    "jobs",
    "subscribers",
    "events",
    "audit-sink",
    "command-hooks",
    "setup",
    "auth",
    "module",
    "workflows",
  ])("treats src/features/x/%s.ts as a worker root", (name) => {
    write(
      `src/features/x/${name}.ts`,
      'import { useState } from "react";\nexport const value = useState;\n',
    );

    const violations = findWorkerGraphViolations(root);

    expect(violations).toHaveLength(1);
    expect(
      violations[0].startsWith(`src/features/x/${name}.ts reaches react via `),
    ).toBe(true);
  });

  it.each([
    "src/features/x/slots.ts",
    "src/features/x/client-slots.ts",
    "src/features/x/components.ts",
    "src/features/x/services/queries/list.ts",
    "src/features/x/lib/subscribers.ts",
    "src/shared/lib/subscribers.ts",
  ])("does not walk %s, which is not a worker root", (file) => {
    write(
      file,
      'import { useState } from "react";\nexport const value = useState;\n',
    );

    expect(findWorkerGraphViolations(root)).toEqual([]);
  });

  it("treats src/server-registry.generated.ts as a worker root", () => {
    write(
      "src/server-registry.generated.ts",
      'import { helper } from "@/features/x/lib/helper";\nexport const moduleJobs = [helper];\n',
    );
    write(
      "src/features/x/lib/helper.ts",
      'import { redirect } from "next/navigation";\nexport const helper = redirect;\n',
    );

    const violations = findWorkerGraphViolations(root);

    expect(violations).toHaveLength(1);
    expect(
      violations[0].startsWith(
        "src/server-registry.generated.ts reaches next/navigation via ",
      ),
    ).toBe(true);
  });

  it("flags a gato.config.ts importing next/headers through the server registry that exports it", () => {
    write(
      "src/server-registry.generated.ts",
      'import gatoConfig from "@/gato.config";\nexport { gatoConfig };\n',
    );
    write(
      "src/gato.config.ts",
      'import { headers } from "next/headers";\nexport default { headers };\n',
    );

    expect(findWorkerGraphViolations(root)).toEqual([
      "src/server-registry.generated.ts reaches next/headers via src/server-registry.generated.ts → src/gato.config.ts",
    ]);
  });

  it("flags a module log-sink.ts importing next/headers through the server registry that lists it", () => {
    write(
      "src/server-registry.generated.ts",
      'import { logSink as billingLogSink } from "@/features/billing/log-sink";\nexport const logSinks = [billingLogSink];\n',
    );
    write(
      "src/features/billing/log-sink.ts",
      'import { headers } from "next/headers";\nexport const logSink = { name: "billing", write: headers };\n',
    );

    expect(findWorkerGraphViolations(root)).toEqual([
      "src/server-registry.generated.ts reaches next/headers via src/server-registry.generated.ts → src/features/billing/log-sink.ts",
    ]);
  });

  it("passes a module log-sink.ts that imports only the logger entry", () => {
    write(
      "src/server-registry.generated.ts",
      'import { logSink as billingLogSink } from "@/features/billing/log-sink";\nexport const logSinks = [billingLogSink];\n',
    );
    write(
      "src/features/billing/log-sink.ts",
      'import { defineLogSink } from "@/shared/lib/logger";\nexport const logSink = defineLogSink({ name: "billing", write: () => undefined });\n',
    );
    write(
      "src/shared/lib/logger.ts",
      "export const defineLogSink = <T>(sink: T) => sink;\n",
    );

    expect(findWorkerGraphViolations(root)).toEqual([]);
  });

  it("passes a gato.config.ts that imports only the gato-config helpers", () => {
    write(
      "src/server-registry.generated.ts",
      'import gatoConfig from "@/gato.config";\nexport { gatoConfig };\n',
    );
    write(
      "src/gato.config.ts",
      'import { defineGatoConfig } from "@/shared/lib/modules/gato-config";\nexport default defineGatoConfig({});\n',
    );
    write(
      "src/shared/lib/modules/gato-config.ts",
      "export const defineGatoConfig = (config: object) => config;\n",
    );

    expect(findWorkerGraphViolations(root)).toEqual([]);
  });

  it("terminates on an import cycle and reports nothing for a clean cycle", () => {
    write(
      SUBSCRIBERS,
      'import { a } from "./lib/a";\nexport const subscribers = { a };\n',
    );
    write(
      "src/features/x/lib/a.ts",
      'import { b } from "./b";\nexport const a = () => b;\n',
    );
    write(
      "src/features/x/lib/b.ts",
      'import { a } from "./a";\nexport const b = () => a;\n',
    );

    expect(findWorkerGraphViolations(root)).toEqual([]);
  });

  it("reports one line per root that reaches the offence", () => {
    write(
      SUBSCRIBERS,
      'import { helper } from "./lib/helper";\nexport const subscribers = { helper };\n',
    );
    write(
      "src/features/x/jobs.ts",
      'import { helper } from "./lib/helper";\nexport const jobs = { helper };\n',
    );
    write(
      "src/features/x/lib/helper.ts",
      'import { useMemo } from "react";\nexport const helper = useMemo;\n',
    );

    const violations = findWorkerGraphViolations(root);

    expect(violations).toHaveLength(2);
    expect(
      violations.filter((line) =>
        line.startsWith("src/features/x/jobs.ts reaches react via "),
      ),
    ).toHaveLength(1);
    expect(
      violations.filter((line) =>
        line.startsWith(`${SUBSCRIBERS} reaches react via `),
      ),
    ).toHaveLength(1);
  });

  it("reports the full chain from the root to the importing file", () => {
    write(
      SUBSCRIBERS,
      'import { a } from "./lib/a";\nexport const subscribers = { a };\n',
    );
    write(
      "src/features/x/lib/a.ts",
      'import { b } from "./b";\nexport const a = b;\n',
    );
    write(
      "src/features/x/lib/b.ts",
      'import { useState } from "react";\nexport const b = useState;\n',
    );

    expect(findWorkerGraphViolations(root)).toEqual([
      "src/features/x/subscribers.ts reaches react via src/features/x/subscribers.ts → src/features/x/lib/a.ts → src/features/x/lib/b.ts",
    ]);
  });

  it("reports a .tsx imported by the root with the root as the chain", () => {
    write(
      SUBSCRIBERS,
      'import { Badge } from "./components/badge";\nexport const subscribers = { Badge };\n',
    );
    write("src/features/x/components/badge.tsx", "export const Badge = 1;\n");

    expect(findWorkerGraphViolations(root)).toEqual([
      "src/features/x/subscribers.ts reaches src/features/x/components/badge.tsx via src/features/x/subscribers.ts",
    ]);
  });

  it("follows an import written with the .ts extension", () => {
    write(
      SUBSCRIBERS,
      'import { helper } from "./helper.ts";\nexport const subscribers = { helper };\n',
    );
    write(
      "src/features/x/helper.ts",
      'import { useState } from "react";\nexport const helper = useState;\n',
    );

    expect(findWorkerGraphViolations(root)).toEqual([
      "src/features/x/subscribers.ts reaches react via src/features/x/subscribers.ts → src/features/x/helper.ts",
    ]);
  });

  it("flags a literal dynamic import written with the .tsx extension", () => {
    write(
      SUBSCRIBERS,
      'export const subscribers = { load: () => import("./widget.tsx") };\n',
    );
    write("src/features/x/widget.tsx", "export const Widget = 1;\n");

    expect(findWorkerGraphViolations(root)).toEqual([
      "src/features/x/subscribers.ts reaches src/features/x/widget.tsx via src/features/x/subscribers.ts",
    ]);
  });

  it("flags a directory import that resolves to index.tsx", () => {
    write(
      SUBSCRIBERS,
      'import { Panel } from "./panel";\nexport const subscribers = { Panel };\n',
    );
    write("src/features/x/panel/index.tsx", "export const Panel = 1;\n");

    expect(findWorkerGraphViolations(root)).toEqual([
      "src/features/x/subscribers.ts reaches src/features/x/panel/index.tsx via src/features/x/subscribers.ts",
    ]);
  });

  it("does not flag a string literal passed to a call other than import()", () => {
    write(
      SUBSCRIBERS,
      'import { logger } from "./logger";\nconst t = (key: string) => key;\nlogger.info("react");\nexport const subscribers = { title: t("next/headers"), registry: t("@/modules.generated") };\n',
    );
    write(
      "src/features/x/logger.ts",
      "export const logger = { info: (text: string) => text };\n",
    );

    expect(findWorkerGraphViolations(root)).toEqual([]);
  });

  it("does not resolve a bare package specifier as a sibling file", () => {
    write(
      SUBSCRIBERS,
      'import { helper } from "helpers";\nexport const subscribers = { helper };\n',
    );
    write(
      "src/features/x/helpers.ts",
      'import { useState } from "react";\nexport const helper = useState;\n',
    );
    write(
      "undefined.ts",
      'import { useState } from "react";\nexport const helper = useState;\n',
    );

    expect(findWorkerGraphViolations(root)).toEqual([]);
  });

  it("does not treat a package specifier containing ../ as relative", () => {
    write(
      SUBSCRIBERS,
      'import { x } from "pkg/../lib/x";\nexport const subscribers = { x };\n',
    );
    write(
      "src/features/x/lib/x.ts",
      'import { useState } from "react";\nexport const x = useState;\n',
    );

    expect(findWorkerGraphViolations(root)).toEqual([]);
  });

  it("does not walk a file whose name only contains .ts before another extension", () => {
    write(
      SUBSCRIBERS,
      'import data from "./data.tsv";\nexport const subscribers = { data };\n',
    );
    write("src/features/x/data.tsv", 'import { useState } from "react";\n');

    expect(findWorkerGraphViolations(root)).toEqual([]);
  });

  it("does not flag a .tsx.ts file as a .tsx component", () => {
    write(
      SUBSCRIBERS,
      'import { foo } from "./foo.tsx";\nexport const subscribers = { foo };\n',
    );
    write("src/features/x/foo.tsx.ts", "export const foo = 1;\n");

    expect(findWorkerGraphViolations(root)).toEqual([]);
  });

  it("terminates on a cycle back to the root and reports the violation of the other branch once", () => {
    write(
      SUBSCRIBERS,
      'import { a } from "./lib/a";\nimport { b } from "./lib/b";\nexport const subscribers = { a, b };\n',
    );
    write(
      "src/features/x/lib/a.ts",
      'import { subscribers } from "../subscribers";\nexport const a = () => subscribers;\n',
    );
    write(
      "src/features/x/lib/b.ts",
      'import { useState } from "react";\nexport const b = useState;\n',
    );

    expect(findWorkerGraphViolations(root)).toEqual([
      "src/features/x/subscribers.ts reaches react via src/features/x/subscribers.ts → src/features/x/lib/b.ts",
    ]);
  });

  it("keeps the first chain that reaches an offence when a later file reaches it again", () => {
    write(
      SUBSCRIBERS,
      'import { useState } from "react";\nimport { b } from "./lib/b";\nexport const subscribers = { useState, b };\n',
    );
    write(
      "src/features/x/lib/b.ts",
      'import { useMemo } from "react";\nexport const b = useMemo;\n',
    );

    expect(findWorkerGraphViolations(root)).toEqual([
      "src/features/x/subscribers.ts reaches react via src/features/x/subscribers.ts",
    ]);
  });

  it("treats a feature with a multi-letter name as a worker root", () => {
    write(
      "src/features/invoices/subscribers.ts",
      'import { useState } from "react";\nexport const subscribers = useState;\n',
    );

    expect(findWorkerGraphViolations(root)).toEqual([
      "src/features/invoices/subscribers.ts reaches react via src/features/invoices/subscribers.ts",
    ]);
  });

  it.each([
    "src/vendor/src/features/x/subscribers.ts",
    "src/features/x/jobs.tsx",
    "src/features/x/module.ts.bak",
    "src/server-registry.generated.tsx",
  ])("does not treat %s as a worker root", (file) => {
    write(
      file,
      'import { useState } from "react";\nexport const value = useState;\n',
    );

    expect(findWorkerGraphViolations(root)).toEqual([]);
  });

  it("ignores an import() call without an argument", () => {
    write(
      SUBSCRIBERS,
      "export const subscribers = { load: () => import() };\n",
    );

    expect(findWorkerGraphViolations(root)).toEqual([]);
  });

  describe("component overrides in src/gato.components.ts", () => {
    const WRAPPER = "src/components/project/wrapper.tsx";
    const CLIENT_WRAPPER =
      '"use client";\nimport { useState } from "react";\nexport default useState;\n';
    const WRAP_LOADER =
      '{ "users.invite-dialog": { wrap: () => import("./components/project/wrapper") } }';

    const writeRegistries = () => {
      write(
        "src/server-registry.generated.ts",
        'import gatoConfig from "@/gato.config";\nexport { gatoConfig };\n',
      );
      write("src/gato.config.ts", "export default {};\n");
      write(
        "src/modules.client.generated.ts",
        'import gatoComponents from "@/gato.components";\nexport { gatoComponents };\n',
      );
      write(WRAPPER, CLIENT_WRAPPER);
    };

    it("passes when the loader sits in src/gato.components.ts, reached only from the client registry", () => {
      writeRegistries();
      write("src/gato.components.ts", `export default ${WRAP_LOADER};\n`);
      expect(findWorkerGraphViolations(root)).toEqual([]);
    });

    it("still flags the same loader when it sits in src/gato.config.ts", () => {
      writeRegistries();
      write(
        "src/gato.config.ts",
        `export default { modules: { users: { components: ${WRAP_LOADER} } } };\n`,
      );
      expect(findWorkerGraphViolations(root)).toEqual([
        "src/server-registry.generated.ts reaches src/components/project/wrapper.tsx via src/server-registry.generated.ts → src/gato.config.ts",
      ]);
    });

    it("flags a worker root that imports src/gato.components.ts", () => {
      writeRegistries();
      write("src/gato.components.ts", `export default ${WRAP_LOADER};\n`);
      write(
        SUBSCRIBERS,
        'import components from "@/gato.components";\nexport const subscribers = { components };\n',
      );
      expect(findWorkerGraphViolations(root)).toEqual([
        `${SUBSCRIBERS} reaches src/components/project/wrapper.tsx via ${SUBSCRIBERS} → src/gato.components.ts`,
      ]);
    });

    it("flags the server registry importing src/gato.components.ts", () => {
      writeRegistries();
      write("src/gato.components.ts", `export default ${WRAP_LOADER};\n`);
      write(
        "src/server-registry.generated.ts",
        'import gatoComponents from "@/gato.components";\nexport { gatoComponents };\n',
      );
      expect(findWorkerGraphViolations(root)).toEqual([
        "src/server-registry.generated.ts reaches src/components/project/wrapper.tsx via src/server-registry.generated.ts → src/gato.components.ts",
      ]);
    });
  });

  it("no worker root reaches src/gato.components.ts in the repository", () => {
    const violations = findWorkerGraphViolations(repoRoot);
    expect(
      violations.filter((line) => line.includes("gato.components")),
    ).toEqual([]);
  });

  it("finds no violation in the repository", () => {
    expect(findWorkerGraphViolations(repoRoot)).toEqual([]);
  });
});
