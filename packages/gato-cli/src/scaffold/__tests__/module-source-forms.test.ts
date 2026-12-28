import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { removeTempDirs, snapshotDir } from "../../__tests__/helpers.js";
import {
  expectNothingWritten,
  read,
  run,
  runGenerate,
  runOk,
} from "./archive-runner.js";
import { writeProjectFile } from "./fixture-project.js";
import { makeWorkflowProject } from "./workflow-project.js";

const FEATURE_DIR = "src/features/invoices";
const MODULE = `${FEATURE_DIR}/module.ts`;
const EVENTS = `${FEATURE_DIR}/events.ts`;
const WORKFLOWS = `${FEATURE_DIR}/workflows.ts`;
const CATALOG = `${FEATURE_DIR}/extension-points.json`;
const NEW_INVOICE = ["workflow", "invoices", "invoice"];

beforeEach(() => {
  runGenerate.mockReset();
  runGenerate.mockImplementation(async () => {});
});

afterAll(async () => {
  await removeTempDirs();
});

async function expectEdited(
  path: string,
  source: string,
  expected: string,
): Promise<void> {
  const dir = await makeWorkflowProject({ files: { [path]: source } });
  const { exitCode, stderr } = await run(dir, NEW_INVOICE);

  expect({ exitCode, stderr }).toEqual({ exitCode: 0, stderr: "" });
  expect(await read(dir, path)).toBe(expected);
}

async function expectRefused(
  path: string,
  source: string,
  linesToAdd: readonly string[],
): Promise<void> {
  const dir = await makeWorkflowProject({ files: { [path]: source } });
  const before = await snapshotDir(dir, []);
  const { exitCode, stderr } = await run(dir, NEW_INVOICE);

  expect(exitCode).toBe(1);
  expect(stderr).toContain(path);
  for (const line of linesToAdd) {
    expect(stderr).toContain(line);
  }
  expect(await snapshotDir(dir, [])).toEqual(before);
  expect(runGenerate).not.toHaveBeenCalled();
}

