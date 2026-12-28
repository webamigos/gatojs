import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { parseStateFile } from "../../manifest/state.js";
import { addPermissions, addRequirement } from "../module-file.js";
import { addManifestEntries } from "../state-edit.js";
import { FEATURE_MODULE, MODULE_WITH_PERMISSION } from "./data-project.js";
import { FIXTURE_STATE } from "./fixture-project.js";
import { withWindowsLineEnds } from "./workflow-project.js";

const KEY_LINE = '  key: "notes",\n';

function nextOf(result: { next: string } | { problem: string }): string {
  if (!("next" in result)) {
    throw new Error(`expected an edit, got: ${result.problem}`);
  }
  return result.next;
}

function moduleRequiring(requires: string): string {
  return FEATURE_MODULE.replace(KEY_LINE, `${KEY_LINE}${requires}`);
}

describe("addRequirement", () => {
  it("writes requires after the key of a module without it", () => {
    expect(nextOf(addRequirement(FEATURE_MODULE, "workflows"))).toBe(
      moduleRequiring('  requires: ["workflows"],\n'),
    );
  });

  it("appends to the modules already required", () => {
    expect(
      nextOf(
        addRequirement(
          moduleRequiring('  requires: ["numbering"],\n'),
          "workflows",
        ),
      ),
    ).toBe(moduleRequiring('  requires: ["numbering", "workflows"],\n'));
  });

  it("fills an empty list", () => {
    expect(
      nextOf(addRequirement(moduleRequiring("  requires: [],\n"), "workflows")),
    ).toBe(moduleRequiring('  requires: ["workflows"],\n'));
  });

  it("changes nothing when the module is already required", () => {
    const source = moduleRequiring('  requires: ["workflows", "numbering"],\n');

    expect(nextOf(addRequirement(source, "workflows"))).toBe(source);
  });

  it("does not take a longer name for the module", () => {
    expect(
      nextOf(
        addRequirement(
          moduleRequiring('  requires: ["workflows-pro"],\n'),
          "workflows",
        ),
      ),
    ).toBe(moduleRequiring('  requires: ["workflows-pro", "workflows"],\n'));
  });

  it.each([
    ["a constant", moduleRequiring("  requires: REQUIRED,\n")],
    ["a spread", moduleRequiring('  requires: [...BASE, "numbering"],\n')],
    ["a module without defineModule", 'export default { key: "notes" };\n'],
  ])("refuses %s and names the module to add", (_name, source) => {
    expect(addRequirement(source, "workflows")).toEqual({
      problem: expect.stringContaining('"workflows"'),
    });
  });

  test.prop([fc.stringMatching(/^[a-z][a-z0-9]{1,12}(-[a-z0-9]{1,8})?$/)])(
    "adds a module once, and a second call changes nothing",
    (name) => {
      const once = nextOf(addRequirement(FEATURE_MODULE, name));

      expect(once).toContain(`  requires: ["${name}"],\n`);
      expect(nextOf(addRequirement(once, name))).toBe(once);
    },
  );
});

const MANAGE = {
  "notes.manage": {
    defaultRoles: ["owner", "admin"],
    labelKey: "permission-manage",
  },
};

const SUBMIT = {
  "notes.submit-note": {
    defaultRoles: ["owner", "admin", "member"],
    labelKey: "permission-submit-note",
  },
};

const MODULE_WITH_TWO_PERMISSIONS = MODULE_WITH_PERMISSION.replace(
  "  },\n});\n",
  `    "notes.submit-note": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-note",
    },
  },
});
`,
);

