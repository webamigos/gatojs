// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import {
  COMMANDS_WITHOUT_EVENTS,
  findCommandEventProblems,
  readProjectExceptions,
} from "@/test/command-events";

const ROOT = process.cwd();
const SRC = join(ROOT, "src");
const PROJECT_FILE = "command-events.project.json";

const COMMAND_FILE =
  "src/features/invoices/services/commands/archive-command.ts";
const WRITE_FILE = "src/features/invoices/services/commands/archive-write.ts";

type ProblemsInput = Parameters<typeof findCommandEventProblems>[0];
type SourceFile = ProblemsInput["files"][number];

function check(
  files: readonly SourceFile[],
  overrides: Partial<Omit<ProblemsInput, "files">> = {},
): string[] {
  return findCommandEventProblems({
    files,
    exceptions: new Map(),
    exceptionsLabel: "command-events.project.json",
    mode: "project",
    installedFeatures: new Set(["invoices"]),
    ...overrides,
  });
}

function checkCommand(
  source: string,
  overrides: Partial<Omit<ProblemsInput, "files">> = {},
): string[] {
  return check([{ path: COMMAND_FILE, source }], overrides);
}

const WRITES_ON_LINE_9 = `import { defineCommand } from "@/shared/lib/commands/define-command";
import { prisma } from "@/shared/lib/prisma";

const archive = defineCommand({
  key: "invoices.archive",
  module: "invoices",
  access: "module",
  run: async ({ id }, context) => {
    await prisma.invoice.updateMany({ where: { id, organizationId: context.organizationId } });
    return { success: true };
  },
});
`;

const COMMANDS_DIR = "src/features/invoices/services/commands";

function expectOneWrite(
  problems: string[],
  write: string,
  location: string,
): void {
  expect(problems).toHaveLength(1);
  expect(problems[0]).toContain(
    `command invoices.archive writes with ${write} (${location}) but declares no event.`,
  );
}

const NO_EVENT_ON_LINE_9 =
  'command invoices.archive writes with prisma.invoice.updateMany (src/features/invoices/services/commands/archive-command.ts:9) but declares no event. Declare one in src/features/invoices/events.ts named invoices.<subject>-<past tense>, such as organizations.member-added, add it to the events section of src/features/invoices/extension-points.json and to the command\'s events, then call emit("<name>", payload) after the write. If the write is not a domain change, add "invoices.archive" with a reason to command-events.project.json.';

const NEVER_EMITTED =
  'command invoices.archive declares events invoices.archived but run never emits one. Call emit("invoices.archived", payload) after the write in src/features/invoices/services/commands/archive-command.ts; a declared event that is never emitted reaches no subscriber.';

function runWith(statement: string): string {
  return `import { defineCommand } from "@/shared/lib/commands/define-command";
import { prisma } from "@/shared/lib/prisma";
import { Prisma } from "@prisma/client";

const archive = defineCommand({
  key: "invoices.archive",
  module: "invoices",
  run: async ({ id }, context) => {
    ${statement}
    return { success: true };
  },
});
`;
}

function declaring(parameters: string, statement: string): string {
  return `import { defineCommand } from "@/shared/lib/commands/define-command";
import { prisma } from "@/shared/lib/prisma";
import { announceArchive } from "@/shared/lib/announce";

const archive = defineCommand({
  key: "invoices.archive",
  module: "invoices",
  events: ["invoices.archived"],
  run: async (${parameters}) => {
    const eventName = "invoices.archived";
    await prisma.invoice.updateMany({ where: { id } });
    ${statement}
    return { success: true };
  },
});
`;
}

