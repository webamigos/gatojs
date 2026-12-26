// @vitest-environment node
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { workerBuildOptions } from "../esbuild-options";
import {
  PROJECT_TEMPLATE,
  SHIPPED_TEMPLATES,
  type MailTemplateSample,
} from "./mail-templates-fixture";

interface Outcome {
  html: string | null;
  error: string | null;
}

type Outcomes = Record<string, Outcome>;

const root = process.cwd();
const directory = path.join(root, ".worker", `mail-test-${randomUUID()}`);
const outfile = path.join(directory, "mails.mjs");

const { ejected = {} } = JSON.parse(
  readFileSync(path.join(root, ".gato", "state.json"), "utf8"),
) as { ejected?: Record<string, unknown> };

// WHY: an ejected template belongs to the project, which may have given it other props.
const shipped = SHIPPED_TEMPLATES.filter(
  ({ file }) => existsSync(path.join(root, file)) && !(file in ejected),
);

const outcomesOf = new Map<string, Outcomes>();

function aliasOf(file: string): string {
  return `@/${file.slice("src/".length).replace(/\.tsx$/, "")}`;
}

function entrySource(samples: readonly MailTemplateSample[]): string {
  return [
    'import { defaultLocale } from "@/i18n/config";',
    'import { currentMailLayout } from "@/shared/lib/mail/layout-store";',
    'import { renderEmail } from "@/shared/lib/mail/render";',
    ...samples.map(
      ({ exportName, file }) =>
        `import { ${exportName} } from ${JSON.stringify(aliasOf(file))};`,
    ),
    "const outcomes: Record<string, unknown> = {};",
    "async function tell(id: string, template: any, props: unknown) {",
    "  try {",
    "    const element = template.render({",
    "      locale: defaultLocale,",
    "      props: template.props.parse(props),",
    "      messages: undefined,",
    "      t: (key: string) => key,",
    "      organizationName: null,",
    "    });",
    "    const { html } = await renderEmail(element, currentMailLayout());",
    "    outcomes[id] = { html, error: null };",
    "  } catch (error) {",
    "    outcomes[id] = { html: null, error: String(error) };",
    "  }",
    "}",
    ...samples.map(
      ({ id, exportName, props }) =>
        `await tell(${JSON.stringify(id)}, ${exportName}, ${JSON.stringify(props)});`,
    ),
    "process.stdout.write(JSON.stringify(outcomes));",
  ].join("\n");
}

function runWithNodeEnv(nodeEnv: "production" | undefined): Outcomes {
  const env: NodeJS.ProcessEnv = { ...process.env };
  Reflect.deleteProperty(env, "NODE_ENV");
  Reflect.deleteProperty(env, "NODE_OPTIONS");
  const result = spawnSync(process.execPath, [outfile], {
    env: nodeEnv === undefined ? env : { ...env, NODE_ENV: nodeEnv },
    encoding: "utf8",
    timeout: 20_000,
  });
  if (result.status !== 0) {
    throw new Error(`the bundle did not run: ${result.stderr}`);
  }
  return JSON.parse(result.stdout) as Outcomes;
}

beforeAll(async () => {
  await build({
    ...workerBuildOptions({ root, outfile }),
    entryPoints: undefined,
    stdin: {
      contents: entrySource([PROJECT_TEMPLATE, ...shipped]),
      resolveDir: root,
      sourcefile: "mail-in-bundle-entry.ts",
      loader: "ts",
    },
    logLevel: "silent",
  });
  outcomesOf.set("unset", runWithNodeEnv(undefined));
  outcomesOf.set("production", runWithNodeEnv("production"));
}, 60_000);

afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe.each(["unset", "production"])(
  "a mail rendered by the worker bundle with NODE_ENV %s",
  (nodeEnv) => {
    it.each([PROJECT_TEMPLATE, ...shipped])(
      "$id renders to HTML",
      ({ id, shows }) => {
        const outcome = outcomesOf.get(nodeEnv)?.[id];

        expect(outcome?.error).toBeNull();
        expect(outcome?.html).toMatch(/^<!DOCTYPE html/);
        for (const part of shows) {
          expect(outcome?.html).toContain(part);
        }
      },
    );
  },
);