describe("gato new workflow: a template inside a template", () => {
  it("before the permissions keeps the roles a person gave", async () => {
    const dir = await makeWorkflowProject({
      files: {
        [MODULE]: `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  basePath: \`\${host ? \`https://\${host}\` : ""}/invoices\`,
  permissions: {
    "invoices.decide-invoice": { defaultRoles: ["owner"], labelKey: "mine" },
  },
  commands: [],
});
`,
      },
    });
    const { skipped } = await runOk(dir, NEW_INVOICE);
    const { permissions } = JSON.parse(await read(dir, CATALOG));

    expect(await read(dir, MODULE))
      .toBe(`import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  routePrefixes: ["/invoices"],
  basePath: \`\${host ? \`https://\${host}\` : ""}/invoices\`,
  permissions: {
    "invoices.decide-invoice": { defaultRoles: ["owner"], labelKey: "mine" },
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
  },
  commands: ["invoices.transition-invoice"],
});
`);
    expect(skipped).toEqual([
      {
        path: MODULE,
        reason:
          "permission invoices.decide-invoice already exists: kept its default roles owner",
      },
    ]);
    expect(permissions["invoices.decide-invoice"].description).toBe(
      "Approve or reject: invoice (default: owner)",
    );
  });

  it.each([
    [
      "an address on one line of nav",
      MODULE,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  nav: [{ href: \`\${host ? \`https://\${host}\` : ""}/x\` }],
  commands: [],
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  routePrefixes: ["/invoices"],
  nav: [{ href: \`\${host ? \`https://\${host}\` : ""}/x\` }],
  commands: ["invoices.transition-invoice"],
  permissions: {
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },
  },
});
`,
    ],
    [
      "an opening brace",
      MODULE,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  prefix: \`\${host ? \`{\` : ""}/x\`,
  commands: [],
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  routePrefixes: ["/invoices"],
  prefix: \`\${host ? \`{\` : ""}/x\`,
  commands: ["invoices.transition-invoice"],
  permissions: {
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },
  },
});
`,
    ],
    [
      "a backtick in a text",
      MODULE,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  prefix: \`a \${marks["\`"]} c\`,
  commands: [],
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  routePrefixes: ["/invoices"],
  prefix: \`a \${marks["\`"]} c\`,
  commands: ["invoices.transition-invoice"],
  permissions: {
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },
  },
});
`,
    ],
    [
      "an address in a payload",
      EVENTS,
      `import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.created": z.string().default(\`\${host ? \`https://\${host}\` : ""}\`),
});
`,
      `import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";
import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";

export const events = defineEvents({
  "invoices.created": z.string().default(\`\${host ? \`https://\${host}\` : ""}\`),
  "invoices.invoice-transitioned": statusTransitionEvent,
});
`,
    ],
  ])("reads %s", async (_name, path, source, expected) => {
    await expectEdited(path, source, expected);
  });

  it("three levels deep never adds a second list of permissions", async () => {
    const source = `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  basePath: \`\${a ? \`\${b ? \`https://\${c}\` : ""}\` : ""}/invoices\`,
  permissions: {
    "invoices.decide-invoice": { defaultRoles: ["owner"], labelKey: "mine" },
  },
  commands: [],
});
`;
    const dir = await makeWorkflowProject({ files: { [MODULE]: source } });
    const { exitCode, stderr } = await run(dir, NEW_INVOICE);
    if (exitCode === 0) {
      expect(await read(dir, MODULE))
        .toBe(`import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  routePrefixes: ["/invoices"],
  basePath: \`\${a ? \`\${b ? \`https://\${c}\` : ""}\` : ""}/invoices\`,
  permissions: {
    "invoices.decide-invoice": { defaultRoles: ["owner"], labelKey: "mine" },
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
  },
  commands: ["invoices.transition-invoice"],
});
`);
      return;
    }
    expect(stderr).toContain(MODULE);
    expect(stderr).toContain('"invoices.submit-invoice": {');
    expect(await read(dir, MODULE)).toBe(source);
  });
});

describe("gato new workflow: a comma in the arguments of a type", () => {
  it.each([
    [
      "a cast to a record",
      MODULE,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  labels: {} as Record<string, string>,
  commands: [],
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  routePrefixes: ["/invoices"],
  labels: {} as Record<string, string>,
  commands: ["invoices.transition-invoice"],
  permissions: {
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },
  },
});
`,
    ],
    [
      "a new map",
      MODULE,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  labels: new Map<string, string>(),
  commands: [],
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  routePrefixes: ["/invoices"],
  labels: new Map<string, string>(),
  commands: ["invoices.transition-invoice"],
  permissions: {
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },
  },
});
`,
    ],
    [
      "permissions with a checked type",
      MODULE,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  permissions: {
    "invoices.view": {
      defaultRoles: ["owner"],
      labelKey: "permission-view",
    },
  } satisfies Record<string, ModulePermission>,
  commands: [],
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  routePrefixes: ["/invoices"],
  permissions: {
    "invoices.view": {
      defaultRoles: ["owner"],
      labelKey: "permission-view",
    },
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },
  } satisfies Record<string, ModulePermission>,
  commands: ["invoices.transition-invoice"],
});
`,
    ],
    [
      "a payload with a record",
      EVENTS,
      `import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.created": z.custom<Record<string, number>>(),
});
`,
      `import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";
import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";

export const events = defineEvents({
  "invoices.created": z.custom<Record<string, number>>(),
  "invoices.invoice-transitioned": statusTransitionEvent,
});
`,
    ],
  ])("is read in %s", async (_name, path, source, expected) => {
    await expectEdited(path, source, expected);
  });
});

describe("gato new workflow: properties it cannot name", () => {
  it.each([
    [
      "a spread",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  commands: [],
  ...shared,
});
`,
    ],
    [
      "a getter",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  commands: [],
  get permissions() {
    return shared;
  },
});
`,
    ],
    [
      "a computed key",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  commands: [],
  [LIST]: {},
});
`,
    ],
  ])(
    "refuses a module with %s, which may hold the permissions",
    async (_name, source) => {
      await expectRefused(MODULE, source, [
        'add "workflows" to its requires array by hand',
        `    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },`,
      ]);
    },
  );

  it.each([
    [
      "a spread",
      `import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  ...sharedEvents,
  "invoices.created": z.object({}),
});
`,
    ],
    [
      "a computed key",
      `import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  [TRANSITIONED]: z.object({}),
  "invoices.created": z.object({}),
});
`,
    ],
  ])(
    "refuses an events file with %s, which may hold the event",
    async (_name, source) => {
      await expectRefused(EVENTS, source, [
        'import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";',
        '  "invoices.invoice-transitioned": statusTransitionEvent,',
      ]);
    },
  );
});