describe("a command that writes and declares no event", () => {
  it("in a project is reported with the write, its line, the event to declare and the project exceptions file", () => {
    expect(checkCommand(WRITES_ON_LINE_9)).toEqual([NO_EVENT_ON_LINE_9]);
  });

  it("in the GatoJS repository is sent to COMMANDS_WITHOUT_EVENTS and a human approval", () => {
    expect(
      checkCommand(WRITES_ON_LINE_9, {
        mode: "repository",
        exceptionsLabel: "COMMANDS_WITHOUT_EVENTS",
      }),
    ).toEqual([
      'command invoices.archive writes with prisma.invoice.updateMany (src/features/invoices/services/commands/archive-command.ts:9) but declares no event. Declare one in src/features/invoices/events.ts named invoices.<subject>-<past tense>, such as organizations.member-added, add it to the events section of src/features/invoices/extension-points.json and to the command\'s events, then call emit("<name>", payload) after the write. If the write is not a domain change, add "invoices.archive" with a reason to COMMANDS_WITHOUT_EVENTS in src/test/command-events.ts; a human approves the entry.',
    ]);
  });

  it.each(["events: [],", "events: [] as const,"])(
    "with %s is reported like a command without events",
    (events) => {
      expect(
        checkCommand(
          WRITES_ON_LINE_9.replace(
            '  access: "module",',
            `  access: "module", ${events}`,
          ),
        ),
      ).toEqual([NO_EVENT_ON_LINE_9]);
    },
  );

  it("passes with an exception of its key", () => {
    expect(
      checkCommand(WRITES_ON_LINE_9, {
        exceptions: new Map([["invoices.archive", "writes only a cache row"]]),
      }),
    ).toEqual([]);
  });

  it("is still reported when the exception names another command of the feature", () => {
    const other = WRITES_ON_LINE_9.replace(
      "invoices.archive",
      "invoices.cache",
    );

    expect(
      check(
        [
          { path: COMMAND_FILE, source: WRITES_ON_LINE_9 },
          {
            path: "src/features/invoices/services/commands/cache-command.ts",
            source: other,
          },
        ],
        {
          exceptions: new Map([["invoices.cache", "writes only a cache row"]]),
        },
      ),
    ).toEqual([NO_EVENT_ON_LINE_9]);
  });

  it("is reported once, with the first of its writes", () => {
    expect(
      checkCommand(
        WRITES_ON_LINE_9.replace(
          "    return { success: true };",
          "    await prisma.invoiceLine.deleteMany({ where: { invoiceId: id } });\n    return { success: true };",
        ),
      ),
    ).toEqual([NO_EVENT_ON_LINE_9]);
  });

  it("does not hide behind an emitting command of the same file", () => {
    const emitting = `
const restore = defineCommand({
  key: "invoices.restore",
  module: "invoices",
  events: ["invoices.restored"],
  run: async ({ id }, context, emit) => {
    await prisma.invoice.updateMany({ where: { id } });
    emit("invoices.restored", { invoiceId: id });
    return { success: true };
  },
});
`;

    expect(checkCommand(`${WRITES_ON_LINE_9}${emitting}`)).toEqual([
      NO_EVENT_ON_LINE_9,
    ]);
  });

  it("is found when defineCommand is imported under an alias", () => {
    expect(
      checkCommand(
        WRITES_ON_LINE_9.replace(
          "{ defineCommand }",
          "{ defineCommand as command }",
        ).replace("= defineCommand(", "= command("),
      ),
    ).toEqual([NO_EVENT_ON_LINE_9]);
  });

  it("is not a command when defineCommand comes from another module", () => {
    expect(
      checkCommand(
        WRITES_ON_LINE_9.replace(
          "@/shared/lib/commands/define-command",
          "@/shared/lib/other-commands",
        ),
      ),
    ).toEqual([]);
  });

  it("is not a command when another export of the definer module is named defineCommand", () => {
    expect(
      checkCommand(
        WRITES_ON_LINE_9.replace(
          "{ defineCommand }",
          "{ describeCommand as defineCommand }",
        ),
      ),
    ).toEqual([]);
  });

  it("is found when the definition spreads shared options", () => {
    expect(
      checkCommand(
        WRITES_ON_LINE_9.replace(
          '  key: "invoices.archive",',
          '  ...shared, key: "invoices.archive",',
        ),
      ),
    ).toEqual([NO_EVENT_ON_LINE_9]);
  });

  it("is reported when its events hold no string literal", () => {
    expect(
      checkCommand(
        WRITES_ON_LINE_9.replace(
          '  access: "module",',
          "  events: [ARCHIVED],",
        ),
      ),
    ).toEqual([NO_EVENT_ON_LINE_9]);
  });

  it.each([
    ["the shorthand run", "run", "run"],
    ["a function of the file passed by name", "archiveRow", "run: archiveRow"],
  ])("is found when run is %s", (_form, name, property) => {
    expectOneWrite(
      checkCommand(`import { defineCommand } from "@/shared/lib/commands/define-command";
import { prisma } from "@/shared/lib/prisma";
async function ${name}({ id }) {
  await prisma.invoice.updateMany({ where: { id } });
}
const archive = defineCommand({ key: "invoices.archive", ${property} });
`),
      "prisma.invoice.updateMany",
      `${COMMANDS_DIR}/archive-command.ts:4`,
    );
  });

  it("is found when run is a function imported from the same feature", () => {
    expectOneWrite(
      check([
        {
          path: COMMAND_FILE,
          source: `import { defineCommand } from "@/shared/lib/commands/define-command";
import { archiveRow } from "./archive-write";
const archive = defineCommand({ key: "invoices.archive", run: archiveRow });
`,
        },
        {
          path: WRITE_FILE,
          source: `import { prisma } from "@/shared/lib/prisma";
export async function archiveRow({ id }) {
  await prisma.invoice.updateMany({ where: { id } });
}
`,
        },
      ]),
      "prisma.invoice.updateMany",
      `${COMMANDS_DIR}/archive-write.ts:3`,
    );
  });

  it.each([
    ["a method", "async run({ id }, context) {"],
    ["a function expression", "run: async function ({ id }, context) {"],
  ])("is found when run is %s", (_form, head) => {
    expect(
      checkCommand(
        WRITES_ON_LINE_9.replace("run: async ({ id }, context) => {", head),
      ),
    ).toEqual([NO_EVENT_ON_LINE_9]);
  });
});

describe("what counts as a write", () => {
  it.each([
    ["await prisma.invoice.create({ data: {} });", "prisma.invoice.create"],
    [
      "await prisma.invoice.createMany({ data: [] });",
      "prisma.invoice.createMany",
    ],
    [
      "await prisma.invoice.createManyAndReturn({ data: [] });",
      "prisma.invoice.createManyAndReturn",
    ],
    [
      "await prisma.invoice.update({ where: { id } });",
      "prisma.invoice.update",
    ],
    [
      "await prisma.invoice.updateMany({ where: { id } });",
      "prisma.invoice.updateMany",
    ],
    [
      "await prisma.invoice.updateManyAndReturn({ where: { id } });",
      "prisma.invoice.updateManyAndReturn",
    ],
    [
      "await prisma.invoice.upsert({ where: { id } });",
      "prisma.invoice.upsert",
    ],
    [
      "await prisma.invoice.delete({ where: { id } });",
      "prisma.invoice.delete",
    ],
    [
      "await prisma.invoice.deleteMany({ where: { id } });",
      "prisma.invoice.deleteMany",
    ],
    ["await prisma.$executeRaw`DELETE FROM invoices`;", "prisma.$executeRaw"],
    [
      "await prisma.$executeRaw(Prisma.sql`DELETE FROM invoices`);",
      "prisma.$executeRaw",
    ],
    [
      'await prisma.$executeRawUnsafe("DELETE FROM invoices");',
      "prisma.$executeRawUnsafe",
    ],
    [
      "await prisma.$transaction(async (db) => { await db.invoice.update({ where: { id } }); });",
      "db.invoice.update",
    ],
    [
      "await prisma.$transaction(async (tx) => { await tx.$executeRaw`DELETE FROM invoices`; });",
      "tx.$executeRaw",
    ],
    [
      "await prisma.$transaction(async function (tx) { await tx.invoice.deleteMany({}); });",
      "tx.invoice.deleteMany",
    ],
    [
      "await prisma.$transaction([prisma.invoice.deleteMany({ where: { id } })]);",
      "prisma.invoice.deleteMany",
    ],
  ])("%s is reported as %s", (statement, write) => {
    const problems = checkCommand(runWith(statement));

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(
      `command invoices.archive writes with ${write} (src/features/invoices/services/commands/archive-command.ts:9) but declares no event.`,
    );
  });

  it.each([
    [
      "a constant of run bound to prisma",
      "const db = prisma; await db.invoice.update({ where: { id } });",
    ],
    [
      "a parameter typed TransactionClient",
      "await withStore(async (db: TransactionClient) => { await db.invoice.update({ where: { id } }); });",
    ],
    [
      "a parameter typed TransactionClient of another namespace",
      "await withStore(async (db: Billing.TransactionClient) => { await db.invoice.update({ where: { id } }); });",
    ],
  ])("a write through %s is reported", (_case, statement) => {
    expectOneWrite(
      checkCommand(runWith(statement)),
      "db.invoice.update",
      `${COMMANDS_DIR}/archive-command.ts:9`,
    );
  });

  it("a write in a named transaction callback is reported", () => {
    expectOneWrite(
      checkCommand(`import { defineCommand } from "@/shared/lib/commands/define-command";
import { prisma } from "@/shared/lib/prisma";
async function archiveRows(tx: Prisma.TransactionClient) {
  await tx.invoice.updateMany({});
}
const archive = defineCommand({
  key: "invoices.archive",
  run: async () => {
    await prisma.$transaction(archiveRows);
    return { success: true };
  },
});
`),
      "tx.invoice.updateMany",
      `${COMMANDS_DIR}/archive-command.ts:4`,
    );
  });

  it("reads are not writes", () => {
    expect(
      checkCommand(
        runWith(`await prisma.invoice.findMany({ where: { id } });
    await prisma.invoice.findFirst({ where: { id } });
    await prisma.invoice.count();
    await prisma.invoice.aggregate({ _count: true });
    await prisma.invoice.groupBy({ by: ["status"] });
    await prisma.$queryRaw\`SELECT 1\`;`),
      ),
    ).toEqual([]);
  });

  it.each([
    "cache.invoice.update({ id });",
    'createHash("sha256").update(id);',
    "drafts.delete(id);",
    "await runner.$transaction(async (tx) => { await tx.invoice.update({ id }); });",
    "await withStore(async (prisma) => { await prisma.invoice.update({ id }); });",
    "await withStore(async (cache: InvoiceCache) => { await cache.invoice.update({ id }); });",
    'prisma.$on("query", (cache) => { cache.invoice.update({ id }); });',
    "await prisma.$transaction(async (tx, cache) => { await cache.invoice.update({ id }); });",
    "report({ db: prisma }); await db.invoice.update({ id });",
  ])("%s is not a Prisma write", (statement) => {
    expect(checkCommand(runWith(statement))).toEqual([]);
  });

  it.each([
    [
      "another export of the Prisma module",
      'import { replica } from "@/shared/lib/prisma";',
      "replica",
    ],
    [
      "a prisma of another module",
      'import { prisma } from "./fake-prisma";',
      "prisma",
    ],
    [
      "a constant bound to something else",
      'import { prisma } from "@/shared/lib/prisma"; const db = cache;',
      "db",
    ],
  ])("%s is not the Prisma client", (_case, line, client) => {
    expect(
      checkCommand(
        WRITES_ON_LINE_9.replace(
          'import { prisma } from "@/shared/lib/prisma";',
          line,
        ).replace("await prisma.", `await ${client}.`),
      ),
    ).toEqual([]);
  });

  it.each([
    [
      "imported under an alias",
      'import { prisma as db } from "@/shared/lib/prisma";',
    ],
    [
      "bound to another constant",
      'import { prisma } from "@/shared/lib/prisma"; const db = prisma;',
    ],
  ])("prisma %s is followed", (_case, line) => {
    const problems = checkCommand(
      WRITES_ON_LINE_9.replace(
        'import { prisma } from "@/shared/lib/prisma";',
        line,
      ).replace("await prisma.", "await db."),
    );

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(
      "command invoices.archive writes with db.invoice.updateMany (src/features/invoices/services/commands/archive-command.ts:9) but declares no event.",
    );
  });
});

