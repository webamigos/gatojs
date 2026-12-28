import {
  hasUnnamedProperty,
  insertBeforeClosing,
  objectsOpenedBy,
  propertyNamed,
  type SourceObject,
} from "../source-objects.js";
import {
  editKeepingLineEnds,
  type FileEdit,
  mayBind,
  viewSource,
} from "../source-text.js";
import {
  importLine,
  importsName,
  type NamedImport,
  withImports,
  ZOD_IMPORT,
} from "./contracts.js";
import { firstFitting, indented, stringProperty } from "./print-width.js";

const EVENTS_START = "export const events = defineEvents({";
const EVENTS_END = "});";
const EVENTS_OPENING = /^export const events = defineEvents\(\{(?= *\n)/gm;
const TRANSITION_EVENT_IMPORT: NamedImport = {
  name: "statusTransitionEvent",
  from: "@/features/workflows/contracts/transition.schemas",
};

function emptyEntry(key: string): string {
  return firstFitting(
    [`${key} z.object({}),`, `${key} z.object(\n    {},\n  ),`],
    `${key}\n    z.object({}),`,
  );
}

function eventEntry(
  key: string,
  fields: Readonly<Record<string, string>>,
): string {
  const properties = Object.entries(fields).map(
    ([field, schema]) => `${field}: ${schema}`,
  );
  if (properties.length === 0) {
    return emptyEntry(key);
  }
  const shape = `{ ${properties.join(", ")} }`;
  const lines = properties.map((property) => `${property},`);
  const onNextLine = firstFitting(
    [`    z.object(${shape}),`],
    `    z.object({\n${indented(lines, "      ")}\n    }),`,
  );
  return firstFitting(
    [
      `${key} z.object(${shape}),`,
      `${key} z.object({\n${indented(lines, "    ")}\n  }),`,
      `${key} z.object(\n    ${shape},\n  ),`,
      `${key} z.object(\n    {\n${indented(lines, "      ")}\n    },\n  ),`,
    ],
    `${key}\n${onNextLine}`,
  );
}

export type EventSchema =
  { fields: Readonly<Record<string, string>> } | { shared: NamedImport };

type NamedEventSchema = { name: string } & EventSchema;

function readEvents(source: string): SourceObject | undefined {
  return objectsOpenedBy(viewSource(source), EVENTS_OPENING)[0];
}

function withEvent(
  previous: string | null,
  input: NamedEventSchema,
): { next: string } | { refusal: "unreadable" | "declared" } {
  const { name } = input;
  const [entry, schemaImport] =
    "shared" in input
      ? [stringProperty(JSON.stringify(name), input.shared.name), input.shared]
      : [eventEntry(`  ${JSON.stringify(name)}:`, input.fields), ZOD_IMPORT];
  if (previous === null) {
    return {
      next: `${importLine(schemaImport)}
import { defineEvents } from "@/shared/lib/events/define-events";

${EVENTS_START}
${entry}
${EVENTS_END}
`,
    };
  }
  const events = readEvents(previous);
  if (
    events === undefined ||
    !events.endsWithComma ||
    hasUnnamedProperty(events) ||
    !previous.startsWith(EVENTS_END, events.closing)
  ) {
    return { refusal: "unreadable" };
  }
  if (propertyNamed(events, name) !== undefined) {
    return { refusal: "declared" };
  }
  const next = insertBeforeClosing(previous, events, "", `${entry}\n`);
  return next === null
    ? { refusal: "unreadable" }
    : { next: withImports(next, [schemaImport]) };
}

export function addEventSchema(
  previous: string | null,
  input: { path: string } & NamedEventSchema,
): { next: string } | { problem: string } {
  const { path, name } = input;
  const result = withEvent(previous, input);
  if ("next" in result) {
    return result;
  }
  return {
    problem:
      result.refusal === "declared"
        ? `Event ${name} is already declared in ${path}; pass --event <name>`
        : `Cannot edit events in ${path}; add ${name} by hand`,
  };
}

function transitionEventEntry(name: string): string {
  return stringProperty(JSON.stringify(name), TRANSITION_EVENT_IMPORT.name);
}

function declaresTransitionEvent(source: string, name: string): boolean {
  const events = readEvents(source);
  const declared =
    events === undefined ? undefined : propertyNamed(events, name);
  return (
    declared !== undefined &&
    source.slice(declared.value.start, declared.value.end) ===
      TRANSITION_EVENT_IMPORT.name
  );
}

function withTransitionEvent(
  source: string,
  { path, name }: { path: string; name: string },
): FileEdit {
  const imported = importsName(source, TRANSITION_EVENT_IMPORT);
  if (!imported && mayBind(source, TRANSITION_EVENT_IMPORT.name)) {
    return {
      problem: `Cannot edit events in ${path}; its ${TRANSITION_EVENT_IMPORT.name} is not the one of the module workflows. Rename it, or import it with: ${importLine(TRANSITION_EVENT_IMPORT)}`,
    };
  }
  if (declaresTransitionEvent(source, name)) {
    return { next: source };
  }
  const result = withEvent(source, { name, shared: TRANSITION_EVENT_IMPORT });
  if ("next" in result) {
    return result;
  }
  return {
    problem:
      result.refusal === "declared"
        ? `Event ${name} is already declared in ${path} with another payload; use another workflow name`
        : `Cannot edit events in ${path}; add these lines by hand, with a comma after the entry before them, and run the command again:
${importLine(TRANSITION_EVENT_IMPORT)}
${transitionEventEntry(name)}`,
  };
}

export function addTransitionEvent(
  previous: string | null,
  input: { path: string; name: string },
): FileEdit {
  return previous === null
    ? addEventSchema(null, { ...input, shared: TRANSITION_EVENT_IMPORT })
    : editKeepingLineEnds(previous, (source) =>
        withTransitionEvent(source, input),
      );
}
