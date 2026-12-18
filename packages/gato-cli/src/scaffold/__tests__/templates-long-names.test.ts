import { describe, expect, it } from "vitest";
import { commandTemplate } from "../templates/command.js";
import { addInputSchema } from "../templates/contracts.js";
import { queryTemplate } from "../templates/query.js";
import {
  LONG_COMMAND_FILES,
  LONG_QUERY_FILES,
  PRISMA_CALL_LAYOUTS,
  QUERY_GUARD_LAYOUTS,
  QUERY_SIGNATURE_LAYOUTS,
  RESULT_TYPE_LAYOUTS,
  SCHEMA_LAYOUTS,
} from "./long-name-layouts.js";

describe("commandTemplate with long names prints what Prettier prints", () => {
  it.each(LONG_COMMAND_FILES)(
    "%o renders the exact file",
    (input, expected) => {
      expect(commandTemplate(input)).toBe(expected);
    },
  );

  it.each(RESULT_TYPE_LAYOUTS)(
    "%o lays out the result type alias",
    (input, expected) => {
      expect(commandTemplate(input)).toContain(expected);
    },
  );

  it.each(PRISMA_CALL_LAYOUTS)(
    "%o lays out the Prisma call",
    (input, expected) => {
      expect(commandTemplate(input)).toContain(expected);
    },
  );
});

describe("queryTemplate with long names prints what Prettier prints", () => {
  it.each(LONG_QUERY_FILES)("%o renders the exact file", (input, expected) => {
    expect(queryTemplate(input)).toBe(expected);
  });

  it.each(QUERY_SIGNATURE_LAYOUTS)(
    "%o lays out the signature",
    (input, expected) => {
      expect(queryTemplate(input)).toContain(expected);
    },
  );

  it.each(QUERY_GUARD_LAYOUTS)(
    "%o lays out the module access call",
    (input, expected) => {
      expect(queryTemplate(input)).toContain(expected);
    },
  );
});

describe("addInputSchema with long schema names prints what Prettier prints", () => {
  it.each(SCHEMA_LAYOUTS)("%o renders the exact file", (input, expected) => {
    expect(addInputSchema(null, input)).toBe(expected);
  });
});