describe("how far a write is followed", () => {
  const LOCAL_HELPER = `import { defineCommand } from "@/shared/lib/commands/define-command";
import { prisma } from "@/shared/lib/prisma";
async function archiveRow(id: string) {
  await prisma.invoice.updateMany({ where: { id } });
}
const archive = defineCommand({
  key: "invoices.archive",
  module: "invoices",
  run: async ({ id }) => {
    await archiveRow(id);
    return { success: true };
  },
});
`;

  const callingArchiveRow = (importLine: string, call = "archiveRow") =>
    `import { defineCommand } from "@/shared/lib/commands/define-command";
${importLine}

const archive = defineCommand({
  key: "invoices.archive",
  module: "invoices",
  run: async ({ id }) => {
    await ${call}(id);
    return { success: true };
  },
});
`;

  const ARCHIVE_WRITE = `import { prisma } from "@/shared/lib/prisma";
export async function archiveRow(id: string) {
  await prisma.invoice.updateMany({ where: { id } });
}
`;

  const WRITE_IN_ARCHIVE_WRITE =
    "command invoices.archive writes with prisma.invoice.updateMany (src/features/invoices/services/commands/archive-write.ts:3) but declares no event.";

  it("into a local helper called from run", () => {
    const problems = checkCommand(LOCAL_HELPER);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(
      "command invoices.archive writes with prisma.invoice.updateMany (src/features/invoices/services/commands/archive-command.ts:4) but declares no event.",
    );
  });

  it("not into a local helper that run never calls", () => {
    expect(
      checkCommand(LOCAL_HELPER.replace("    await archiveRow(id);\n", "")),
    ).toEqual([]);
  });

  it("into a local helper that takes a Prisma.TransactionClient", () => {
    const problems =
      checkCommand(`import { defineCommand } from "@/shared/lib/commands/define-command";
import type { Prisma } from "@prisma/client";
async function archiveRow(db: Prisma.TransactionClient, id: string) {
  await db.invoice.update({ where: { id } });
}
const archive = defineCommand({
  key: "invoices.archive",
  module: "invoices",
  run: async ({ id }, context) => {
    await inTransaction((tx) => archiveRow(tx, id));
    return { success: true };
  },
});
`);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(
      "command invoices.archive writes with db.invoice.update (src/features/invoices/services/commands/archive-command.ts:4) but declares no event.",
    );
  });

  it.each([
    ["by name", 'import { archiveRow } from "./archive-write";', "archiveRow"],
    [
      "under an alias",
      'import { archiveRow as store } from "./archive-write";',
      "store",
    ],
  ])(
    "into an exported function of a file of the feature imported %s",
    (_case, importLine, call) => {
      const problems = check([
        { path: COMMAND_FILE, source: callingArchiveRow(importLine, call) },
        { path: WRITE_FILE, source: ARCHIVE_WRITE },
      ]);

      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain(WRITE_IN_ARCHIVE_WRITE);
    },
  );

  const PRIVATE_STORE = ARCHIVE_WRITE.replace(
    "export async function archiveRow",
    "async function store",
  );

  it.each([
    [
      "a named default export",
      `${ARCHIVE_WRITE.replace("export async", "export default async")}export async function readRow(id: string) {
  return id;
}
`,
    ],
    [
      "an anonymous default export",
      ARCHIVE_WRITE.replace(
        "export async function archiveRow(",
        "export default async function (",
      ),
    ],
    [
      "a function listed as the default export",
      `${PRIVATE_STORE}export { store as default };
`,
    ],
  ])("into %s", (_case, source) => {
    expectOneWrite(
      check([
        {
          path: COMMAND_FILE,
          source: callingArchiveRow(
            'import archiveRow from "./archive-write";',
          ),
        },
        { path: WRITE_FILE, source },
      ]),
      "prisma.invoice.updateMany",
      `${COMMANDS_DIR}/archive-write.ts:3`,
    );
  });

  it.each([
    [
      "a function called through a namespace import",
      callingArchiveRow(
        'import * as store from "./archive-write";',
        "store.archiveRow",
      ),
      ARCHIVE_WRITE,
    ],
    [
      "a function exported under another name in an export list",
      callingArchiveRow('import { archiveRow } from "./archive-write";'),
      `${PRIVATE_STORE}export { store as archiveRow };
`,
    ],
    [
      "its own feature imported by alias",
      callingArchiveRow(
        'import { archiveRow } from "@/features/invoices/services/commands/archive-write";',
      ),
      ARCHIVE_WRITE,
    ],
    [
      "an imported function past a side-effect import and an unset variable",
      callingArchiveRow(
        'import "server-only";\nimport { archiveRow } from "./archive-write";\nlet cached: string;',
      ),
      ARCHIVE_WRITE,
    ],
  ])("into %s", (_case, command, helper) => {
    expectOneWrite(
      check([
        { path: COMMAND_FILE, source: command },
        { path: WRITE_FILE, source: helper },
      ]),
      "prisma.invoice.updateMany",
      `${COMMANDS_DIR}/archive-write.ts:3`,
    );
  });

  it.each([
    "archive-write.tsx",
    "archive-write/index.ts",
    "archive-write/index.tsx",
  ])("into %s", (file) => {
    expectOneWrite(
      check([
        {
          path: COMMAND_FILE,
          source: callingArchiveRow(
            'import { archiveRow } from "./archive-write";',
          ),
        },
        { path: `${COMMANDS_DIR}/${file}`, source: ARCHIVE_WRITE },
      ]),
      "prisma.invoice.updateMany",
      `${COMMANDS_DIR}/${file}:3`,
    );
  });

  it("not into a private function that shares its name with a re-export of another file", () => {
    expect(
      check([
        {
          path: COMMAND_FILE,
          source: callingArchiveRow(
            'import { archiveRow } from "./archive-write";',
          ),
        },
        {
          path: WRITE_FILE,
          source: `${PRIVATE_STORE}export { store as archiveRow } from "../../lib/noop";
export * from "../../lib/other";
`,
        },
      ]),
    ).toEqual([]);
  });

  it("not into an imported constant passed as an argument", () => {
    expect(
      check([
        {
          path: COMMAND_FILE,
          source: callingArchiveRow(
            'import { LIMIT } from "./archive-write";',
            "log",
          ).replace("log(id)", "log(LIMIT)"),
        },
        { path: WRITE_FILE, source: "export const LIMIT = 5;\n" },
      ]),
    ).toEqual([]);
  });

  it("into an exported arrow function in a parent folder of the feature", () => {
    const problems = check([
      {
        path: COMMAND_FILE,
        source: callingArchiveRow(
          'import { archiveRow } from "../archive-store";',
        ),
      },
      {
        path: "src/features/invoices/services/archive-store.ts",
        source: ARCHIVE_WRITE.replace(
          "export async function archiveRow(id: string) {",
          "export const archiveRow = async (id: string) => {",
        ),
      },
    ]);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(
      "command invoices.archive writes with prisma.invoice.updateMany (src/features/invoices/services/archive-store.ts:3) but declares no event.",
    );
  });

  it("through two files and a private helper, even when the files import each other", () => {
    const problems = check([
      {
        path: COMMAND_FILE,
        source: callingArchiveRow(
          'import { archiveRow } from "./archive-steps";',
        ),
      },
      {
        path: "src/features/invoices/services/commands/archive-steps.ts",
        source: `import { store } from "./archive-write";
export async function archiveRow(id: string) {
  await store(id);
}
`,
      },
      {
        path: WRITE_FILE,
        source: `import { prisma } from "@/shared/lib/prisma";
import { archiveRow } from "./archive-steps";
export async function store(id: string) {
  if (id === "") { await archiveRow(id); }
  await persist(id);
}
async function persist(id: string) {
  await prisma.invoice.updateMany({ where: { id } });
}
`,
      },
    ]);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(
      "command invoices.archive writes with prisma.invoice.updateMany (src/features/invoices/services/commands/archive-write.ts:8) but declares no event.",
    );
  });

  it("ends on a cycle of files that never writes", () => {
    expect(
      check([
        {
          path: COMMAND_FILE,
          source: callingArchiveRow(
            'import { archiveRow } from "./archive-steps";',
          ),
        },
        {
          path: "src/features/invoices/services/commands/archive-steps.ts",
          source: `import { store } from "./archive-write";
export async function archiveRow(id: string): Promise<void> {
  await store(id);
}
`,
        },
        {
          path: WRITE_FILE,
          source: `import { archiveRow } from "./archive-steps";
export async function store(id: string): Promise<void> {
  await archiveRow(id);
}
`,
        },
      ]),
    ).toEqual([]);
  });

  it("not into a function the imported file has but run does not call", () => {
    expect(
      check([
        {
          path: COMMAND_FILE,
          source: callingArchiveRow(
            'import { readRow } from "./archive-write";',
            "readRow",
          ),
        },
        {
          path: WRITE_FILE,
          source: `${ARCHIVE_WRITE}export async function readRow(id: string) {
  return prisma.invoice.findFirst({ where: { id } });
}
`,
        },
      ]),
    ).toEqual([]);
  });

  it.each([
    [
      "shared code",
      "@/shared/lib/fixture-write",
      "src/shared/lib/fixture-write.ts",
    ],
    [
      "another feature by alias",
      "@/features/billing/services/fixture-write",
      "src/features/billing/services/fixture-write.ts",
    ],
    [
      "another feature by relative path",
      "../../../billing/services/fixture-write",
      "src/features/billing/services/fixture-write.ts",
    ],
  ])("not into %s", (_case, specifier, path) => {
    expect(
      check([
        {
          path: COMMAND_FILE,
          source: callingArchiveRow(
            `import { archiveRow } from "${specifier}";`,
          ),
        },
        { path, source: ARCHIVE_WRITE },
      ]),
    ).toEqual([]);
  });
});

