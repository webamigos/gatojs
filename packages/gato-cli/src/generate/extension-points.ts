import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { compareCodePoint } from "../compare.js";
import { generatedHeader } from "./registry.js";

export type Stability = "stable" | "experimental";
export type CatalogKind =
  | "modules"
  | "navItems"
  | "slots"
  | "components"
  | "events"
  | "commands"
  | "authPaths"
  | "permissions"
  | "jobs"
  | "schedules"
  | "mail"
  | "emails"
  | "devtoolsTabs"
  | "mcpTools";
export type CatalogRow = {
  key: string;
  module: string;
  stability: Stability;
  description: string;
  webhook?: true;
  webhookDeprecated?: string;
};
export type ExtensionPointCatalog = Record<CatalogKind, CatalogRow[]>;

export const CATALOG_KINDS: readonly CatalogKind[] = [
  "modules",
  "navItems",
  "slots",
  "components",
  "events",
  "commands",
  "authPaths",
  "permissions",
  "jobs",
  "schedules",
  "mail",
  "emails",
  "devtoolsTabs",
  "mcpTools",
];
export const APP_EXTENSION_POINTS_FILE =
  "src/shared/lib/modules/extension-points.json";
export const EXTENSION_POINTS_TS = "src/extension-points.generated.ts";
export const EXTENSION_POINTS_MD = "EXTENSION_POINTS.md";

const APP_OWNER = "app";
export const MAX_DESCRIPTION_LENGTH = 160;

const FILE_KEY_TO_KIND = {
  nav: "navItems",
  slots: "slots",
  components: "components",
  events: "events",
  commands: "commands",
  authPaths: "authPaths",
  permissions: "permissions",
  jobs: "jobs",
  schedules: "schedules",
  mail: "mail",
  emails: "emails",
  devtoolsTabs: "devtoolsTabs",
  mcpTools: "mcpTools",
} as const satisfies Record<string, Exclude<CatalogKind, "modules">>;

const stabilitySchema = z.enum(["stable", "experimental"], {
  error: 'expected "stable" or "experimental"',
});

const descriptionSchema = z
  .string()
  .min(1, "must not be empty")
  .max(
    MAX_DESCRIPTION_LENGTH,
    `must be at most ${MAX_DESCRIPTION_LENGTH} characters`,
  )
  .refine((text) => !/[\r\n]/.test(text), "must be a single line")
  .refine((text) => !text.includes("|"), 'must not contain "|"');

const pointSchema = z.strictObject({
  stability: stabilitySchema,
  description: descriptionSchema,
});

const eventSchema = pointSchema.extend({
  webhook: z.literal(true).optional(),
  webhookDeprecated: z.string().optional(),
});

const pointsSchema = z.record(z.string().min(1), pointSchema).optional();
const eventsSchema = z.record(z.string().min(1), eventSchema).optional();

const pointFields = {
  nav: pointsSchema,
  slots: pointsSchema,
  components: pointsSchema,
  events: eventsSchema,
  commands: pointsSchema,
  authPaths: pointsSchema,
  permissions: pointsSchema,
  jobs: pointsSchema,
  schedules: pointsSchema,
  mail: pointsSchema,
  emails: pointsSchema,
  devtoolsTabs: pointsSchema,
  mcpTools: pointsSchema,
};

const featureFileSchema = z.strictObject({
  stability: stabilitySchema.optional(),
  description: descriptionSchema.optional(),
  ...pointFields,
});

const appFileSchema = z.strictObject(pointFields);

type ParsedFile = Partial<ExtensionPointCatalog> & {
  moduleRow?: Omit<CatalogRow, "key" | "module">;
};

function describeIssue(issue: z.core.$ZodIssue): string {
  const path = issue.path.map(String).join(".");
  return path ? `${path}: ${issue.message}` : issue.message;
}

function eventProblems(
  events: NonNullable<z.infer<typeof eventsSchema>>,
): string[] {
  return Object.entries(events).flatMap(([key, event]) => {
    if (event.webhook && event.stability !== "stable") {
      return [`event ${key}: webhook requires stability "stable"`];
    }
    if (event.webhookDeprecated !== undefined && !event.webhook) {
      return [`event ${key}: webhookDeprecated requires webhook`];
    }
    return [];
  });
}

export function parseExtensionPointsFile(
  file: string,
  text: string,
  owner: string,
): ParsedFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new Error(`${file}: invalid JSON (${(error as Error).message})`);
  }
  const schema = owner === APP_OWNER ? appFileSchema : featureFileSchema;
  const result = schema.safeParse(json);
  if (!result.success) {
    throw new Error(
      `${file}: ${result.error.issues.map(describeIssue).join("; ")}`,
    );
  }
  const data: z.infer<typeof featureFileSchema> = result.data;
  const problems = eventProblems(data.events ?? {});
  if (problems.length > 0) {
    throw new Error(`${file}: ${problems.join("; ")}`);
  }
  const parsed: ParsedFile = {};
  for (const [fileKey, kind] of Object.entries(FILE_KEY_TO_KIND)) {
    const points = data[fileKey as keyof typeof FILE_KEY_TO_KIND] ?? {};
    parsed[kind] = Object.entries(points).map(([key, point]) => ({
      key,
      module: owner,
      ...point,
    }));
  }
  if (data.stability && data.description) {
    parsed.moduleRow = {
      stability: data.stability,
      description: data.description,
    };
  }
  return parsed;
}

