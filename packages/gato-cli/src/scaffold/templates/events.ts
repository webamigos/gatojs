import { withZodImport } from "./contracts.js";
import { firstFitting, indented } from "./print-width.js";

const EVENTS_START = "export const events = defineEvents({";
const EVENTS_END = "});";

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

export function addEventSchema(
  previous: string | null,
  input: {
    path: string;
    name: string;
    fields: Readonly<Record<string, string>>;
  },
): { next: string } | { problem: string } {
  const { path, name, fields } = input;
  const key = `  ${JSON.stringify(name)}:`;
  const entry = eventEntry(key, fields);
  if (previous === null) {
    return {
      next: `import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

${EVENTS_START}
${entry}
${EVENTS_END}
`,
    };
  }
  const lines = previous.split("\n");
  const start = lines.indexOf(EVENTS_START);
  const end = lines.indexOf(EVENTS_END, start);
  if (start === -1 || lines[end - 1]?.endsWith(",") !== true) {
    return {
      problem: `Cannot edit events in ${path}; add ${name} by hand`,
    };
  }
  if (lines.slice(start, end).some((line) => line.startsWith(key))) {
    return {
      problem: `Event ${name} is already declared in ${path}; pass --event <name>`,
    };
  }
  lines.splice(end, 0, entry);
  return { next: withZodImport(lines.join("\n")) };
}