describe("known limits: writes this test does not see", () => {
  const PRISMA_IMPORT = 'import { prisma } from "@/shared/lib/prisma";';
  const PRIVATE_STORE = `${PRISMA_IMPORT}
async function store(id: string) {
  await prisma.invoice.updateMany({ where: { id } });
}
`;

  it.each([
    [
      "a constant exported as default",
      `${PRIVATE_STORE}export default store;\n`,
    ],
    [
      "an arrow function exported as default",
      `${PRISMA_IMPORT}
export default async (id: string) => {
  await prisma.invoice.updateMany({ where: { id } });
};
`,
    ],
  ])("%s", (_limit, source) => {
    expect(
      check([
        {
          path: COMMAND_FILE,
          source: runWith("await archiveRow(id);").replace(
            PRISMA_IMPORT,
            'import archiveRow from "./archive-write";',
          ),
        },
        { path: WRITE_FILE, source },
      ]),
    ).toEqual([]);
  });

  it.each([
    'export { archiveRow } from "../archive-write";\n',
    'export * from "../archive-write";\n',
  ])("a helper re-exported by an index.ts with %s", (source) => {
    expect(
      check([
        {
          path: COMMAND_FILE,
          source: runWith("await archiveRow(id);").replace(
            PRISMA_IMPORT,
            'import { archiveRow } from "./store";',
          ),
        },
        { path: `${COMMANDS_DIR}/store/index.ts`, source },
        {
          path: WRITE_FILE,
          source: PRIVATE_STORE.replace(
            "async function store",
            "export async function archiveRow",
          ),
        },
      ]),
    ).toEqual([]);
  });

  it.each([
    [
      "bracket access",
      'await prisma["invoice"].updateMany({ where: { id } });',
    ],
    [
      "a cast client",
      "await (prisma as Db).invoice.updateMany({ where: { id } });",
    ],
    [
      "a destructured transaction parameter",
      "await prisma.$transaction(async ({ invoice }) => { await invoice.updateMany({ where: { id } }); });",
    ],
  ])("%s", (_limit, statement) => {
    expect(checkCommand(runWith(statement))).toEqual([]);
  });

  it("a helper that is a method of an object", () => {
    expect(
      checkCommand(
        runWith("await store.save(id);").replace(
          PRISMA_IMPORT,
          `${PRISMA_IMPORT}
const store = {
  async save(id: string) {
    await prisma.invoice.updateMany({ where: { id } });
  },
};`,
        ),
      ),
    ).toEqual([]);
  });
});