async function readIfExists(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

function emptyCatalog(): ExtensionPointCatalog {
  return {
    modules: [],
    navItems: [],
    slots: [],
    components: [],
    events: [],
    commands: [],
    authPaths: [],
    permissions: [],
    jobs: [],
    schedules: [],
    mail: [],
    emails: [],
    devtoolsTabs: [],
    mcpTools: [],
  };
}

function compareRows(a: CatalogRow, b: CatalogRow): number {
  return compareCodePoint(a.key, b.key) || compareCodePoint(a.module, b.module);
}

export async function readExtensionPoints(
  projectDir: string,
  features: { name: string; hasModuleTs: boolean }[],
): Promise<ExtensionPointCatalog> {
  const catalog = emptyCatalog();
  const addPoints = (parsed: ParsedFile) => {
    for (const kind of CATALOG_KINDS) {
      catalog[kind].push(...(parsed[kind] ?? []));
    }
  };
  for (const feature of features) {
    const file = `src/features/${feature.name}/extension-points.json`;
    const text = await readIfExists(join(projectDir, file));
    const parsed =
      text === null ? {} : parseExtensionPointsFile(file, text, feature.name);
    addPoints({ ...parsed, modules: [] });
    if (feature.hasModuleTs) {
      catalog.modules.push({
        key: feature.name,
        module: feature.name,
        stability: parsed.moduleRow?.stability ?? "experimental",
        description: parsed.moduleRow?.description ?? "-",
      });
    }
  }
  const appText = await readIfExists(
    join(projectDir, APP_EXTENSION_POINTS_FILE),
  );
  if (appText !== null) {
    addPoints({
      ...parseExtensionPointsFile(
        APP_EXTENSION_POINTS_FILE,
        appText,
        APP_OWNER,
      ),
      modules: [],
    });
  }
  for (const kind of CATALOG_KINDS) {
    catalog[kind].sort(compareRows);
  }
  return catalog;
}

const UNION_TYPES: readonly [string, CatalogKind][] = [
  ["ModuleKey", "modules"],
  ["NavItemId", "navItems"],
  ["SlotId", "slots"],
  ["ComponentHandle", "components"],
  ["EventName", "events"],
  ["CommandKey", "commands"],
  ["PermissionKey", "permissions"],
  ["JobName", "jobs"],
  ["ScheduleId", "schedules"],
  ["MailPoint", "mail"],
  ["EmailTemplateId", "emails"],
];

function renderTsRow(row: CatalogRow): string {
  const fields = [
    `key: ${JSON.stringify(row.key)}`,
    `module: ${JSON.stringify(row.module)}`,
    `stability: ${JSON.stringify(row.stability)}`,
    `description: ${JSON.stringify(row.description)}`,
  ];
  if (row.webhook) {
    fields.push("webhook: true");
  }
  if (row.webhookDeprecated !== undefined) {
    fields.push(`webhookDeprecated: ${JSON.stringify(row.webhookDeprecated)}`);
  }
  return `    { ${fields.join(", ")} },`;
}

function renderTsList(kind: CatalogKind, rows: CatalogRow[]): string[] {
  if (rows.length === 0) {
    return [`  ${kind}: [],`];
  }
  return [`  ${kind}: [`, ...rows.map(renderTsRow), "  ],"];
}

function renderUnion(rows: CatalogRow[]): string {
  if (rows.length === 0) {
    return "never";
  }
  return rows.map((row) => JSON.stringify(row.key)).join(" | ");
}

export function renderExtensionPointsTs(
  catalog: ExtensionPointCatalog,
): string {
  return [
    generatedHeader(),
    'export type ExtensionPointStability = "stable" | "experimental";',
    "",
    "export interface ExtensionPoint {",
    "  key: string;",
    "  module: string;",
    "  stability: ExtensionPointStability;",
    "  description: string;",
    "  webhook?: true;",
    "  webhookDeprecated?: string;",
    "}",
    "",
    "export const extensionPoints = {",
    ...CATALOG_KINDS.flatMap((kind) => renderTsList(kind, catalog[kind])),
    "} as const satisfies Record<string, readonly ExtensionPoint[]>;",
    "",
    ...UNION_TYPES.map(
      ([name, kind]) => `export type ${name} = ${renderUnion(catalog[kind])};`,
    ),
    "",
  ].join("\n");
}

const MARKDOWN_SECTIONS: readonly [CatalogKind, string, string][] = [
  [
    "modules",
    "Modules",
    "Configure under `modules.<key>` in `src/gato.config.ts`.",
  ],
  [
    "navItems",
    "Nav items",
    "Reorder or hide under `modules.<module>.nav`, or put in a group under `navGroups`, in `src/gato.config.ts`.",
  ],
  [
    "slots",
    "Slots",
    "Contribute from `slots.ts` or `client-slots.ts`; reorder or remove contributions under `modules.<module>.slots`.",
  ],
  [
    "components",
    "Component handles",
    "Replace or wrap from `components.ts` or in `src/gato.components.ts`.",
  ],
  [
    "events",
    "Events",
    "Subscribe from `subscribers.ts`; subscribers run after the operation succeeded.",
  ],
  ["commands", "Commands", "Add `before` hooks from `command-hooks.ts`."],
  [
    "authPaths",
    "Better-auth paths",
    "Not GatoJS commands: hook them with a `before` or `after` hook in your module's `auth.ts` plugin.",
  ],
  [
    "permissions",
    "Permissions",
    "Check with `can(context, key)` or `requirePermission(key)`; change default roles under `modules.<module>.permissions`; add organization roles under `organizationRoles`.",
  ],
  [
    "jobs",
    "Jobs",
    "Enqueue with `enqueueJob(origin, name, payload)`; declare jobs in a module's `jobs.ts`.",
  ],
  [
    "schedules",
    "Schedules",
    "Declared in a module's `jobs.ts`; the jobs worker runs them on their cron.",
  ],
  [
    "mail",
    "Mail",
    "Send with `sendEmail` from `@/shared/lib/mail`; keep templates in your module's `emails/` directory.",
  ],
  [
    "emails",
    "Email templates",
    "Replace under `modules.<module>.emails` in `src/gato.config.ts` with `overrideEmail`.",
  ],
  [
    "devtoolsTabs",
    "Dev console tabs",
    "Contribute from a module's `devtools.ts`; the dev console lists them next to its own tabs.",
  ],
  [
    "mcpTools",
    "MCP tools",
    "Declare read-only tools for AI assistants with `defineMcpTools` in a module's `mcp-tools.ts`; the optional `mcp` module serves them.",
  ],
];

const MESSAGES_SECTION: readonly [string, string] = [
  "Messages",
  "Override any message of core and modules per locale in `src/gato.messages.ts` with `defineMessageOverrides`; keys live in `src/app/messages/` and `src/features/<module>/i18n/`. Email copy is under `<module>.emails.<name>`.",
];

const MARKDOWN_INTRO =
  "Change GatoJS behaviour through these keys, not by editing Gato files (skill: `.agents/skills/gato-extend/SKILL.md`). A `stable` key changes only with a `gatoFormat` bump and a release note naming the old and new key; an `experimental` key can change in any release. Labels and descriptions live in each module's `extension-points.json`.";

function renderTextSection([heading, sentence]: readonly [
  string,
  string,
]): string[] {
  return [`## ${heading}`, "", sentence, ""];
}

function localesSection(): string[] {
  return renderTextSection([
    "Locales",
    "A project's languages are the `locales` and `defaultLocale` in `.gato/state.json`, a BCP 47 language code with an optional region (such as `de`, `pt-BR`, `es-419`). Change them with `npx gato locales <codes> [--default <code>]`; `npx gato locales fill <code>` copies missing keys from English.",
  ]);
}

function webhookCell(row: CatalogRow): string {
  if (row.webhookDeprecated !== undefined) {
    return "deprecated";
  }
  return row.webhook ? "yes" : "";
}

function renderMarkdownTable(kind: CatalogKind, rows: CatalogRow[]): string[] {
  if (rows.length === 0) {
    return ["_None._"];
  }
  const withWebhook = kind === "events";
  return [
    `| Key | Module | Label | Description |${withWebhook ? " Webhook |" : ""}`,
    `| --- | --- | --- | --- |${withWebhook ? " --- |" : ""}`,
    ...rows.map(
      (row) =>
        `| \`${row.key}\` | ${row.module} | ${row.stability} | ${row.description} |${withWebhook ? ` ${webhookCell(row)} |` : ""}`,
    ),
  ];
}

export function renderExtensionPointsMarkdown(
  catalog: ExtensionPointCatalog,
): string {
  return [
    `<!-- generated by GatoJS — do not edit. Run: npx gato generate -->`,
    "# Extension points",
    "",
    MARKDOWN_INTRO,
    "",
    ...MARKDOWN_SECTIONS.flatMap(([kind, heading, sentence]) => [
      `## ${heading}`,
      "",
      sentence,
      "",
      ...renderMarkdownTable(kind, catalog[kind]),
      "",
      ...(kind === "emails"
        ? [...renderTextSection(MESSAGES_SECTION), ...localesSection()]
        : []),
    ]),
  ].join("\n");
}