describe("gato new: a module that is not written in the call of defineModule", () => {
  const FORM = "export default defineModule({";
  const FORMS = [
    [
      "a variable",
      `import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { defineModule } from "@/shared/lib/modules/define-module";

const invoices: ModuleDef = {
  key: "invoices",
  routePrefixes: ["/invoices"],
  permissions: {
    "invoices.read": { defaultRoles: ["owner"], labelKey: "permission-read" },
  },
  commands: [],
};

export default defineModule(invoices);
`,
      `import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { defineModule } from "@/shared/lib/modules/define-module";

const invoices: ModuleDef = {
  key: "invoices",
  routePrefixes: ["/invoices"],
  permissions: {
    "invoices.read": { defaultRoles: ["owner"], labelKey: "permission-read" },
  },
  commands: ["invoices.export-list"],
};

export default defineModule(invoices);
`,
    ],
    [
      "a call with a type",
      `import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule<ModuleDef>({
  key: "invoices",
  routePrefixes: ["/invoices"],
  permissions: {
    "invoices.read": { defaultRoles: ["owner"], labelKey: "permission-read" },
  },
  commands: [],
});
`,
      `import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule<ModuleDef>({
  key: "invoices",
  routePrefixes: ["/invoices"],
  permissions: {
    "invoices.read": { defaultRoles: ["owner"], labelKey: "permission-read" },
  },
  commands: ["invoices.export-list"],
});
`,
    ],
    [
      "a plain object with a checked type",
      `import type { ModuleDef } from "@/shared/lib/modules/define-module";

export default {
  key: "invoices",
  routePrefixes: ["/invoices"],
  permissions: {
    "invoices.read": { defaultRoles: ["owner"], labelKey: "permission-read" },
  },
  commands: [],
} satisfies ModuleDef;
`,
      `import type { ModuleDef } from "@/shared/lib/modules/define-module";

export default {
  key: "invoices",
  routePrefixes: ["/invoices"],
  permissions: {
    "invoices.read": { defaultRoles: ["owner"], labelKey: "permission-read" },
  },
  commands: ["invoices.export-list"],
} satisfies ModuleDef;
`,
    ],
  ] as const;

  it.each(FORMS)(
    "a page in %s is written, or the refusal names the form to use",
    async (_name, source) => {
      const dir = await makeWorkflowProject({ files: { [MODULE]: source } });
      const before = await snapshotDir(dir, []);
      const { exitCode, stderr } = await run(dir, [
        "page",
        "invoices",
        "invoices/list",
      ]);
      if (exitCode === 0) {
        expect(await read(dir, MODULE)).toBe(source);
        expect(
          await read(dir, "src/app/[locale]/(app)/invoices/list/page.tsx"),
        ).toContain("export default");
        return;
      }
      expect(stderr).toContain(MODULE);
      expect(stderr).toContain(FORM);
      expect(await snapshotDir(dir, [])).toEqual(before);
    },
  );

  it.each(FORMS)(
    "a command in %s is added, or the refusal names the form and the key",
    async (_name, source, expected) => {
      const dir = await makeWorkflowProject({ files: { [MODULE]: source } });
      const before = await snapshotDir(dir, []);
      const { exitCode, stderr } = await run(dir, [
        "command",
        "invoices",
        "export-list",
        "--kind",
        "custom",
      ]);
      if (exitCode === 0) {
        expect(await read(dir, MODULE)).toBe(expected);
        return;
      }
      expect(stderr).toContain(MODULE);
      expect(stderr).toContain(FORM);
      expect(stderr).toContain('"invoices.export-list"');
      expect(await snapshotDir(dir, [])).toEqual(before);
    },
  );

  it.each(FORMS)(
    "a permission declared in %s is never called undeclared",
    async (_name, source, expected) => {
      const dir = await makeWorkflowProject({ files: { [MODULE]: source } });
      const before = await snapshotDir(dir, []);
      const { exitCode, stderr } = await run(dir, [
        "command",
        "invoices",
        "export-list",
        "--kind",
        "custom",
        "--permission",
        "invoices.read",
      ]);
      if (exitCode === 0) {
        expect(await read(dir, MODULE)).toBe(expected);
        return;
      }
      expect(stderr).not.toContain("is not declared");
      expect(stderr).toContain(`Cannot read permissions in ${MODULE}`);
      expect(await snapshotDir(dir, [])).toEqual(before);
    },
  );

  it.each(FORMS)(
    "a route taken in %s is refused for a new feature",
    async (_name, source) => {
      const dir = await makeWorkflowProject();
      await writeProjectFile(
        dir,
        MODULE,
        source.replace('["/invoices"]', '["/invoices", "/reports"]'),
      );
      const before = await snapshotDir(dir, []);

      expect(await run(dir, ["feature", "reports"])).toEqual({
        exitCode: 1,
        stdout: "",
        stderr:
          "Nothing was written:\n- Route /reports is already used by module invoices\n",
      });
      expect(await snapshotDir(dir, [])).toEqual(before);
    },
  );
});