describe("a command this test cannot read", () => {
  const IMPORTS = `import { defineCommand } from "@/shared/lib/commands/define-command";
import { prisma } from "@/shared/lib/prisma";
`;
  const WRITE = "await prisma.invoice.updateMany({ where: { id } });";

  const UNREADABLE_KEY_ON_LINE_4 =
    'a defineCommand call has no key this test can read (src/features/invoices/services/commands/archive-command.ts:4). Pass an object literal with key as a string literal, such as "invoices.archive".';
  const UNREADABLE_RUN_ON_LINE_4 =
    "command invoices.archive has a run this test cannot read (src/features/invoices/services/commands/archive-command.ts:4). Write run as a function in this file or import one from the same feature.";

  const EXCEPTION = new Map([["invoices.archive", "writes only a cache row"]]);

  const UNREADABLE_KEYS = [
    ["no argument", "defineCommand();"],
    ["a definition passed by name", "defineCommand(definition);"],
    ["a definition built by a call", "defineCommand(buildDefinition());"],
    [
      "no key",
      `defineCommand({\n  module: "invoices",\n  run: async ({ id }) => { ${WRITE} },\n});`,
    ],
    [
      "a key held by a constant",
      `defineCommand({\n  key: KEY,\n  run: async ({ id }) => { ${WRITE} },\n});`,
    ],
    [
      "a shorthand key",
      `defineCommand({\n  key,\n  run: async ({ id }) => { ${WRITE} },\n});`,
    ],
    [
      "a key built from a variable",
      "defineCommand({\n  key: `${FEATURE}.archive`,\n  run: async ({ id }) => { " +
        WRITE +
        " },\n});",
    ],
  ] as const;

  it.each(UNREADABLE_KEYS)("is reported for %s", (_case, call) => {
    expect(checkCommand(`${IMPORTS}\nconst archive = ${call}\n`)).toEqual([
      UNREADABLE_KEY_ON_LINE_4,
    ]);
  });

  it("is reported at the line of each call", () => {
    expect(
      checkCommand(`${IMPORTS}
defineCommand();
defineCommand(definition);
`),
    ).toEqual([
      UNREADABLE_KEY_ON_LINE_4,
      'a defineCommand call has no key this test can read (src/features/invoices/services/commands/archive-command.ts:5). Pass an object literal with key as a string literal, such as "invoices.archive".',
    ]);
  });

  it("is reported for an unreadable key when an exception names the command", () => {
    expect(
      check(
        [
          {
            path: COMMAND_FILE,
            source: `${IMPORTS}
const archive = defineCommand({ key: KEY, run: async ({ id }) => { ${WRITE} } });
`,
          },
          {
            path: `${COMMANDS_DIR}/silent-command.ts`,
            source: WRITES_ON_LINE_9,
          },
        ],
        { exceptions: EXCEPTION },
      ),
    ).toEqual([UNREADABLE_KEY_ON_LINE_4]);
  });

  const UNREADABLE_RUNS = [
    [
      "is missing",
      '\nconst archive = defineCommand({ key: "invoices.archive" });',
    ],
    [
      "is wrapped in a call",
      `\nconst archive = defineCommand({\n  key: "invoices.archive",\n  run: withRetry(async ({ id }) => { ${WRITE} }),\n});`,
    ],
    [
      "is imported from outside the feature",
      'import { archiveRow } from "@/shared/lib/archive-row";\nconst archive = defineCommand({ key: "invoices.archive", run: archiveRow });',
    ],
    [
      "is imported from another feature",
      'import { archiveRow } from "@/features/billing/services/archive-row";\nconst archive = defineCommand({ key: "invoices.archive", run: archiveRow });',
    ],
    [
      "names nothing in the file",
      '\nconst archive = defineCommand({ key: "invoices.archive", run: archiveRow });',
    ],
    [
      "is unreadable and an event is declared",
      `\nconst archive = defineCommand({\n  key: "invoices.archive",\n  events: ["invoices.archived"],\n  run: withRetry(async ({ id }) => { ${WRITE} }),\n});`,
    ],
  ] as const;

  it.each(UNREADABLE_RUNS)("is reported when run %s", (_case, source) => {
    expect(checkCommand(`${IMPORTS}${source}\n`)).toEqual([
      UNREADABLE_RUN_ON_LINE_4,
    ]);
  });

  it.each(UNREADABLE_RUNS)(
    "passes with an exception of its key when run %s",
    (_case, source) => {
      expect(
        checkCommand(`${IMPORTS}${source}\n`, { exceptions: EXCEPTION }),
      ).toEqual([]);
    },
  );
});

