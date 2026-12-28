import { describe, expect, it } from "vitest";
import { commandTemplate } from "../templates/command.js";
import { addInputSchema } from "../templates/contracts.js";
import { addEventSchema } from "../templates/events.js";
import { queryTemplate } from "../templates/query.js";
import {
  definitionTemplate,
  registrationEntry,
  transitionCommandTemplate,
  wiringTestTemplate,
  workflowNames,
} from "../templates/workflow.js";
import {
  CUSTOM_EMIT_LAYOUTS,
  EMIT_LAYOUTS,
  EVENT_FILES,
  EVENTS_PROPERTY_LAYOUTS,
  LONG_COMMAND_FILES,
  LONG_QUERY_FILES,
  PRISMA_CALL_LAYOUTS,
  QUERY_GUARD_LAYOUTS,
  QUERY_SIGNATURE_LAYOUTS,
  REGISTRATION_ENTRIES,
  RESULT_TYPE_LAYOUTS,
  SCHEMA_LAYOUTS,
  TRANSITION_RUN_LAYOUTS,
  WIRING_TEST_LAYOUTS,
  WORKFLOW_DEFINITION_LAYOUTS,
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

  it.each(EVENTS_PROPERTY_LAYOUTS)(
    "%o lays out the events property",
    (input, expected) => {
      expect(commandTemplate(input)).toContain(expected);
    },
  );

  it.each([...EMIT_LAYOUTS, ...CUSTOM_EMIT_LAYOUTS])(
    "%o lays out the emit call",
    (input, expected) => {
      expect(commandTemplate(input)).toContain(expected);
    },
  );
});

describe("addEventSchema with long event names prints what Prettier prints", () => {
  it.each(EVENT_FILES)("%o renders the exact file", (input, expected) => {
    expect(addEventSchema(null, input)).toEqual({ next: expected });
  });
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

describe("the workflow templates with long names print what Prettier prints", () => {
  it.each(WORKFLOW_DEFINITION_LAYOUTS)(
    "%j lays out the definition",
    ([feature, name], { start, end }) => {
      const definition = definitionTemplate(
        workflowNames(feature, name),
        "CreditNote",
      );

      expect(definition).toContain(`\n\n${start}`);
      expect(definition.slice(-end.length)).toBe(end);
    },
  );

  it.each(TRANSITION_RUN_LAYOUTS)(
    "%j lays out the call of runTransition",
    ([feature, name], expected) => {
      expect(transitionCommandTemplate(workflowNames(feature, name))).toContain(
        expected,
      );
    },
  );

  it.each(REGISTRATION_ENTRIES)(
    "%j lays out the registration",
    ([feature, name], expected) => {
      expect(
        registrationEntry(workflowNames(feature, name), `/${feature}`),
      ).toBe(expected);
    },
  );

  it.each(WIRING_TEST_LAYOUTS)(
    "%j lays out the wiring test",
    ([feature, name], expected) => {
      expect(wiringTestTemplate(workflowNames(feature, name))).toContain(
        expected,
      );
    },
  );
});
