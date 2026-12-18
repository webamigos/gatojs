import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { addCommandKey, declaredPermissions } from "../module-file.js";
import { FEATURE_MODULE, MODULE_WITH_PERMISSION } from "./data-project.js";

const HEAD = `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "notes",
  nav: [],
  routePrefixes: ["/notes"],
`;

const TAIL = "});\n";

function moduleWith(commandsLines: string): string {
  return `${HEAD}${commandsLines}${TAIL}`;
}

const ONE_COMMAND = moduleWith('  commands: ["notes.create-note"],\n');

const TWO_COMMANDS = moduleWith(
  '  commands: ["notes.create-note", "notes.delete-note"],\n',
);

const THREE_COMMANDS_BROKEN = moduleWith(
  '  commands: [\n    "notes.create-note",\n    "notes.delete-note",\n    "notes.archive-notes-older-than-a-year",\n  ],\n',
);

function nextOf(result: { next: string } | { problem: string }): string {
  if (!("next" in result)) {
    throw new Error(`expected an edit, got: ${result.problem}`);
  }
  return result.next;
}

function expectProblem(result: { next: string } | { problem: string }) {
  expect(result).toHaveProperty("problem");
  expect(result).not.toHaveProperty("next");
  expect(typeof (result as { problem: unknown }).problem).toBe("string");
}

describe("addCommandKey", () => {
  it("fills the empty commands array the feature kind writes", () => {
    expect(nextOf(addCommandKey(FEATURE_MODULE, "notes.create-note"))).toBe(
      FEATURE_MODULE.replace(
        "  commands: [],\n",
        '  commands: ["notes.create-note"],\n',
      ),
    );
  });

  it("appends to a one-line array that still fits in 80 columns", () => {
    expect(nextOf(addCommandKey(ONE_COMMAND, "notes.delete-note"))).toBe(
      TWO_COMMANDS,
    );
  });

  it("breaks the array into one item per line when the one-line form is longer than 80 columns", () => {
    expect(
      nextOf(
        addCommandKey(TWO_COMMANDS, "notes.archive-notes-older-than-a-year"),
      ),
    ).toBe(THREE_COMMANDS_BROKEN);
  });

  it("keeps the array on one line when it is exactly 80 columns wide", () => {
    expect(
      nextOf(
        addCommandKey(
          ONE_COMMAND,
          "notes.abcdefghij-abcdefghij-abcdefghij-abc",
        ),
      ),
    ).toBe(
      moduleWith(
        '  commands: ["notes.create-note", "notes.abcdefghij-abcdefghij-abcdefghij-abc"],\n',
      ),
    );
  });

  it("breaks the array when it would be 81 columns wide", () => {
    expect(
      nextOf(
        addCommandKey(
          ONE_COMMAND,
          "notes.abcdefghij-abcdefghij-abcdefghij-abcd",
        ),
      ),
    ).toBe(
      moduleWith(
        '  commands: [\n    "notes.create-note",\n    "notes.abcdefghij-abcdefghij-abcdefghij-abcd",\n  ],\n',
      ),
    );
  });

  it("appends to an array that is already one item per line", () => {
    expect(
      nextOf(addCommandKey(THREE_COMMANDS_BROKEN, "notes.restore-note")),
    ).toBe(
      moduleWith(
        '  commands: [\n    "notes.create-note",\n    "notes.delete-note",\n    "notes.archive-notes-older-than-a-year",\n    "notes.restore-note",\n  ],\n',
      ),
    );
  });

  it("returns the source unchanged when the key is already in a one-line array", () => {
    expect(nextOf(addCommandKey(TWO_COMMANDS, "notes.create-note"))).toBe(
      TWO_COMMANDS,
    );
  });

  it("returns the source unchanged when the key is already in a broken array", () => {
    expect(
      nextOf(addCommandKey(THREE_COMMANDS_BROKEN, "notes.delete-note")),
    ).toBe(THREE_COMMANDS_BROKEN);
  });

  it("does not treat a key that only starts like the new one as present", () => {
    expect(nextOf(addCommandKey(ONE_COMMAND, "notes.create"))).toBe(
      moduleWith('  commands: ["notes.create-note", "notes.create"],\n'),
    );
  });

  it("keeps the rest of the module untouched", () => {
    const next = nextOf(
      addCommandKey(MODULE_WITH_PERMISSION, "notes.create-note"),
    );
    expect(next).toBe(
      MODULE_WITH_PERMISSION.replace(
        "  commands: [],\n",
        '  commands: ["notes.create-note"],\n',
      ),
    );
  });

  it("refuses commands that point to a constant", () => {
    expectProblem(
      addCommandKey(moduleWith("  commands: COMMANDS,\n"), "notes.create-note"),
    );
  });

  it("refuses an array that spreads another array", () => {
    expectProblem(
      addCommandKey(
        moduleWith('  commands: [...BASE_COMMANDS, "notes.create-note"],\n'),
        "notes.delete-note",
      ),
    );
  });

  it("refuses an array that holds a non-literal item", () => {
    expectProblem(
      addCommandKey(
        moduleWith('  commands: ["notes.create-note", DELETE_KEY],\n'),
        "notes.delete-note",
      ),
    );
  });

  it("refuses a module without a commands property", () => {
    expectProblem(addCommandKey(moduleWith(""), "notes.create-note"));
  });
});

