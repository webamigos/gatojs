// @vitest-environment node
import type { Metafile } from "esbuild";
import { describe, expect, it } from "vitest";
import {
  checkWorkerMetafile,
  formatBundleViolations,
  type BundleViolation,
} from "../bundle-check";

type Edge = string | { path: string; original: string };

const ENTRY = "src/features/jobs/worker/main.ts";
const REGISTRY = "src/server-registry.generated.ts";
const SUBSCRIBERS = "src/features/fixture/subscribers.ts";
const RULE =
  "subscribers, audit sinks, command hooks, setup.ts, auth.ts and jobs run in the worker and must not import React or Next (docs/19b)";

const pkg = (original: string, path: string) => ({ original, path });

const REACT = pkg("react", "node_modules/react/index.js");

function metafile(graph: Record<string, readonly Edge[]>): Metafile {
  const inputs: Metafile["inputs"] = {};
  const ensure = (path: string) => {
    inputs[path] ??= { bytes: 1, imports: [] };
  };
  for (const [importer, edges] of Object.entries(graph)) {
    ensure(importer);
    for (const edge of edges) {
      const target = typeof edge === "string" ? { path: edge } : edge;
      ensure(target.path);
      inputs[importer].imports.push({
        path: target.path,
        kind: "import-statement",
        ...("original" in target ? { original: target.original } : {}),
      });
    }
  }
  return {
    inputs,
    outputs: {
      ".worker/worker.mjs": {
        bytes: 1,
        inputs: {},
        imports: [],
        exports: [],
        entryPoint: ENTRY,
      },
    },
  };
}

function throughFixture(
  edges: readonly Edge[],
): Record<string, readonly Edge[]> {
  return {
    [ENTRY]: [REGISTRY],
    [REGISTRY]: [SUBSCRIBERS],
    [SUBSCRIBERS]: edges,
  };
}

describe("checkWorkerMetafile on a component reached from a subscriber", () => {
  const graph = metafile({
    ...throughFixture(["src/features/fixture/components/badge.tsx"]),
    "src/features/fixture/components/badge.tsx": [REACT],
  });

  it("reports at least one violation", () => {
    expect(checkWorkerMetafile(graph).length).toBeGreaterThan(0);
  });

  it("names the subscriber file as the module file of every violation", () => {
    expect(
      new Set(
        checkWorkerMetafile(graph).map((violation) => violation.moduleFile),
      ),
    ).toStrictEqual(new Set([SUBSCRIBERS]));
  });

  it("formats the module file, the chain to react and the rule", () => {
    const lines = formatBundleViolations(checkWorkerMetafile(graph)).split(
      "\n",
    );

    expect(lines).toContain(
      "worker bundle: src/features/fixture/subscribers.ts imports React",
    );
    expect(lines.map((line) => line.trim())).toContain(
      "via src/features/fixture/components/badge.tsx → react",
    );
    expect(lines.at(-1)).toBe(RULE);
  });
});

describe("checkWorkerMetafile on mail templates", () => {
  it("passes React and React Email reached through src/app/emails/", () => {
    const graph = metafile({
      [ENTRY]: [REGISTRY],
      [REGISTRY]: ["src/shared/lib/mailer.ts"],
      "src/shared/lib/mailer.ts": [
        "src/app/emails/welcome.tsx",
        pkg(
          "@react-email/render",
          "node_modules/@react-email/render/dist/node/index.mjs",
        ),
      ],
      "src/app/emails/welcome.tsx": [
        REACT,
        pkg(
          "@react-email/components",
          "node_modules/@react-email/components/dist/index.mjs",
        ),
      ],
      "node_modules/@react-email/components/dist/index.mjs": [REACT],
      "node_modules/@react-email/render/dist/node/index.mjs": [
        REACT,
        pkg("react-dom/server", "node_modules/react-dom/server.node.js"),
      ],
      "node_modules/react-dom/server.node.js": [REACT],
      "node_modules/react/index.js": [
        pkg(
          "./cjs/react.production.js",
          "node_modules/react/cjs/react.production.js",
        ),
      ],
    });

    expect(checkWorkerMetafile(graph)).toStrictEqual([]);
  });
});

describe("checkWorkerMetafile on a graph that reaches only the stubs", () => {
  it("passes", () => {
    const helpers = "src/shared/lib/auth/helpers.ts";
    const graph = metafile({
      [ENTRY]: [
        REGISTRY,
        pkg("bullmq", "node_modules/bullmq/dist/esm/index.js"),
      ],
      [REGISTRY]: [SUBSCRIBERS],
      [SUBSCRIBERS]: [helpers, pkg("zod", "node_modules/zod/index.js")],
      [helpers]: [
        pkg("server-only", "src/features/jobs/worker/stubs/server-only.ts"),
        pkg("next/headers", "src/features/jobs/worker/stubs/next-headers.ts"),
        pkg(
          "next/navigation",
          "src/features/jobs/worker/stubs/next-navigation.ts",
        ),
        pkg("next/cache", "src/features/jobs/worker/stubs/next-cache.ts"),
        pkg(
          "next-intl/server",
          "src/features/jobs/worker/stubs/next-intl-server.ts",
        ),
        pkg(
          "next-intl/navigation",
          "src/features/jobs/worker/stubs/next-intl-navigation.ts",
        ),
        pkg("@/i18n/routing", "src/features/jobs/worker/stubs/i18n-routing.ts"),
      ],
      "src/features/jobs/worker/stubs/next-headers.ts": [
        "src/shared/lib/jobs/worker-unavailable-error.ts",
      ],
    });

    expect(checkWorkerMetafile(graph)).toStrictEqual([]);
  });
});

