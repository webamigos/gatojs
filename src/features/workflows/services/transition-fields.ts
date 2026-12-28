import type {
  TransitionFieldDefinition,
  TransitionSchema,
} from "../define-workflow";
import { jsonSchemaOf, type JsonSchema } from "./transition-json-schema";

export interface TransitionField {
  readonly name: string;
  readonly labelKey: string;
  readonly kind:
    "text" | "multiline" | "number" | "date" | "choice" | "checkbox";
  readonly required: boolean;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly min?: number;
  readonly max?: number;
  readonly options?: readonly {
    readonly value: string;
    readonly labelKey: string;
  }[];
}

export interface ShownInput {
  readonly schema: TransitionSchema;
  readonly fields: Readonly<Record<string, TransitionFieldDefinition>>;
}

// WHY: Zod writes a value that can be null in two ways: a list of types, or a choice of schemas.
function withoutNull(property: JsonSchema): JsonSchema {
  const { type, anyOf } = property;
  if (Array.isArray(type)) {
    const types = (type as string[]).filter((name) => name !== "null");
    return types.length === 1
      ? { ...property, type: types[0] as JsonSchema["type"] }
      : property;
  }
  const inner = anyOf?.filter(
    (option) => typeof option !== "object" || option.type !== "null",
  );
  return inner?.length === 1 && typeof inner[0] === "object"
    ? inner[0]
    : property;
}

// WHY: Zod writes a literal as `const`; it is shown as a choice of its one value.
function withChoices(property: JsonSchema): JsonSchema {
  return property.const === undefined
    ? property
    : { ...property, enum: [property.const] };
}

function textKind(
  { enum: choices, format }: JsonSchema,
  { multiline, options }: TransitionFieldDefinition,
): TransitionField["kind"] | null {
  if (choices !== undefined) {
    return options === undefined ? null : "choice";
  }
  if (format === "date") {
    return "date";
  }
  if (format === "date-time") {
    return null;
  }
  return multiline ? "multiline" : "text";
}

function kindOf(
  property: JsonSchema,
  definition: TransitionFieldDefinition,
): TransitionField["kind"] | null {
  if (property.type === "string") {
    return textKind(property, definition);
  }
  if (property.enum !== undefined) {
    return null;
  }
  if (property.type === "boolean") {
    return "checkbox";
  }
  return property.type === "number" || property.type === "integer"
    ? "number"
    : null;
}

function limitsOf({
  minLength,
  maxLength,
  minimum: min,
  maximum: max,
}: JsonSchema): Partial<TransitionField> {
  return {
    ...(minLength !== undefined && { minLength }),
    ...(maxLength !== undefined && { maxLength }),
    ...(min !== undefined && { min }),
    ...(max !== undefined && { max }),
  };
}

function optionsOf(
  { enum: choices }: JsonSchema,
  { options }: TransitionFieldDefinition,
): Partial<TransitionField> {
  return choices === undefined || options === undefined
    ? {}
    : {
        options: choices.map(String).map((value) => ({
          value,
          labelKey: options[value],
        })),
      };
}

function describedFields({
  schema,
  fields,
}: ShownInput): { name: string; field: TransitionField | null }[] {
  const { properties = {}, required = [] } = jsonSchemaOf(schema, "input");
  return Object.entries(fields).map(([name, definition]) => {
    const property = withChoices(
      withoutNull((properties[name] ?? {}) as JsonSchema),
    );
    const kind = kindOf(property, definition);
    if (kind === null) {
      return { name, field: null };
    }
    return {
      name,
      field: {
        name,
        labelKey: definition.labelKey,
        kind,
        required: required.includes(name),
        ...limitsOf(property),
        ...optionsOf(property, definition),
      },
    };
  });
}

export function hiddenField(input: ShownInput): string | undefined {
  return describedFields(input).find(({ field }) => field === null)?.name;
}

export function transitionFields(
  input: ShownInput,
): readonly TransitionField[] {
  return describedFields(input).map(({ name, field }) => {
    if (field === null) {
      throw new Error(`cannot show field ${name}; use form: "custom"`);
    }
    return field;
  });
}