describe("gato new workflow: comments around imports and expressions", () => {
  it("does not put an import inside a comment that starts behind one", async () => {
    const dir = await makeWorkflowProject({
      files: {
        [EVENTS]: `import { defineEvents } from "@/shared/lib/events/define-events";
import { z } from "zod"; /* the payload
   of an event */

export const events = defineEvents({
  "invoices.created": z.object({}),
});
`,
      },
    });
    await runOk(dir, NEW_INVOICE);

    expect([
      `import { defineEvents } from "@/shared/lib/events/define-events";
import { z } from "zod"; /* the payload
   of an event */
import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";

export const events = defineEvents({
  "invoices.created": z.object({}),
  "invoices.invoice-transitioned": statusTransitionEvent,
});
`,
      `import { defineEvents } from "@/shared/lib/events/define-events";
import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";
import { z } from "zod"; /* the payload
   of an event */

export const events = defineEvents({
  "invoices.created": z.object({}),
  "invoices.invoice-transitioned": statusTransitionEvent,
});
`,
      `import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";
import { defineEvents } from "@/shared/lib/events/define-events";
import { z } from "zod"; /* the payload
   of an event */

export const events = defineEvents({
  "invoices.created": z.object({}),
  "invoices.invoice-transitioned": statusTransitionEvent,
});
`,
    ]).toContain(await read(dir, EVENTS));
  });

  it.each([
    [
      "a line comment",
      `// The events of invoices.
import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.created": z.object({}),
});
`,
      `// The events of invoices.
import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";
import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";

export const events = defineEvents({
  "invoices.created": z.object({}),
  "invoices.invoice-transitioned": statusTransitionEvent,
});
`,
    ],
    [
      "a directive",
      `/* eslint-disable max-lines */
import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.created": z.object({}),
});
`,
      `/* eslint-disable max-lines */
import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";
import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";

export const events = defineEvents({
  "invoices.created": z.object({}),
  "invoices.invoice-transitioned": statusTransitionEvent,
});
`,
    ],
    [
      "a licence of several lines",
      `/*
 * Copyright Example
 */

import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.created": z.object({}),
});
`,
      `/*
 * Copyright Example
 */

import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";
import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";

export const events = defineEvents({
  "invoices.created": z.object({}),
  "invoices.invoice-transitioned": statusTransitionEvent,
});
`,
    ],
  ])("keeps %s at the top of the file", async (_name, source, expected) => {
    await expectEdited(EVENTS, source, expected);
  });

  it("reads a regular expression after a comment", async () => {
    await expectEdited(
      MODULE,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  pattern: /* it's */ /"{/,
  commands: [],
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  routePrefixes: ["/invoices"],
  pattern: /* it's */ /"{/,
  commands: ["invoices.transition-invoice"],
  permissions: {
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },
  },
});
`,
    );
  });
});

describe("gato new workflow: other writing styles", () => {
  it("takes requires in single quotes as done", async () => {
    await expectEdited(
      MODULE,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ['workflows'],
  routePrefixes: ["/invoices"],
  commands: [],
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ['workflows'],
  routePrefixes: ["/invoices"],
  commands: ["invoices.transition-invoice"],
  permissions: {
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },
  },
});
`,
    );
  });

  it("takes a registration that differs only in quotes as done", async () => {
    const source = `import { defineWorkflows, registered } from '@/features/workflows/register';
import { invoiceWorkflow } from './invoice-workflow';

export const workflows = defineWorkflows([
  registered({
    workflow: invoiceWorkflow,
    labelKey: 'workflow-invoice',
    event: 'invoices.invoice-transitioned',
    describe: ({ id }) => ({ label: id, href: '/invoices' }),
  }),
]);
`;

    await expectEdited(WORKFLOWS, source, source);
  });

  it("adds an import below imports without semicolons", async () => {
    await expectEdited(
      EVENTS,
      `import { z } from "zod"
import { defineEvents } from "@/shared/lib/events/define-events"

export const events = defineEvents({
  "invoices.created": z.string().transform(() => { count(); }),
});
`,
      `import { z } from "zod"
import { defineEvents } from "@/shared/lib/events/define-events"
import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";

export const events = defineEvents({
  "invoices.created": z.string().transform(() => { count(); }),
  "invoices.invoice-transitioned": statusTransitionEvent,
});
`,
    );
  });
});