const kebabName = fc
  .stringMatching(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/)
  .filter((name) => name.length >= 2 && name.length <= 50);

function occurrences(text: string, part: string): number {
  return text.split(part).length - 1;
}

describe("addCommandKey properties", () => {
  test.prop([
    kebabName,
    fc.constantFrom(
      FEATURE_MODULE,
      ONE_COMMAND,
      TWO_COMMANDS,
      THREE_COMMANDS_BROKEN,
    ),
  ])(
    "adds a key exactly once and a second call changes nothing",
    (name, source) => {
      const key = `notes.${name}`;
      const once = nextOf(addCommandKey(source, key));
      expect(occurrences(once, `"${key}"`)).toBe(1);
      expect(nextOf(addCommandKey(once, key))).toBe(once);
    },
  );

  test.prop([kebabName.filter((name) => name !== "create-note")])(
    "keeps every key that was already declared",
    (name) => {
      const once = nextOf(addCommandKey(TWO_COMMANDS, `notes.${name}`));
      expect(occurrences(once, '"notes.create-note"')).toBe(1);
      expect(occurrences(once, '"notes.delete-note"')).toBe(1);
    },
  );
});

describe("declaredPermissions", () => {
  it("lists nothing for a module without permissions", () => {
    expect(declaredPermissions(FEATURE_MODULE)).toEqual([]);
  });

  it("lists the keys of the permissions object", () => {
    expect(declaredPermissions(MODULE_WITH_PERMISSION)).toEqual([
      "notes.manage",
    ]);
  });

  it("lists every key in order and none of the nested values", () => {
    const source = MODULE_WITH_PERMISSION.replace(
      "  },\n});\n",
      '    "notes.export": {\n      defaultRoles: ["owner"],\n      labelKey: "permission-export",\n    },\n  },\n});\n',
    );
    expect(declaredPermissions(source)).toEqual([
      "notes.manage",
      "notes.export",
    ]);
  });

  it("reads only the permissions object when other objects have quoted keys before and after it", () => {
    const source = moduleWith(`  labels: {
    "notes.label": "Label",
  },
  permissions: {
    "notes.manage": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-manage",
    },
  },
  limits: {
    "notes.daily": {
      max: 10,
    },
  },
`);
    expect(declaredPermissions(source)).toEqual(["notes.manage"]);
  });

  it("returns null when permissions is not an object literal", () => {
    expect(
      declaredPermissions(moduleWith("  permissions: PERMISSIONS,\n")),
    ).toBeNull();
  });
});
