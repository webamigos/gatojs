import { z } from "zod";
import { isValidCoreRange } from "./core-range.js";
import { localeCodeProblem } from "./locale-code.js";

const SCALAR_TYPES = new Set([
  "String",
  "Boolean",
  "Int",
  "BigInt",
  "Float",
  "Decimal",
  "DateTime",
  "Json",
  "Bytes",
  "Unsupported",
]);

const RELATION_LINE =
  /^\s*[A-Za-z_]\w*[ \t]+([A-Z]\w*)(?:\?|\[\])(?:[ \t]+@relation\((?:name:[ \t]*)?"[^"\r\n]*"\))?[ \t]*(?:\/\/[^\r\n]*)?$/;

export function relationLineType(field: string): string | null {
  const type = RELATION_LINE.exec(field)?.[1];
  if (type === undefined || SCALAR_TYPES.has(type)) {
    return null;
  }
  return type;
}

export function notARelationMessage(
  moduleName: string,
  relation: { model: string; field: string },
): string {
  return `Module "${moduleName}": schemaRelations line "${relation.field}" on model ${relation.model} is not a relation; schemaRelations may only add relation fields such as "profile UserProfile?" or "invoices Invoice[]". Keep the data in a model your module owns, keyed by userId or organizationId, and add only the back-relation (see https://docs.gatojs.com/guides/extending-users-and-accounts).`;
}

export const moduleManifestSchema = z
  .object({
    name: z.string().min(1),
    version: z.string().min(1),
    description: z.string(),
    requires: z.array(z.string()).default([]),
    requiresCore: z
      .string()
      .refine(isValidCoreRange, {
        message: "requiresCore must be a version range",
      })
      .optional(),
    files: z.array(z.string()).default([]),
    dependencies: z.record(z.string(), z.string()).default({}),
    devDependencies: z.record(z.string(), z.string()).default({}),
    env: z
      .array(
        z.object({
          name: z.string().min(1),
          example: z.string(),
          selfhostExample: z.string().optional(),
          required: z.boolean().optional(),
          generate: z.enum(["secret-32", "secret-64", "hex-32"]).optional(),
        }),
      )
      .default([]),
    schemaRelations: z
      .array(z.object({ model: z.string().min(1), field: z.string().min(1) }))
      .default([]),
    compose: z.string().nullable().default(null),
    selfhostCompose: z.string().nullable().default(null),
    ciSteps: z.string().nullable().default(null),
    workspaces: z.array(z.string()).default([]),
    scripts: z.record(z.string(), z.string()).default({}),
    verify: z.string().nullable().default(null),
  })
  .superRefine((manifest, ctx) => {
    manifest.schemaRelations.forEach((relation, index) => {
      if (relationLineType(relation.field) === null) {
        ctx.addIssue({
          code: "custom",
          path: ["schemaRelations", index, "field"],
          message: notARelationMessage(manifest.name, relation),
        });
      }
    });
  });

export type ModuleManifest = z.infer<typeof moduleManifestSchema>;

export const DEFAULT_KIT_REPO = "https://github.com/webamigos/wa-kit.git";

export const localesSchema = z
  .array(
    z.string().superRefine((code, ctx) => {
      const problem = localeCodeProblem(code);
      if (problem) {
        ctx.addIssue({ code: "custom", message: problem });
      }
    }),
  )
  .min(1, { message: "locales must not be empty" })
  .refine((locales) => new Set(locales).size === locales.length, {
    message: "locales must not contain duplicates",
  });

export function resolveDefaultLocale(locales: readonly string[]): string {
  return locales.includes("pl") ? "pl" : (locales[0] ?? "pl");
}

export const stateObjectSchema = z.object({
  kitVersion: z.string(),
  kitRepo: z.string().default(DEFAULT_KIT_REPO),
  kitFormat: z.number().int().positive().default(1),
  project: z
    .object({ name: z.string(), slug: z.string() })
    // WHY: a state without `project` comes from a project assembled before the name was recorded;
    // its files hold the old placeholder values, so updates must keep substituting them.
    .default({ name: "WA App", slug: "wa-app" }),
  repositoryPath: z
    .string()
    .regex(
      /^(?!\.{1,2}(?:\/|$))[^/\\\r\n]+(?:\/(?!\.{1,2}(?:\/|$))[^/\\\r\n]+)*$/,
    )
    .optional(),
  locales: localesSchema.default(["pl", "en"]),
  defaultLocale: z.string().optional(),
  modules: z.record(
    z.string(),
    z.object({
      version: z.string(),
      manifest: moduleManifestSchema,
      files: z.record(z.string(), z.string()),
    }),
  ),
  projectModules: z
    .record(z.string(), z.object({ manifest: moduleManifestSchema }))
    .default({}),
  ejected: z
    .record(
      z.string(),
      z.object({ reason: z.string().trim().min(1), ejectedAt: z.string() }),
    )
    .default({}),
});

export const stateSchema = stateObjectSchema.transform((state, ctx) => {
  const defaultLocale =
    state.defaultLocale ?? resolveDefaultLocale(state.locales);
  if (!state.locales.includes(defaultLocale)) {
    ctx.addIssue({
      code: "custom",
      path: ["defaultLocale"],
      message: `defaultLocale "${defaultLocale}" is not in locales: ${state.locales.join(", ")}`,
    });
    return z.NEVER;
  }
  return { ...state, defaultLocale };
});

export type GatoState = z.infer<typeof stateSchema>;