describe("a command that writes and declares an event", () => {
  it("is reported when run never emits it", () => {
    expect(checkCommand(declaring("{ id }, context", ""))).toEqual([
      NEVER_EMITTED,
    ]);
  });

  it("is reported with every declared event and the first one to emit", () => {
    expect(
      checkCommand(
        declaring("{ id }, context, emit", "").replace(
          'events: ["invoices.archived"],',
          'events: ["invoices.closed", "invoices.archived"],',
        ),
      ),
    ).toEqual([
      'command invoices.archive declares events invoices.closed, invoices.archived but run never emits one. Call emit("invoices.closed", payload) after the write in src/features/invoices/services/commands/archive-command.ts; a declared event that is never emitted reaches no subscriber.',
    ]);
  });

  it.each([
    [
      "emits a name it does not declare",
      "{ id }, context, emit",
      'emit("invoices.deleted", { invoiceId: id });',
    ],
    [
      "passes the name to another function",
      "{ id }, context, emit",
      'announceArchive("invoices.archived", { invoiceId: id });',
    ],
    [
      "calls a method named emit of another object",
      "{ id }, context, emit",
      'bus.emit("invoices.archived", { invoiceId: id });',
    ],
    [
      "calls an emit that is not the third parameter of run",
      "{ id }, context",
      'emit("invoices.archived", { invoiceId: id });',
    ],
    [
      "calls its second parameter",
      "{ id }, emit, announce",
      'emit("invoices.archived", { invoiceId: id });',
    ],
  ])("is reported when run %s", (_case, parameters, statement) => {
    expect(checkCommand(declaring(parameters, statement))).toEqual([
      NEVER_EMITTED,
    ]);
  });

  it("is told to use a literal when the emitted name is a variable", () => {
    expect(
      checkCommand(
        declaring(
          "{ id }, context, emit",
          "emit(eventName, { invoiceId: id });",
        ),
      ),
    ).toEqual([
      "command invoices.archive emits an event whose name is not a string literal (src/features/invoices/services/commands/archive-command.ts:12). Write the name as a string literal from events so this test can read it.",
    ]);
  });

  it.each([
    [
      "the third parameter has another name",
      "{ id }, context, announce",
      'announce("invoices.archived", { invoiceId: id });',
    ],
    [
      "the emit has the tx options",
      "{ id }, context, emit",
      'await emit("invoices.archived", { invoiceId: id }, { tx });',
    ],
    [
      "the emit is inside a transaction",
      "{ id }, context, emit",
      'await prisma.$transaction(async (tx) => { await emit("invoices.archived", { invoiceId: id }, { tx }); });',
    ],
    [
      "the emit is in a callback given to a helper",
      "{ id }, context, emit",
      'await applyArchive({ onApplied: (tx) => emit("invoices.archived", { invoiceId: id }, { tx }) });',
    ],
    [
      "the emit is conditional",
      "{ id }, context, emit",
      'if (id !== "") { emit("invoices.archived", { invoiceId: id }); }',
    ],
  ])("passes when %s", (_case, parameters, statement) => {
    expect(checkCommand(declaring(parameters, statement))).toEqual([]);
  });

  it("passes with one of several events emitted and events marked as const", () => {
    expect(
      checkCommand(
        declaring(
          "{ id }, context, emit",
          'emit("invoices.archived", { invoiceId: id });',
        ).replace(
          'events: ["invoices.archived"],',
          'events: ["invoices.closed", "invoices.archived"] as const,',
        ),
      ),
    ).toEqual([]);
  });
});

