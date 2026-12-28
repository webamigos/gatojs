import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { removeTempDirs, snapshotDir } from "../../__tests__/helpers.js";
import { read, run, runGenerate, runOk } from "./archive-runner.js";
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

async function expectEditOrRefusal(
  path: string,
  source: string,
  expected: string,
  lineToAdd: string,
): Promise<void> {
  const dir = await makeWorkflowProject({ files: { [path]: source } });
  const before = await snapshotDir(dir, []);
  const { exitCode, stderr } = await run(dir, NEW_INVOICE);
  if (exitCode === 0) {
    expect(await read(dir, path)).toBe(expected);
    return;
  }
  expect(stderr).toContain(path);
  expect(stderr).toContain(lineToAdd);
  expect(await snapshotDir(dir, [])).toEqual(before);
}

async function decidePermission(source: string) {
  const dir = await makeWorkflowProject({ files: { [MODULE]: source } });
  const { skipped } = await runOk(dir, NEW_INVOICE);
  const { permissions } = JSON.parse(await read(dir, CATALOG));
  return {
    skipped,
    description: permissions["invoices.decide-invoice"].description,
  };
}

describe("gato new workflow: an entry in single quotes", () => {
  it("keeps the permission and its roles, and adds no second one", async () => {
    const dir = await makeWorkflowProject({
      files: {
        [MODULE]: `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  commands: [],
  permissions: {
    'invoices.decide-invoice': {
      defaultRoles: ['owner'],
      labelKey: 'permission-decide-invoice',
    },
  },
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
  commands: ["invoices.transition-invoice"],
  permissions: {
    'invoices.decide-invoice': {
      defaultRoles: ['owner'],
      labelKey: 'permission-decide-invoice',
    },
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
  },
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

  it("keeps the event, and adds no second one", async () => {
    const source = `import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  'invoices.invoice-transitioned': statusTransitionEvent,
});
`;
    const dir = await makeWorkflowProject({ files: { [EVENTS]: source } });
    await runOk(dir, NEW_INVOICE);

    expect(await read(dir, EVENTS)).toBe(source);
  });

  it("links a record to the route prefix", async () => {
    const dir = await makeWorkflowProject({
      files: {
        [MODULE]: `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ['/bills'],
  commands: [],
});
`,
      },
    });
    await runOk(dir, NEW_INVOICE);

    expect(await read(dir, WORKFLOWS)).toContain('href: "/bills"');
  });
});

describe("gato new workflow: an object above the module that looks like it", () => {
  it("adds the command to the module only", async () => {
    const dir = await makeWorkflowProject({
      files: {
        [MODULE]: `import { defineModule } from "@/shared/lib/modules/define-module";

const PRESET = {
  commands: [],
};

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  commands: [],
});
`,
      },
    });
    await runOk(dir, NEW_INVOICE);

    expect(await read(dir, MODULE))
      .toBe(`import { defineModule } from "@/shared/lib/modules/define-module";

const PRESET = {
  commands: [],
};

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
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
`);
  });

  it("does not take a permission of that object for one of the module", async () => {
    expect(
      await decidePermission(`import { defineModule } from "@/shared/lib/modules/define-module";

const PRESET = {
  permissions: {
    "invoices.decide-invoice": {
      defaultRoles: ["guest"],
      labelKey: "permission-decide-invoice",
    },
  },
};

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  commands: [],
});
`),
    ).toEqual({
      skipped: [],
      description: "Approve or reject: invoice (default: owner, admin)",
    });
  });

  it("reports the permission of the module below it", async () => {
    expect(
      await decidePermission(`import { defineModule } from "@/shared/lib/modules/define-module";

const PRESET = {
  permissions: {
    "invoices.view": {
      defaultRoles: ["owner"],
      labelKey: "permission-view",
    },
  },
};

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  commands: [],
  permissions: {
    "invoices.decide-invoice": {
      defaultRoles: ["owner"],
      labelKey: "permission-decide-invoice",
    },
  },
});
`),
    ).toEqual({
      skipped: [
        {
          path: MODULE,
          reason:
            "permission invoices.decide-invoice already exists: kept its default roles owner",
        },
      ],
      description: "Approve or reject: invoice (default: owner)",
    });
  });

  it("links a record to the route prefix of the module", async () => {
    const dir = await makeWorkflowProject({
      files: {
        [MODULE]: `import { defineModule } from "@/shared/lib/modules/define-module";

