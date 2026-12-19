import { z, type ZodType } from "zod";
import type { ModuleEntry } from "./gato-config";

export type SignupFieldKind =
  "text" | "email" | "tel" | "select" | "checkbox" | "consent";

export interface SignupFieldOption {
  value: string;
  label: string;
}

export interface SignupFieldConsent {
  href: string;
  version: number;
}

export interface SignupFieldDefinition {
  id: string;
  kind: SignupFieldKind;
  label: string;
  help?: string;
  required: boolean;
  schema?: ZodType;
  options?: readonly SignupFieldOption[];
  consent?: SignupFieldConsent;
  defaultValue?: string | boolean;
}

export type SignupFieldEntry = ModuleEntry<readonly SignupFieldDefinition[]>;

export class SignupFieldDefinitionError extends Error {
  name = "SignupFieldDefinitionError";

  constructor(readonly problems: readonly string[]) {
    super(`Invalid sign-up fields:\n${problems.join("\n")}`);
  }
}

const LABEL_SUFFIX = "-label";

export function signupFieldRequiredMessageKey(
  field: SignupFieldDefinition,
): string | undefined {
  return field.label.endsWith(LABEL_SUFFIX)
    ? `${field.label.slice(0, -LABEL_SUFFIX.length)}-required`
    : undefined;
}

export function defineSignupFields(
  fields: readonly SignupFieldDefinition[],
): readonly SignupFieldDefinition[] {
  return fields;
}

const TEXT_MAX_LENGTH = 200;
const EMAIL_MAX_LENGTH = 254;
const WITHOUT_CONTROL_CHARACTERS = /^[^\p{Cc}]*$/u;
const TEL_PATTERN = /^[0-9 +\-()]{3,32}$/;
const SAFE_CONSENT_HREF = /^(https:\/\/|\/(?![/\\]))/;

function selectSchema(field: SignupFieldDefinition): ZodType {
  const values = (field.options ?? []).map((option) => option.value);
  return z.string().refine((value) => values.includes(value));
}

function checkboxSchema(field: SignupFieldDefinition): ZodType {
  return field.required ? z.literal(true) : z.boolean();
}

function consentSchema(field: SignupFieldDefinition): ZodType {
  return field.consent === undefined
    ? z.never()
    : z.literal(field.consent.version);
}

const DEFAULT_SCHEMAS: Record<
  SignupFieldKind,
  (field: SignupFieldDefinition) => ZodType
> = {
  text: () =>
    z.string().min(1).max(TEXT_MAX_LENGTH).regex(WITHOUT_CONTROL_CHARACTERS),
  email: () => z.email().max(EMAIL_MAX_LENGTH),
  tel: () => z.string().regex(TEL_PATTERN),
  select: selectSchema,
  checkbox: checkboxSchema,
  consent: consentSchema,
};

export function signupFieldSchema(field: SignupFieldDefinition): ZodType {
  return field.schema ?? DEFAULT_SCHEMAS[field.kind](field);
}

function prefixProblems(
  module: string,
  fields: readonly SignupFieldDefinition[],
): string[] {
  const prefix = `${module}.`;
  return fields
    .filter((field) => !field.id.startsWith(prefix))
    .map(
      (field) =>
        `${module}: signup field id must start with "${prefix}": ${field.id}`,
    );
}

function duplicateProblems(
  module: string,
  fields: readonly SignupFieldDefinition[],
): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { id } of fields) {
    if (seen.has(id)) {
      duplicates.add(id);
    }
    seen.add(id);
  }
  return [...duplicates].map(
    (id) => `${module}: duplicate signup field id: ${id}`,
  );
}

function consentProblems(field: SignupFieldDefinition): string[] {
  if (field.kind !== "consent") {
    return [];
  }
  const problems: string[] = [];
  if (field.defaultValue !== undefined) {
    problems.push(`${field.id}: a consent field cannot have a default value`);
  }
  if (field.schema !== undefined) {
    problems.push(`${field.id}: a consent field cannot have a schema`);
  }
  if (field.consent === undefined) {
    return [...problems, `${field.id}: a consent field needs consent`];
  }
  const { href, version } = field.consent;
  if (!SAFE_CONSENT_HREF.test(href)) {
    problems.push(
      `${field.id}: consent.href must be an https:// URL or start with a single "/": ${href}`,
    );
  }
  if (!Number.isInteger(version) || version <= 0) {
    problems.push(
      `${field.id}: consent.version must be a positive integer: ${version}`,
    );
  }
  return problems;
}

function selectProblems(field: SignupFieldDefinition): string[] {
  return field.kind === "select" && (field.options ?? []).length === 0
    ? [`${field.id}: a select field needs at least one option`]
    : [];
}

export function signupFieldDefinitionProblems(
  entries: readonly SignupFieldEntry[],
): string[] {
  return entries.flatMap(({ module, value: fields }) => [
    ...prefixProblems(module, fields),
    ...duplicateProblems(module, fields),
    ...fields.flatMap((field) => [
      ...consentProblems(field),
      ...selectProblems(field),
    ]),
  ]);
}

export function assertSignupFieldDefinitions(
  entries: readonly SignupFieldEntry[],
): void {
  const problems = signupFieldDefinitionProblems(entries);
  if (problems.length > 0) {
    throw new SignupFieldDefinitionError(problems);
  }
}