describe("how far an emit is followed", () => {
  const HELPER_IMPORT = 'import { archiveRow } from "./archive-write";';

  const callingHelper = (call: string, helper = HELPER_IMPORT) =>
    `import { defineCommand } from "@/shared/lib/commands/define-command";
${helper}

const archive = defineCommand({
  key: "invoices.archive",
  module: "invoices",
  events: ["invoices.archived"],
  run: async ({ id }, context, emit) => {
    ${call}
    return { success: true };
  },
});
`;

  const writingInRun = (source: string) =>
    source
      .replace(
        HELPER_IMPORT,
        `${HELPER_IMPORT}\nimport { prisma } from "@/shared/lib/prisma";`,
      )
      .replace(
        "    return { success: true };",
        "    await prisma.invoice.updateMany({ where: { id } });\n    return { success: true };",
      );

  const helperFile = (parameters: string, statement: string) =>
    `import { prisma } from "@/shared/lib/prisma";
export async function archiveRow(${parameters}) {
  await prisma.invoice.updateMany({ where: { id } });
  ${statement}
}
`;

  const checkHelper = (call: string, parameters: string, statement: string) =>
    check([
      { path: COMMAND_FILE, source: callingHelper(call) },
      { path: WRITE_FILE, source: helperFile(parameters, statement) },
    ]);

  it.each([
    [
      "an imported helper writes and emits",
      "await archiveRow(id, emit);",
      "id: string, emit: Emit",
      'emit("invoices.archived", { invoiceId: id });',
    ],
    [
      "the helper has another name for the emitter",
      "await archiveRow(emit, id);",
      "announce: Emit, id: string",
      'announce("invoices.archived", { invoiceId: id });',
    ],
    [
      "the helper is called and emits inside a transaction",
      "await inTransaction((tx) => archiveRow(tx, id, emit));",
      "tx: Prisma.TransactionClient, id: string, emit: Emit",
      'await emit("invoices.archived", { invoiceId: id }, { tx });',
    ],
    [
      "the emitter is given with a type assertion",
      "await archiveRow(id, emit as Emit);",
      "id: string, emit: Emit",
      'emit("invoices.archived", { invoiceId: id });',
    ],
    [
      "only the second call gives the emitter to the parameter that is called",
      "await archiveRow(emit, log); await archiveRow(log, emit);",
      "a: Emit, b: Emit",
      'b("invoices.archived", {});',
    ],
  ])("passes when %s", (_case, call, parameters, statement) => {
    expect(checkHelper(call, parameters, statement)).toEqual([]);
  });

  it.each([
    [
      "a function",
      `async function archiveRow(id: string, emit: Emit) {
  await prisma.invoice.updateMany({ where: { id } });
  emit("invoices.archived", { invoiceId: id });
}`,
    ],
    [
      "an arrow function",
      `const archiveRow = async (id: string, emit: Emit) => {
  await prisma.invoice.updateMany({ where: { id } });
  emit("invoices.archived", { invoiceId: id });
};`,
    ],
  ])("passes when %s of the same file writes and emits", (_case, helper) => {
    expect(
      checkCommand(
        callingHelper(
          "await archiveRow(id, emit);",
          `import { prisma } from "@/shared/lib/prisma";\n${helper}`,
        ),
      ),
    ).toEqual([]);
  });

  it("passes when the helper gives its emitter to another helper that emits", () => {
    expect(
      check([
        {
          path: COMMAND_FILE,
          source: callingHelper("await archiveRow(id, emit);"),
        },
        {
          path: WRITE_FILE,
          source: `${helperFile("id: string, emit: Emit", "announceRow(emit, id);")}function announceRow(announce: Emit, id: string) {
  announce("invoices.archived", { invoiceId: id });
}
`,
        },
      ]),
    ).toEqual([]);
  });

  it.each([
    [
      "gets the emitter and does not call it",
      "await archiveRow(id, emit);",
      "id: string, emit: Emit",
      "",
    ],
    [
      "calls a parameter that is not the emitter",
      "await archiveRow(id, emit, log);",
      "id: string, emit: Emit, log: Log",
      'log("invoices.archived", { invoiceId: id });',
    ],
    [
      "calls an emit of its own that run does not give it",
      "await archiveRow(id);",
      "id: string",
      'emit("invoices.archived", { invoiceId: id });',
    ],
    [
      "has a parameter named emit and gets another function for it",
      "await archiveRow(id, log);",
      "id: string, emit: Emit",
      'emit("invoices.archived", { invoiceId: id });',
    ],
    [
      "emits a name the command does not declare",
      "await archiveRow(id, emit);",
      "id: string, emit: Emit",
      'emit("invoices.deleted", { invoiceId: id });',
    ],
  ])("reports a helper that %s", (_case, call, parameters, statement) => {
    expect(checkHelper(call, parameters, statement)).toEqual([NEVER_EMITTED]);
  });

  it("names the file and the line of a helper that emits a name that is not a literal", () => {
    expect(
      checkHelper(
        "await archiveRow(id, emit);",
        "id: string, emit: Emit",
        "emit(NAME, {});",
      ),
    ).toEqual([
      "command invoices.archive emits an event whose name is not a string literal (src/features/invoices/services/commands/archive-write.ts:4). Write the name as a string literal from events so this test can read it.",
    ]);
  });

  it("reports a helper that emits when run never calls it", () => {
    expect(
      check([
        {
          path: COMMAND_FILE,
          source: writingInRun(callingHelper("await notify(id, emit);")),
        },
        {
          path: WRITE_FILE,
          source: helperFile(
            "id: string, emit: Emit",
            'emit("invoices.archived", { invoiceId: id });',
          ),
        },
      ]),
    ).toEqual([NEVER_EMITTED]);
  });

  it("ends on helpers that give the emitter to each other and never emit", () => {
    expect(
      check([
        {
          path: COMMAND_FILE,
          source: callingHelper("await archiveRow(id, emit);"),
        },
        {
          path: WRITE_FILE,
          source: `${helperFile("id: string, emit: Emit", "await again(id, emit);")}async function again(id: string, emit: Emit) {
  await archiveRow(id, emit);
}
`,
        },
      ]),
    ).toEqual([NEVER_EMITTED]);
  });

  it("does not follow the emitter into another feature", () => {
    expect(
      check([
        {
          path: COMMAND_FILE,
          source: writingInRun(
            callingHelper(
              "await archiveRow(id, emit);",
              'import { prisma } from "@/shared/lib/prisma";\nimport { archiveRow } from "@/features/billing/services/archive-write";',
            ),
          ),
        },
        {
          path: "src/features/billing/services/archive-write.ts",
          source: helperFile(
            "id: string, emit: Emit",
            'emit("invoices.archived", { invoiceId: id });',
          ),
        },
      ]),
    ).toEqual([NEVER_EMITTED]);
  });
});

describe("stale exceptions", () => {
  const START_IMPERSONATION = {
    path: "src/features/users/services/commands/start-command.ts",
    source: `import { defineCommand } from "@/shared/lib/commands/define-command";
import { prisma } from "@/shared/lib/prisma";

const start = defineCommand({
  key: "users.start-impersonation",
  module: "users",
  events: ["users.impersonation-started"],
  run: async ({ userId }, context, emit) => {
    await prisma.session.create({ data: { userId } });
    emit("users.impersonation-started", { userId });
    return { success: true };
  },
});
`,
  };
  const REPOSITORY = {
    mode: "repository",
    exceptionsLabel: "COMMANDS_WITHOUT_EVENTS",
  } as const;

  it("an entry of a command that emits a declared event now is stale", () => {
    expect(
      check([START_IMPERSONATION], {
        ...REPOSITORY,
        exceptions: new Map([["users.start-impersonation", "a reason"]]),
        installedFeatures: new Set(["users"]),
      }),
    ).toEqual([
      "COMMANDS_WITHOUT_EVENTS entry users.start-impersonation is stale: the command emits users.impersonation-started now. Remove the entry.",
    ]);
  });

  it("an entry of a command that emits several events names them all", () => {
    expect(
      checkCommand(
        declaring(
          "{ id }, context, emit",
          'emit("invoices.closed", {}); emit("invoices.archived", {});',
        ).replace(
          'events: ["invoices.archived"],',
          'events: ["invoices.closed", "invoices.archived"],',
        ),
        { exceptions: new Map([["invoices.archive", "a reason"]]) },
      ),
    ).toEqual([
      "command-events.project.json entry invoices.archive is stale: the command emits invoices.closed, invoices.archived now. Remove the entry.",
    ]);
  });

  it("an entry of a silent command is not stale because another command emits", () => {
    expect(
      check(
        [
          { path: COMMAND_FILE, source: WRITES_ON_LINE_9 },
          {
            path: `${COMMANDS_DIR}/restore-command.ts`,
            source: declaring(
              "{ id }, context, emit",
              'emit("invoices.archived", { invoiceId: id });',
            ).replace('key: "invoices.archive"', 'key: "invoices.restore"'),
          },
        ],
        { exceptions: new Map([["invoices.archive", "a reason"]]) },
      ),
    ).toEqual([]);
  });

  it("an entry of an installed feature without such a command is stale", () => {
    expect(
      check([], {
        ...REPOSITORY,
        exceptions: new Map([["ghost.cmd", "a reason"]]),
        installedFeatures: new Set(["ghost"]),
      }),
    ).toEqual([
      "COMMANDS_WITHOUT_EVENTS entry ghost.cmd is stale: no command has this key. Remove the entry.",
    ]);
  });

  it("an entry of a feature that is not installed is skipped", () => {
    expect(
      check([], {
        ...REPOSITORY,
        exceptions: new Map([["ghost.cmd", "a reason"]]),
        installedFeatures: new Set(["users"]),
      }),
    ).toEqual([]);
  });

  it("an entry of the project file is named by that file", () => {
    expect(
      check([], {
        mode: "project",
        exceptionsLabel: "command-events.project.json",
        exceptions: new Map([["ghost.cmd", "a reason"]]),
        installedFeatures: new Set(["ghost"]),
      }),
    ).toEqual([
      "command-events.project.json entry ghost.cmd is stale: no command has this key. Remove the entry.",
    ]);
  });
});

