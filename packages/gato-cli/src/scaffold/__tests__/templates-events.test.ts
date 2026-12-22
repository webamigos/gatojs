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

  it("imports zod after the last import when the file does not import it", () => {
    const previous = `import { defineEvents } from "@/shared/lib/events/define-events";
import { paidSchema } from "./schemas";

export const events = defineEvents({
  "invoices.paid": paidSchema,
});
`;

    expect(add(previous, "invoices.created")).toEqual({
      next: `import { defineEvents } from "@/shared/lib/events/define-events";
import { paidSchema } from "./schemas";
import { z } from "zod";

export const events = defineEvents({
  "invoices.paid": paidSchema,
  "invoices.created": z.object({ invoiceId: z.string() }),
});
`,
    });
  });

  it.each([
    [
      "z alone",
      `import {
  z,
} from "zod";`,
    ],
    [
      "z after a type",
      `import {
  type ZodType,
  z,
} from "zod";`,
    ],
    [
      "z before a type, without a trailing comma",
      `import {
  z,
  type ZodType
} from "zod";`,
    ],
  ])("keeps one import of z when a multiline import has %s", (_case, zod) => {
    expect(
      add(
        `${zod}
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.paid": z.object({}),
});
`,
        "invoices.created",
      ),
    ).toEqual({
      next: `${zod}
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.paid": z.object({}),
  "invoices.created": z.object({ invoiceId: z.string() }),
});
`,
    });
  });

  it.each([
    [
      "from zod has no z",
      `import {
  type ZodType,
  ZodError,
} from "zod";`,
    ],
    [
      "from zod has z under another name",
      `import {
  z as zod,
} from "zod";`,
    ],
    [
      "of another module follows an import of zod types",
      `import type { ZodType } from "zod";
import {
  a,
} from "./schemas";`,
    ],
  ])("imports z when a multiline import %s", (_case, imports) => {
    expect(
      add(
        `import { defineEvents } from "@/shared/lib/events/define-events";
${imports}

export const events = defineEvents({
  "invoices.paid": paidSchema,
});
`,
        "invoices.created",
      ),
    ).toEqual({
      next: `import { defineEvents } from "@/shared/lib/events/define-events";
${imports}
import { z } from "zod";

export const events = defineEvents({
  "invoices.paid": paidSchema,
  "invoices.created": z.object({ invoiceId: z.string() }),
});
`,
    });
  });

  it("adds an event whose name is a key of another object in the file", () => {
    const previous = `import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

const labels = {
  "invoices.created": "Created",
};

export const events = defineEvents({
  "invoices.paid": z.object({ invoiceId: z.string() }),
});
`;

    expect(add(previous, "invoices.created")).toEqual({
      next: `import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

const labels = {
  "invoices.created": "Created",
};

export const events = defineEvents({
  "invoices.paid": z.object({ invoiceId: z.string() }),
  "invoices.created": z.object({ invoiceId: z.string() }),
});
`,
    });
  });

  it("separates several payload fields with commas", () => {
    expect(
      add(null, "invoices.created", {
        invoiceId: "z.string()",
        total: "z.number()",
      }),
    ).toEqual({
      next: `import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.created": z.object({ invoiceId: z.string(), total: z.number() }),
});
`,
    });
  });

  it("puts the schema on its own line after a 66-character name", () => {
    expect(
      add(
        null,
        "invoices.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      ),
    ).toEqual({
      next: `import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa":
    z.object({ invoiceId: z.string() }),
});
`,
    });
  });

  it("breaks the schema open when a 65-character name has a 60-character field", () => {
    expect(
      add(
        null,
        "invoices.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        {
          ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff:
            "z.string()",
        },
      ),
    ).toEqual({
      next: `import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa": z.object(
    {
      ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff: z.string(),
    },
  ),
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
    ["an empty map", "export const events = defineEvents({\n});\n"],
    [
      "a map without a trailing comma",
      'export const events = defineEvents({\n  "invoices.paid": z.object({})\n});\n',
    ],
    [
      "a map closed with a cast",
      'export const events = defineEvents({\n  "invoices.paid": paid,\n} as const);\n',
    ],
    [
      "a map of another builder in a file without a final newline",
      'export const events = buildEvents({\n  "invoices.paid": paid,\n});',
    ],
  ])("refuses to edit %s", (_case, previous) => {
    expect(add(previous, "invoices.created")).toEqual({
      problem:
        "Cannot edit events in src/features/invoices/events.ts; add invoices.created by hand",
    });
  });
});