describe("addPermissions", () => {
  it("writes permissions at the end of a module without them", () => {
    expect(nextOf(addPermissions(FEATURE_MODULE, MANAGE))).toBe(
      MODULE_WITH_PERMISSION,
    );
  });

  it("writes several permissions in the given order", () => {
    expect(
      nextOf(addPermissions(FEATURE_MODULE, { ...MANAGE, ...SUBMIT })),
    ).toBe(MODULE_WITH_TWO_PERMISSIONS);
  });

  it("appends to the permissions already declared", () => {
    expect(nextOf(addPermissions(MODULE_WITH_PERMISSION, SUBMIT))).toBe(
      MODULE_WITH_TWO_PERMISSIONS,
    );
  });

  it("appends to permissions that stand before other properties", () => {
    const before = `  permissions: {
    "notes.manage": {
      defaultRoles: ["owner"],
      labelKey: "permission-manage",
    },
  },
  commands: [],
`;
    const after = `  permissions: {
    "notes.manage": {
      defaultRoles: ["owner"],
      labelKey: "permission-manage",
    },
    "notes.submit-note": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-note",
    },
  },
  commands: [],
`;

    expect(
      nextOf(
        addPermissions(
          FEATURE_MODULE.replace("  commands: [],\n", before),
          SUBMIT,
        ),
      ),
    ).toBe(FEATURE_MODULE.replace("  commands: [],\n", after));
  });

  it("keeps a permission the module already declares, with its own roles", () => {
    const source = MODULE_WITH_PERMISSION.replace(
      '["owner", "admin"]',
      '["owner"]',
    );

    expect(nextOf(addPermissions(source, MANAGE))).toBe(source);
  });

  it("breaks a label longer than 80 columns as Prettier does", () => {
    const name = "abcdefghij-abcdefghij-abcdefghij-abcdefghij-abcdef";

    expect(
      nextOf(
        addPermissions(FEATURE_MODULE, {
          [`notes.submit-${name}`]: {
            defaultRoles: ["owner"],
            labelKey: `permission-submit-${name}`,
          },
        }),
      ),
    ).toContain(
      `    "notes.submit-${name}": {
      defaultRoles: ["owner"],
      labelKey:
        "permission-submit-${name}",
    },
`,
    );
  });

  it.each([
    [
      "a constant",
      FEATURE_MODULE.replace("});\n", "  permissions: PERMISSIONS,\n});\n"),
    ],
    ["a module without defineModule", 'export default { key: "notes" };\n'],
  ])("refuses %s and gives the lines to add", (_name, source) => {
    const result = addPermissions(source, SUBMIT);

    expect(result).toEqual({
      problem: expect.stringContaining('"notes.submit-note"'),
    });
    expect(result).toEqual({
      problem: expect.stringContaining(
        'defaultRoles: ["owner", "admin", "member"]',
      ),
    });
  });
});

describe("the forms of a module file", () => {
  it.each([
    ["ends with } as const);", "} as const);\n"],
    ["ends with }) as const;", "}) as const;\n"],
  ])("a file that %s takes a requirement and permissions", (_name, end) => {
    const withEnd = (source: string) => source.replace(/\}\);\n$/, end);

    expect(nextOf(addPermissions(withEnd(FEATURE_MODULE), MANAGE))).toBe(
      withEnd(MODULE_WITH_PERMISSION),
    );
    expect(nextOf(addRequirement(withEnd(FEATURE_MODULE), "workflows"))).toBe(
      withEnd(moduleRequiring('  requires: ["workflows"],\n')),
    );
  });

  it("a Windows file keeps its line ends", () => {
    expect(
      nextOf(addPermissions(withWindowsLineEnds(FEATURE_MODULE), MANAGE)),
    ).toBe(withWindowsLineEnds(MODULE_WITH_PERMISSION));
    expect(
      nextOf(
        addPermissions(withWindowsLineEnds(MODULE_WITH_PERMISSION), SUBMIT),
      ),
    ).toBe(withWindowsLineEnds(MODULE_WITH_TWO_PERMISSIONS));
    expect(
      nextOf(addRequirement(withWindowsLineEnds(FEATURE_MODULE), "workflows")),
    ).toBe(
      withWindowsLineEnds(moduleRequiring('  requires: ["workflows"],\n')),
    );
  });
});