describe("checkWorkerMetafile rejects", () => {
  it.each([
    [
      "an unstubbed next-intl entry",
      pkg(
        "next-intl",
        "node_modules/next-intl/dist/esm/production/index.react-client.js",
      ),
    ],
    [
      "next-intl/server resolved to the real package",
      pkg(
        "next-intl/server",
        "node_modules/next-intl/dist/esm/production/server.react-server.js",
      ),
    ],
    [
      "next/dist internals",
      pkg(
        "next/dist/client/components/navigation",
        "node_modules/next/dist/client/components/navigation.js",
      ),
    ],
    [
      "next/headers resolved to the real package",
      pkg("next/headers", "node_modules/next/headers.js"),
    ],
    ["next/server", pkg("next/server", "node_modules/next/server.js")],
    [
      "@/modules.generated",
      pkg("@/modules.generated", "src/modules.generated.ts"),
    ],
    [
      "@/modules.client.generated",
      pkg("@/modules.client.generated", "src/modules.client.generated.ts"),
    ],
    [
      "a .tsx outside src/app/emails/",
      "src/features/fixture/components/plain.tsx",
    ],
    ["a .tsx in src/app/emails-old/", "src/app/emails-old/x.tsx"],
    [
      "a .tsx under src/app/ but not in emails",
      "src/app/[locale]/(app)/page.tsx",
    ],
    ["react imported by a non-email file", REACT],
    [
      "react-dom/server imported by a non-email file",
      pkg("react-dom/server", "node_modules/react-dom/server.node.js"),
    ],
    [
      "@react-email/components imported by a non-email file",
      pkg(
        "@react-email/components",
        "node_modules/@react-email/components/dist/index.mjs",
      ),
    ],
  ] as const)("%s", (_label, edge) => {
    const violations = checkWorkerMetafile(metafile(throughFixture([edge])));

    expect(violations.length).toBeGreaterThan(0);
    expect(violations[0]?.moduleFile).toBe(SUBSCRIBERS);
  });

  it("react-dom/client even when an email template imports it", () => {
    const graph = metafile({
      [ENTRY]: [REGISTRY],
      [REGISTRY]: ["src/shared/lib/mailer.ts"],
      "src/shared/lib/mailer.ts": ["src/app/emails/welcome.tsx"],
      "src/app/emails/welcome.tsx": [
        pkg("react-dom/client", "node_modules/react-dom/client.js"),
      ],
    });

    expect(checkWorkerMetafile(graph).length).toBeGreaterThan(0);
  });

  it('a file flagged as "use client" even when it is a .ts file', () => {
    const clientHelper = "src/features/fixture/lib/client-helper.ts";
    const graph = metafile(throughFixture([clientHelper]));

    expect(
      checkWorkerMetafile(graph, { useClientFiles: new Set([clientHelper]) })
        .length,
    ).toBeGreaterThan(0);
  });

  it("does not reject the same .ts file when the build did not flag it", () => {
    const clientHelper = "src/features/fixture/lib/client-helper.ts";

    expect(
      checkWorkerMetafile(metafile(throughFixture([clientHelper]))),
    ).toStrictEqual([]);
  });

  it("the module file in the message when React comes through a shared helper", () => {
    const graph = metafile({
      ...throughFixture(["src/shared/lib/render-badge.ts"]),
      "src/shared/lib/render-badge.ts": [REACT],
    });

    expect(formatBundleViolations(checkWorkerMetafile(graph))).toContain(
      "worker bundle: src/features/fixture/subscribers.ts imports React",
    );
  });
});

describe("formatBundleViolations", () => {
  it("builds the three lines of the spec for one violation", () => {
    const violation: BundleViolation = {
      moduleFile: "src/features/invoices/subscribers.ts",
      what: "React",
      chain: ["src/features/invoices/components/invoice-badge.tsx", "react"],
    };

    expect(formatBundleViolations([violation])).toBe(
      [
        "worker bundle: src/features/invoices/subscribers.ts imports React",
        "  via src/features/invoices/components/invoice-badge.tsx → react",
        RULE,
      ].join("\n"),
    );
  });

  it("lists every violation and ends with the rule once", () => {
    const message = formatBundleViolations([
      {
        moduleFile: "src/features/a/jobs.ts",
        what: "React",
        chain: ["react"],
      },
      {
        moduleFile: "src/features/b/subscribers.ts",
        what: "next-intl",
        chain: ["src/features/b/lib/t.ts", "next-intl"],
      },
    ]);
    const lines = message.split("\n");

    expect(lines).toContain(
      "worker bundle: src/features/a/jobs.ts imports React",
    );
    expect(lines).toContain(
      "worker bundle: src/features/b/subscribers.ts imports next-intl",
    );
    expect(lines).toContain("  via src/features/b/lib/t.ts → next-intl");
    expect(lines.filter((line) => line === RULE)).toHaveLength(1);
    expect(lines.at(-1)).toBe(RULE);
  });
});