const BY_HAND = {
  requires: 'add "workflows" to its requires array by hand',
  commands: 'add "invoices.transition-invoice" to its commands array by hand',
  permissions: `add these lines to its permissions by hand:
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },`,
};
const OTHER_FORM =
  "write the module as export default defineModule({ … }) with one property on each line, then run the command again, or ";

describe("gato new workflow: a module it cannot edit safely", () => {
  type Part = keyof typeof BY_HAND;

  async function expectParts(
    source: string,
    problems: readonly string[],
  ): Promise<void> {
    const dir = await makeWorkflowProject({ files: { [MODULE]: source } });

    await expectNothingWritten(
      dir,
      NEW_INVOICE,
      `Nothing was written:\n${problems.map((problem) => `- ${problem}\n`).join("")}`,
    );
  }

  it.each<[string, Part, string]>([
    [
      "commands with another indentation",
      "commands",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
    commands: [],
});
`,
    ],
    [
      "commands with a type behind the list",
      "commands",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  commands: [] as string[],
});
`,
    ],
    [
      "commands with a comment in the list",
      "commands",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  commands: [
    // none yet
  ],
});
`,
    ],
    [
      "a module without a key",
      "requires",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  commands: [],
});
`,
    ],
    [
      "a key with another indentation",
      "requires",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
    key: "invoices",
  commands: [],
});
`,
    ],
    [
      "a key that shares its line",
      "requires",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices", nav: [],
  commands: [],
});
`,
    ],
    [
      "permissions given by a variable of that name",
      "permissions",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  commands: [],
  permissions,
});
`,
    ],
    [
      "such a variable after a comparison",
      "permissions",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  commands: [],
  low: count < 5,
  permissions,
});
`,
    ],
    [
      "permissions chosen from an object",
      "permissions",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  commands: [],
  permissions: {
    eu: {},
  }[region],
});
`,
    ],
    [
      "permissions on one line",
      "permissions",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  commands: [],
  permissions: { "invoices.view": { defaultRoles: ["owner"], labelKey: "v" }, },
});
`,
    ],
    [
      "empty permissions with another indentation",
      "permissions",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  commands: [],
    permissions: {},
});
`,
    ],
  ])("refuses %s and names only %s", async (_name, part, source) => {
    await expectParts(source, [
      `Cannot edit ${part} in ${MODULE}; ${BY_HAND[part]}`,
    ]);
  });

  it.each<[string, readonly Part[], string]>([
    [
      "ends too early",
      ["requires", "commands", "permissions"],
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  commands: [],
`,
    ],
    [
      "defines two modules",
      ["requires", "commands", "permissions"],
      `import { defineModule } from "@/shared/lib/modules/define-module";

const small = defineModule({
  key: "invoices",
  commands: [],
});
const large = defineModule({
  key: "invoices",
  commands: [],
});

export default pick(small, large);
`,
    ],
    [
      "has no module",
      ["requires", "commands", "permissions"],
      `export const invoices = 1;
`,
    ],
    [
      "closes the module behind a property",
      ["requires", "permissions"],
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  commands: [], });
`,
    ],
  ])(
    "refuses a file that %s and names the form to use",
    async (_name, parts, source) => {
      await expectParts(
        source,
        parts.map(
          (part) =>
            `Cannot edit ${part} in ${MODULE}; ${OTHER_FORM}${BY_HAND[part]}`,
        ),
      );
    },
  );

  it("refuses an events file whose map closes behind an entry", async () => {
    const dir = await makeWorkflowProject({
      files: {
        [EVENTS]: `import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.created": z.object({}), });
`,
      },
    });

    await expectNothingWritten(
      dir,
      NEW_INVOICE,
      `Nothing was written:
- Cannot edit events in src/features/invoices/events.ts; add these lines by hand, with a comma after the entry before them, and run the command again:
import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";
  "invoices.invoice-transitioned": statusTransitionEvent,