describe("addManifestEntries with requires", () => {
  const state = () => parseStateFile(JSON.stringify(FIXTURE_STATE));
  const requiresOf = (next: ReturnType<typeof state>) =>
    next.projectModules.notes?.manifest.requires;

  it("adds a required module and keeps the files", () => {
    const next = addManifestEntries(state(), "notes", {
      requires: ["workflows"],
    });

    expect(requiresOf(next)).toEqual(["workflows"]);
    expect(next.projectModules.notes?.manifest.files).toEqual([
      "src/features/notes/**",
    ]);
  });

  it("appends to other required modules, and never adds one twice", () => {
    const once = addManifestEntries(state(), "notes", {
      requires: ["numbering"],
    });
    const twice = addManifestEntries(once, "notes", {
      requires: ["numbering", "workflows"],
    });

    expect(requiresOf(twice)).toEqual(["numbering", "workflows"]);
  });

  it("keeps the required modules when only files are added", () => {
    const once = addManifestEntries(state(), "notes", {
      requires: ["workflows"],
    });

    expect(
      requiresOf(addManifestEntries(once, "notes", { files: ["x/**"] })),
    ).toEqual(["workflows"]);
  });
});

describe("a module file it must not damage", () => {
  const REQUIRE_BY_HAND = 'add "workflows" to its requires array by hand';
  const MODULE_FORM =
    "write the module as export default defineModule({ … }) with one property on each line, then run the command again, or ";
  const MANAGE_BY_HAND = `add these lines to its permissions by hand:
    "notes.manage": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-manage",
    },`;

  it.each([
    [
      "is exported by name",
      FEATURE_MODULE.replace(
        "export default defineModule({",
        "const notes = defineModule({",
      ).concat("\nexport default notes;\n"),
    ],
    [
      "ends in another way",
      FEATURE_MODULE.replace(/\}\);\n$/, "} satisfies ModuleInput);\n"),
    ],
  ])("refuses a module that %s", (_name, source) => {
    expect(addRequirement(source, "workflows")).toEqual({
      problem: `${MODULE_FORM}${REQUIRE_BY_HAND}`,
    });
    expect(addPermissions(source, MANAGE)).toEqual({
      problem: `${MODULE_FORM}${MANAGE_BY_HAND}`,
    });
  });

  it("leaves an object above the module alone", () => {
    const withPreset = (source: string) =>
      source.replace(
        "export default",
        'const HOME = {\n  key: "home",\n};\n\nexport default',
      );

    expect(
      nextOf(addRequirement(withPreset(FEATURE_MODULE), "workflows")),
    ).toBe(withPreset(moduleRequiring('  requires: ["workflows"],\n')));
  });

  it("fills an empty permissions object", () => {
    expect(
      nextOf(
        addPermissions(
          FEATURE_MODULE.replace("});\n", "  permissions: {},\n});\n"),
          MANAGE,
        ),
      ),
    ).toBe(MODULE_WITH_PERMISSION);
  });

  it.each([
    [
      "the last property",
      FEATURE_MODULE.replace("  commands: [],\n", "  commands: []\n"),
    ],
    [
      "the last permission",
      MODULE_WITH_PERMISSION.replace("    },\n  },\n});", "    }\n  },\n});"),
    ],
  ])("refuses when %s has no comma after it", (_name, source) => {
    expect(addPermissions(source, SUBMIT)).toEqual({
      problem: `add these lines to its permissions by hand:
    "notes.submit-note": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-note",
    },`,
    });
  });

  it("puts the object of a permission with a very long key on its own line", () => {
    const key =
      "quarterly-regional-customer-service-invoices.submit-credit-note-correction";

    expect(
      nextOf(
        addPermissions(FEATURE_MODULE, {
          [key]: { defaultRoles: ["owner"], labelKey: "permission-submit" },
        }),
      ),
    ).toBe(
      FEATURE_MODULE.replace(
        "});\n",
        `  permissions: {
    "quarterly-regional-customer-service-invoices.submit-credit-note-correction":
      {
        defaultRoles: ["owner"],
        labelKey: "permission-submit",
      },
  },
});
`,
      ),
    );
  });
});
