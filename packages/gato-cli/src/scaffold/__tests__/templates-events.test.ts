import { describe, expect, it } from "vitest";
import { addEventSchema } from "../templates/events.js";

const PATH = "src/features/invoices/events.ts";

const ONE_EVENT = `import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.created": z.object({ invoiceId: z.string() }),
});
`;

function add(
  previous: string | null,
  name: string,
  fields: Record<string, string> = { invoiceId: "z.string()" },
) {
  return addEventSchema(previous, { path: PATH, name, fields });
}

describe("addEventSchema", () => {
  it("starts events.ts with one event", () => {
    expect(add(null, "invoices.created")).toEqual({ next: ONE_EVENT });
  });

  it("writes an empty payload when no field is given", () => {
    expect(add(null, "invoices.reminder-sent", {})).toEqual({
      next: `import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.reminder-sent": z.object({}),
});
`,
    });
  });

  it("adds a second event after the first", () => {
    expect(add(ONE_EVENT, "invoices.deleted")).toEqual({
      next: `import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.created": z.object({ invoiceId: z.string() }),
  "invoices.deleted": z.object({ invoiceId: z.string() }),
});
`,
    });
  });

  it("adds at the end of the map, past nested objects, and keeps the code around it", () => {
    const previous = `import { z } from "zod";
import { defineEvents, userEvent } from "@/shared/lib/events/define-events";

const lineSchema = z.object({
  sku: z.string(),
});

export const events = defineEvents({
  "invoices.created": z.object({
    invoiceId: z.string(),
    lines: z.array(lineSchema.extend({ amount: z.number() })),
  }),
  "invoices.viewed": userEvent(
    z.object({
      userId: z.string(),
    }),
  ),
});

export const limits = Object.freeze({
  lines: 10,
});
`;

    expect(add(previous, "invoices.deleted")).toEqual({
      next: `import { z } from "zod";
import { defineEvents, userEvent } from "@/shared/lib/events/define-events";

const lineSchema = z.object({
  sku: z.string(),
});

export const events = defineEvents({
  "invoices.created": z.object({
    invoiceId: z.string(),
    lines: z.array(lineSchema.extend({ amount: z.number() })),
  }),
  "invoices.viewed": userEvent(
    z.object({
      userId: z.string(),
    }),
  ),
  "invoices.deleted": z.object({ invoiceId: z.string() }),
});

export const limits = Object.freeze({
  lines: 10,
});
`,
    });
  });

  it("refuses an event that is already declared", () => {
    expect(add(ONE_EVENT, "invoices.created")).toEqual({
      problem:
        "Event invoices.created is already declared in src/features/invoices/events.ts; pass --event <name>",
    });
  });

  it("does not take a longer event name for the same event", () => {
    const previous = ONE_EVENT.replace(
      "invoices.created",
      "invoices.created-by-import",
    );

    expect(add(previous, "invoices.created")).toEqual({
      next: `import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.created-by-import": z.object({ invoiceId: z.string() }),
  "invoices.created": z.object({ invoiceId: z.string() }),
});
`,
    });
  });

  it.each([
    ["an empty file", ""],
    ["a map built elsewhere", "export const events = buildEvents();\n"],
    [
      "a map passed by name",
      'import { defineEvents } from "@/shared/lib/events/define-events";\n\nexport const events = defineEvents(map);\n',
    ],
  ])("refuses to edit %s", (_case, previous) => {
    expect(add(previous, "invoices.created")).toEqual({
      problem:
        "Cannot edit events in src/features/invoices/events.ts; add invoices.created by hand",
    });
  });
});