describe("command-events.project.json", () => {
  it.each(["project", "repository"] as const)(
    "may be missing in a %s",
    (mode) => {
      const { exceptions, problems } = readProjectExceptions(null, mode);

      expect(problems).toEqual([]);
      expect([...exceptions]).toEqual([]);
    },
  );

  it("gives the exceptions of a project with their reasons", () => {
    const { exceptions, problems } = readProjectExceptions(
      '{ "commandsWithoutEvents": { "invoices.archive": "writes only a cache row", "billing.sync": "copies a provider row" } }',
      "project",
    );

    expect(problems).toEqual([]);
    expect([...exceptions]).toEqual([
      ["invoices.archive", "writes only a cache row"],
      ["billing.sync", "copies a provider row"],
    ]);
  });

  it.each(['""', '"  "', "null", "7"])(
    "refuses the reason %s and grants no exception",
    (reason) => {
      const { exceptions, problems } = readProjectExceptions(
        `{ "commandsWithoutEvents": { "invoices.archive": ${reason} } }`,
        "project",
      );

      expect(problems).toEqual([
        'command-events.project.json: commandsWithoutEvents["invoices.archive"] needs a reason',
      ]);
      expect([...exceptions]).toEqual([]);
    },
  );

  it.each([
    [
      "*",
      'command-events.project.json: "*" is not a command key; list each command',
    ],
    [
      "invoices.*",
      'command-events.project.json: "invoices.*" is not a command key; list each command',
    ],
  ])("refuses the wildcard %s and grants no exception", (key, problem) => {
    const { exceptions, problems } = readProjectExceptions(
      `{ "commandsWithoutEvents": { "${key}": "all" } }`,
      "project",
    );

    expect(problems).toEqual([problem]);
    expect([...exceptions]).toEqual([]);
  });

  it.each(["{ not json", "[]", "null", '{ "commandsWithoutEvents": ["a.b"] }'])(
    "reports the unreadable content %s once, by file name, instead of throwing",
    (source) => {
      const { exceptions, problems } = readProjectExceptions(source, "project");

      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain("command-events.project.json");
      expect([...exceptions]).toEqual([]);
    },
  );

  it("is refused in the GatoJS repository, valid or not, and grants no exception", () => {
    const { exceptions, problems } = readProjectExceptions(
      '{ "commandsWithoutEvents": { "invoices.archive": "writes only a cache row" } }',
      "repository",
    );

    expect(problems).toEqual([
      "command-events.project.json is for projects; in the GatoJS repository add the entry to COMMANDS_WITHOUT_EVENTS with a reason",
    ]);
    expect([...exceptions]).toEqual([]);
  });
});

function sourceFiles(dir: string): SourceFile[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "__tests__" ? [] : sourceFiles(path);
    }
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
      ? [
          {
            path: relative(ROOT, path).replaceAll("\\", "/"),
            source: readFileSync(path, "utf8"),
          },
        ]
      : [];
  });
}

describe("the commands of this repository", () => {
  const files = sourceFiles(SRC);
  const mode = existsSync(join(ROOT, "gato/gato.json"))
    ? "repository"
    : "project";
  const projectFile = join(ROOT, PROJECT_FILE);
  const project = readProjectExceptions(
    existsSync(projectFile) ? readFileSync(projectFile, "utf8") : null,
    mode,
  );
  const installedFeatures = new Set(
    readdirSync(join(SRC, "features"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name),
  );
  const exceptionsLabel =
    mode === "repository" ? "COMMANDS_WITHOUT_EVENTS" : PROJECT_FILE;

  it("each command that changes data declares and emits an event, or has a reason not to", () => {
    expect([
      ...project.problems,
      ...findCommandEventProblems({
        files,
        exceptions: new Map([
          ...COMMANDS_WITHOUT_EVENTS,
          ...project.exceptions,
        ]),
        exceptionsLabel,
        mode,
        installedFeatures,
      }),
    ]).toEqual([]);
  });

  it("GatoJS itself has one exception, with a reason", () => {
    expect([...COMMANDS_WITHOUT_EVENTS]).toEqual([
      [
        "users.start-impersonation",
        "better-auth creates the impersonation session (auth.api.impersonateUser) and users.impersonation-started is emitted at that edge (src/shared/lib/auth/impersonation-emit.ts); the only Prisma write in run deletes the half-created session when the start fails",
      ],
    ]);
  });

  it("without the exception the same scan finds the write of users.start-impersonation", () => {
    const found = findCommandEventProblems({
      files,
      exceptions: new Map(),
      exceptionsLabel,
      mode,
      installedFeatures,
    }).filter((problem) =>
      problem.startsWith("command users.start-impersonation "),
    );

    expect(found).toHaveLength(1);
    expect(found[0]).toContain(
      "writes with prisma.session.deleteMany (src/features/users/services/commands/start-impersonation-command.ts:",
    );
  });

  it("the scan sees users.set-role write through its helpers when its events are removed", () => {
    const path =
      "src/features/users/services/commands/set-user-role-command.ts";
    const withoutEvents = files.map((file) =>
      file.path === path
        ? {
            path,
            source: file.source.replace(
              '  events: ["users.role-changed"],\n',
              "",
            ),
          }
        : file,
    );

    const found = findCommandEventProblems({
      files: withoutEvents,
      exceptions: COMMANDS_WITHOUT_EVENTS,
      exceptionsLabel,
      mode,
      installedFeatures,
    }).filter((problem) => problem.startsWith("command users.set-role "));

    expect(found).toHaveLength(1);
    expect(found[0]).toContain("command users.set-role writes with tx.");
  });
});