`,
    );
  });
});

describe("gato new workflow: properties that are hard to tell apart", () => {
  it.each([
    [
      "a comparison beside a type with a comma",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  cache: size >= 2 ? new Map<string, string>() : null,
  commands: [],
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  cache: size >= 2 ? new Map<string, string>() : null,
  commands: ["invoices.transition-invoice"],
  permissions: {
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },
  },
});
`,
    ],
    [
      "a comparison in the last property",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  commands: [],
  short: name.length < 5,
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  commands: ["invoices.transition-invoice"],
  short: name.length < 5,
  permissions: {
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },
  },
});
`,
    ],
    [
      "permissions between two comparisons",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  commands: [],
  low: count < 5,
  permissions: {
    "invoices.decide-invoice": {
      defaultRoles: ["owner"],
      labelKey: "permission-decide-invoice",
    },
  },
  high: count > 9,
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  commands: ["invoices.transition-invoice"],
  low: count < 5,
  permissions: {
    "invoices.decide-invoice": {
      defaultRoles: ["owner"],
      labelKey: "permission-decide-invoice",
    },
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
  },
  high: count > 9,
});
`,
    ],
    [
      "permissions that hold only a comment",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  commands: [],
  permissions: {
    // none yet
  },
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  commands: ["invoices.transition-invoice"],
  permissions: {
    // none yet
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },
  },
});
`,
    ],
    [
      "permissions without a comma behind them",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  commands: [],
  permissions: {
    "invoices.view": {
      defaultRoles: ["owner"],
      labelKey: "permission-view",
    },
  }
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  commands: ["invoices.transition-invoice"],
  permissions: {
    "invoices.view": {
      defaultRoles: ["owner"],
      labelKey: "permission-view",
    },
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },
  }
});
`,
    ],
    [
      "complete permissions whose last entry has no comma",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  commands: [],
  permissions: {
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner"],
      labelKey: "permission-decide-invoice",
    }
  },
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  commands: ["invoices.transition-invoice"],
  permissions: {
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner"],
      labelKey: "permission-decide-invoice",
    }
  },
});
`,
    ],
    [
      "objects and a backtick in the code of a template",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  marks: \`\${[{ mark: 1 }, { mark: "\`" }].length} marks\`,
  commands: [],
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  marks: \`\${[{ mark: 1 }, { mark: "\`" }].length} marks\`,
  commands: ["invoices.transition-invoice"],
  permissions: {
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },
  },
});
`,
    ],
    [
      "a regular expression in the code of a template",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  mark: \`\${/[\`"{]/.test(name) ? "a" : "b"}\`,
  commands: [],
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  mark: \`\${/[\`"{]/.test(name) ? "a" : "b"}\`,
  commands: ["invoices.transition-invoice"],
  permissions: {
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },
  },
});
`,
    ],
    [
      "two divisions on one line",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  ratio: (width / (height / 2)),
  commands: [],
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  ratio: (width / (height / 2)),
  commands: ["invoices.transition-invoice"],
  permissions: {
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },
  },
});
`,
    ],
  ])("reads %s", async (_name, source, expected) => {
    await expectEdited(MODULE, source, expected);
  });

  it.each([
    [
      "a constant",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  commands: [],
  permissions: {
    "invoices.decide-invoice": DECIDE,
  },
});
`,
    ],
    [
      "an entry whose roles are the constant R",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  commands: [],
  permissions: {
    "invoices.decide-invoice": {
      labelKey: "permission-decide-invoice",
      defaultRoles: R
    },
  },
});
`,
    ],
  ])("does not guess the roles of %s", async (_name, source) => {
    const dir = await makeWorkflowProject({ files: { [MODULE]: source } });
    const { skipped } = await runOk(dir, NEW_INVOICE);

    expect(skipped).toEqual([
      {
        path: MODULE,
        reason:
          "permission invoices.decide-invoice already exists: kept its default roles as they are written there",
      },
    ]);
  });

  it("finds the model of another workflow in a template", async () => {
    await expectRefused(
      "src/features/billing/approval.ts",
      "export const approvalWorkflow = defineWorkflow({ model: `Invoice` });\n",
      ["Model Invoice already has a workflow in"],
    );
  });
});

describe("gato new command: a file without a module", () => {
  it("does not call the permission undeclared and names the form to use", async () => {
    const dir = await makeWorkflowProject({
      files: { [MODULE]: "export const invoices = 1;\n" },
    });

    await expectNothingWritten(
      dir,
      [
        "command",
        "invoices",
        "export-list",
        "--kind",
        "custom",
        "--permission",
        "invoices.read",
      ],
      `Nothing was written:
- Cannot read permissions in src/features/invoices/module.ts; write the command's permission by hand
- Cannot edit commands in src/features/invoices/module.ts; write the module as export default defineModule({ … }) with one property on each line, then run the command again, or add "invoices.export-list" to its commands array by hand
`,
    );
  });
});
