import { APIError } from "better-auth/api";
import { signupFieldSchema } from "@/shared/lib/modules/signup-field-schemas";
import type {
  SignupFieldDefinition,
  SignupFieldEntry,
} from "@/shared/lib/modules/signup-fields";
import { signupHandlerFailedError } from "./signup-handlers";

export type SignupFieldValidation =
  | { ok: true; valuesByModule: Map<string, Record<string, unknown>> }
  | { ok: false; fieldId: string; consentOutdated?: true };

interface DeclaredField {
  module: string;
  field: SignupFieldDefinition;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function declaredFields(
  definitions: readonly SignupFieldEntry[],
): Map<string, DeclaredField> {
  return new Map(
    definitions.flatMap(({ module, value }) =>
      value.map((field) => [field.id, { module, field }] as const),
    ),
  );
}

function isOutdatedConsent(
  field: SignupFieldDefinition,
  value: unknown,
): boolean {
  return (
    field.kind === "consent" &&
    typeof value === "number" &&
    Number.isInteger(value) &&
    value > 0 &&
    value !== field.consent?.version
  );
}

function refusal(
  field: SignupFieldDefinition,
  value: unknown,
): SignupFieldValidation {
  return isOutdatedConsent(field, value)
    ? { ok: false, fieldId: field.id, consentOutdated: true }
    : { ok: false, fieldId: field.id };
}

export function validateSignupFields(input: {
  definitions: readonly SignupFieldEntry[];
  values: unknown;
}): SignupFieldValidation {
  const { values } = input;
  if (!isPlainRecord(values)) {
    return { ok: false, fieldId: "" };
  }
  const declared = declaredFields(input.definitions);
  const unknownId = Object.keys(values).find((id) => !declared.has(id));
  if (unknownId !== undefined) {
    return { ok: false, fieldId: unknownId };
  }
  const valuesByModule = new Map<string, Record<string, unknown>>();
  for (const { module, field } of declared.values()) {
    if (values[field.id] === undefined) {
      if (field.required) {
        return { ok: false, fieldId: field.id };
      }
      continue;
    }
    const parsed = signupFieldSchema(field).safeParse(values[field.id]);
    if (!parsed.success) {
      return refusal(field, values[field.id]);
    }
    const moduleValues = valuesByModule.get(module) ?? {};
    moduleValues[field.id] = parsed.data;
    valuesByModule.set(module, moduleValues);
  }
  return { ok: true, valuesByModule };
}

export function hasRequiredSignupField(
  definitions: readonly SignupFieldEntry[],
): boolean {
  return definitions.some(({ value }) => value.some((field) => field.required));
}

function hasUnavailableSignupField(
  definitions: readonly SignupFieldEntry[],
): boolean {
  return definitions.some(({ value }) =>
    value.some((field) => field.unavailable === true),
  );
}

export function signupFieldRefusal(
  result: Extract<SignupFieldValidation, { ok: false }>,
): APIError {
  return result.consentOutdated === true
    ? new APIError("BAD_REQUEST", {
        code: "SIGNUP_CONSENT_OUTDATED",
        message: "The consent version is outdated",
        fieldId: result.fieldId,
      })
    : new APIError("BAD_REQUEST", {
        code: "SIGNUP_FIELD_INVALID",
        message: "Invalid sign-up field",
        fieldId: result.fieldId,
      });
}

export function validatedSignupFields(input: {
  definitions: readonly SignupFieldEntry[];
  values: unknown;
}): Map<string, Record<string, unknown>> {
  const result = validateSignupFields({
    definitions: input.definitions,
    values: input.values === undefined ? {} : input.values,
  });
  if (!result.ok) {
    throw signupFieldRefusal(result);
  }
  if (hasUnavailableSignupField(input.definitions)) {
    throw signupHandlerFailedError();
  }
  return result.valuesByModule;
}