const PRESET = {
  routePrefixes: ["/other"],
};

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  commands: [],
});
`,
      },
    });
    await runOk(dir, NEW_INVOICE);

    expect(await read(dir, WORKFLOWS)).toContain('href: "/invoices"');
  });
});

describe("gato new workflow: a last entry without a comma and a comment behind it", () => {
  it.each([
    [
      "the last event",
      EVENTS,
      `import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.created": statusTransitionEvent
  // first, second,
});
`,
      `import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.created": statusTransitionEvent,
  // first, second,
  "invoices.invoice-transitioned": statusTransitionEvent,
});
`,
      '"invoices.invoice-transitioned": statusTransitionEvent,',
    ],
    [
      "the last permission",
      MODULE,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  commands: [],
  permissions: {
    "invoices.view": {
      defaultRoles: ["owner"],
      labelKey: "permission-view",
    }
    // first, second,
  },
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  routePrefixes: ["/invoices"],
  commands: ["invoices.transition-invoice"],
  permissions: {
    "invoices.view": {
      defaultRoles: ["owner"],
      labelKey: "permission-view",
    },
    // first, second,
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
      '"invoices.decide-invoice": {',
    ],
    [
      "the last property of the module",
      MODULE,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  commands: [],
  routePrefixes: ["/invoices"]
  // first, second,
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  commands: ["invoices.transition-invoice"],
  routePrefixes: ["/invoices"],
  // first, second,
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
      '"invoices.decide-invoice": {',
    ],
  ])(
    "after %s it writes a valid file, or refuses and gives the lines",
    async (_name, path, source, expected, lineToAdd) => {
      await expectEditOrRefusal(path, source, expected, lineToAdd);
    },
  );
});

describe("gato new workflow: code in a comment", () => {
  it.each([
    [
      "requires",
      MODULE,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  /*
  requires: ["numbering"],
  */
  routePrefixes: ["/invoices"],
  commands: [],
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  /*
  requires: ["numbering"],
  */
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
      '"workflows"',
    ],
    [
      "the key of the module",
      MODULE,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  /*
  key: "old",
  */
  key: "invoices",
  routePrefixes: ["/invoices"],
  commands: [],
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  /*
  key: "old",
  */
  key: "invoices",
  requires: ["workflows"],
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
      '"workflows"',
    ],
    [
      "commands",
      MODULE,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  /*
  commands: [],
  */
  commands: [],
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  routePrefixes: ["/invoices"],
  /*
  commands: [],
  */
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
      '"invoices.transition-invoice"',
    ],
    [
      "permissions",
      MODULE,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  /*
  permissions: {
    "invoices.view": {
      defaultRoles: ["owner"],
      labelKey: "permission-view",
    },
  },
  */
  commands: [],
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  routePrefixes: ["/invoices"],
  /*
  permissions: {
    "invoices.view": {
      defaultRoles: ["owner"],
      labelKey: "permission-view",
    },
  },
  */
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
      '"invoices.decide-invoice": {',
    ],
    [
      "the permission of the workflow",
      MODULE,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  commands: [],
  permissions: {
    /*
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },
    */
    "invoices.view": {
      defaultRoles: ["owner"],
      labelKey: "permission-view",
    },
  },
});
`,
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  routePrefixes: ["/invoices"],
  commands: ["invoices.transition-invoice"],
  permissions: {
    /*
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },
    */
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
  },
});
`,
      '"invoices.decide-invoice": {',
    ],
    [
      "the map of events",
      EVENTS,
      `import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";
import { defineEvents } from "@/shared/lib/events/define-events";

/*
export const events = defineEvents({
  "invoices.old": statusTransitionEvent,
});
*/
export const events = defineEvents({
  "invoices.created": statusTransitionEvent,
});
`,
      `import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";
import { defineEvents } from "@/shared/lib/events/define-events";

/*
export const events = defineEvents({
  "invoices.old": statusTransitionEvent,
});
*/
export const events = defineEvents({
  "invoices.created": statusTransitionEvent,
  "invoices.invoice-transitioned": statusTransitionEvent,
});
`,
      '"invoices.invoice-transitioned": statusTransitionEvent,',
    ],
  ])("does not take %s in a comment for the real one", async (...row) => {
    const [, path, source, expected, lineToAdd] = row;

    await expectEditOrRefusal(path, source, expected, lineToAdd);
  });

  it.each([
    [
      "a line comment above the roles",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  commands: [],
  permissions: {
    "invoices.decide-invoice": {
      // defaultRoles: ["guest"],
      defaultRoles: ["owner"],
      labelKey: "permission-decide-invoice",
    },
  },
});
`,
      "owner",
      "Approve or reject: invoice (default: owner)",
    ],
    [
      "a line comment above a constant",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  commands: [],
  permissions: {
    "invoices.decide-invoice": {
      // defaultRoles: ["guest"],
      defaultRoles: DECIDERS,
      labelKey: "permission-decide-invoice",
    },
  },
});
`,
      "as they are written there",
      "Approve or reject: invoice",
    ],
    [
      "a block comment above the roles",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  commands: [],
  permissions: {
    "invoices.decide-invoice": {
      /* defaultRoles: ["guest"], */
      defaultRoles: ["owner"],
      labelKey: "permission-decide-invoice",
    },
  },
});
`,
      "owner",
      "Approve or reject: invoice (default: owner)",
    ],
    [
      "a block comment above a constant",
      `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  routePrefixes: ["/invoices"],
  commands: [],
  permissions: {
    "invoices.decide-invoice": {
      /* defaultRoles: ["guest"], */
      defaultRoles: DECIDERS,
      labelKey: "permission-decide-invoice",
    },
  },
});
`,
      "as they are written there",
      "Approve or reject: invoice",
    ],
  ])(
    "does not report the default roles in %s",
    async (_name, source, roles, description) => {
      expect(await decidePermission(source)).toEqual({
        skipped: [
          {
            path: MODULE,
            reason: `permission invoices.decide-invoice already exists: kept its default roles ${roles}`,
          },
        ],
        description,
      });
    },
  );
});
