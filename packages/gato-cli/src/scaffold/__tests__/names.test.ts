import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fc, test } from "@fast-check/vitest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { removeTempDirs } from "../../__tests__/helpers.js";
import {
  camelCase,
  commandEventName,
  displayName,
  featureNameProblem,
  kebabNameProblem,
  modelNameProblem,
  pagePathProblem,
  pascalCase,
} from "../names.js";
import { readProjectFacts } from "../project.js";
import type { ProjectFacts } from "../types.js";
import { makeFixtureProject } from "./fixture-project.js";

let facts: ProjectFacts;

beforeAll(async () => {
  const projectDir = await makeFixtureProject();
  await mkdir(join(projectDir, "src/features/reports"), { recursive: true });
  facts = await readProjectFacts(projectDir);
});

afterAll(async () => {
  await removeTempDirs();
});

const RESERVED_IN_FIXTURE = new Set([
  "app",
  "core",
  "api-keys",
  "dashboard",
  "notes",
  "reports",
]);

const kebabName = fc
  .stringMatching(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/)
  .filter((name) => name.length >= 2 && name.length <= 50);

const unsafeCharacter = fc.constantFrom(
  "/",
  ".",
  "\\",
  '"',
  "'",
  "`",
  "$",
  " ",
  "\n",
);

const withUnsafeCharacter = fc
  .tuple(fc.string(), unsafeCharacter, fc.string())
  .map(([before, unsafe, after]) => `${before}${unsafe}${after}`);

describe("featureNameProblem for a new feature", () => {
  it("accepts a free kebab name", async () => {
    expect(await featureNameProblem("billing", facts, "new")).toBeNull();
  });

  it.each([
    "Notes",
    "n",
    "9lives",
    "notes-",
    "no--tes",
    "-notes",
    "a".repeat(51),
  ])("rejects the badly shaped name %j", async (name) => {
    expect(await featureNameProblem(name, facts, "new")).toBe(
      `Feature name "${name}": use lowercase letters, digits and single hyphens, start with a letter, 2 to 50 characters`,
    );
  });

  it("accepts names of exactly 2 and 50 characters", async () => {
    expect(await featureNameProblem("ab", facts, "new")).toBeNull();
    expect(await featureNameProblem("a".repeat(50), facts, "new")).toBeNull();
  });

  it("refuses the reserved name app", async () => {
    expect(await featureNameProblem("app", facts, "new")).toBe(
      'Feature name "app" is reserved',
    );
  });

  it("refuses the key of an installed GatoJS module", async () => {
    expect(await featureNameProblem("api-keys", facts, "new")).toBe(
      'Feature name "api-keys" belongs to the GatoJS module api-keys',
    );
  });

  it("refuses the core module key itself", async () => {
    expect(await featureNameProblem("core", facts, "new")).toBe(
      'Feature name "core" belongs to the GatoJS module core',
    );
  });

  it("refuses a feature folder owned by a GatoJS module's files", async () => {
    expect(await featureNameProblem("dashboard", facts, "new")).toBe(
      'Feature name "dashboard" belongs to the GatoJS module core',
    );
  });

  it("refuses an existing project module", async () => {
    expect(await featureNameProblem("notes", facts, "new")).toBe(
      "Feature notes already exists in projectModules",
    );
  });

  it("refuses a name whose folder already exists on disk", async () => {
    expect(await featureNameProblem("reports", facts, "new")).toBe(
      "Folder src/features/reports already exists",
    );
  });

  test.prop([kebabName.filter((name) => !RESERVED_IN_FIXTURE.has(name))])(
    "any free kebab name of 2 to 50 characters is accepted",
    async (name) => {
      expect(await featureNameProblem(name, facts, "new")).toBeNull();
    },
  );

  test.prop([withUnsafeCharacter])(
    "a name with a path, quote, template or whitespace character is refused",
    async (name) => {
      expect(await featureNameProblem(name, facts, "new")).not.toBeNull();
    },
  );

  test.prop([
    fc
      .stringMatching(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/)
      .filter((name) => name.length > 50),
  ])(
    "a well shaped name longer than 50 characters is refused",
    async (name) => {
      expect(await featureNameProblem(name, facts, "new")).toBe(
        `Feature name "${name}": use lowercase letters, digits and single hyphens, start with a letter, 2 to 50 characters`,
      );
    },
  );
});

describe("featureNameProblem for an existing feature", () => {
  it("accepts a project feature", async () => {
    expect(await featureNameProblem("notes", facts, "existing")).toBeNull();
  });

  it("refuses a name that is not a project feature and says how to create it", async () => {
    expect(await featureNameProblem("billing", facts, "existing")).toBe(
      "Feature billing is not a project feature; run: npm run gato -- new feature billing",
    );
  });

  it("refuses a GatoJS module key", async () => {
    expect(
      await featureNameProblem("api-keys", facts, "existing"),
    ).not.toBeNull();
  });

  test.prop([withUnsafeCharacter])(
    "a name with an unsafe character is refused",
    async (name) => {
      expect(await featureNameProblem(name, facts, "existing")).not.toBeNull();
    },
  );
});

describe("kebabNameProblem", () => {
  it("refuses a camelCase command name", () => {
    expect(kebabNameProblem("Command", "createNote")).toBe(
      'Command name "createNote": use lowercase letters, digits and single hyphens, start with a letter, 2 to 50 characters',
    );
  });

  it("accepts a kebab query name", () => {
    expect(kebabNameProblem("Query", "list-notes")).toBeNull();
  });

  it.each(["x", "list-", "list--notes", "1list", "a".repeat(51)])(
    "refuses the query name %j with the Query label",
    (name) => {
      expect(kebabNameProblem("Query", name)).toBe(
        `Query name "${name}": use lowercase letters, digits and single hyphens, start with a letter, 2 to 50 characters`,
      );
    },
  );

  test.prop([kebabName])(
    "any kebab name of 2 to 50 characters is accepted",
    (name) => {
      expect(kebabNameProblem("Command", name)).toBeNull();
    },
  );

  test.prop([withUnsafeCharacter])(
    "a name with an unsafe character is refused",
    (name) => {
      expect(kebabNameProblem("Command", name)).not.toBeNull();
    },
  );
});

describe("modelNameProblem", () => {
  it.each(["note", "N", "Api-Key", "9Note", `N${"a".repeat(50)}`])(
    "refuses the model name %j",
    (name) => {
      expect(modelNameProblem(name)).toBe(
        `Model name "${name}": start with a capital letter, then letters and digits, 2 to 50 characters`,
      );
    },
  );

  it.each(["Note", "ApiKey", "No", `N${"a".repeat(49)}`])(
    "accepts the model name %j",
    (name) => {
      expect(modelNameProblem(name)).toBeNull();
    },
  );

  test.prop([fc.stringMatching(/^[A-Z][A-Za-z0-9]{1,49}$/)])(
    "any capitalised alphanumeric name of 2 to 50 characters is accepted",
    (name) => {
      expect(modelNameProblem(name)).toBeNull();
    },
  );

  test.prop([withUnsafeCharacter])(
    "a name with an unsafe character is refused",
    (name) => {
      expect(modelNameProblem(name)).not.toBeNull();
    },
  );
});

describe("pagePathProblem", () => {
  it.each(["notes/[id]", "notes/archive", "notes", "time-off/[id]/edit"])(
    "accepts the page path %j",
    (path) => {
      expect(pagePathProblem(path)).toBeNull();
    },
  );

  it.each([
    "notes/../admin",
    "./notes",
    "/notes",
    "notes//x",
    "",
    "notes/[...slug]",
    "Notes",
    "notes/",
    "..",
    "notes/.",
    "notes\\x",
    "notes/[]",
  ])("refuses the page path %j", (path) => {
    expect(pagePathProblem(path)).toBe(
      `Page path "${path}": use segments of lowercase letters, digits and hyphens, or [param]`,
    );
  });

  const safeSegment = fc.stringMatching(/^[a-z0-9-]{1,12}$/);
  const unsafeSegment = fc.constantFrom("", ".", "..");

  test.prop([
    fc.array(safeSegment, { maxLength: 3 }),
    unsafeSegment,
    fc.array(safeSegment, { maxLength: 3 }),
  ])(
    "a path with an empty, . or .. segment anywhere is refused",
    (before, unsafe, after) => {
      expect(
        pagePathProblem([...before, unsafe, ...after].join("/")),
      ).not.toBeNull();
    },
  );

  test.prop([fc.array(safeSegment, { minLength: 1, maxLength: 4 })])(
    "an absolute path is refused",
    (segments) => {
      expect(pagePathProblem(`/${segments.join("/")}`)).not.toBeNull();
    },
  );
});

const kebabWords = fc
  .array(fc.stringMatching(/^[a-z]{2,8}$/), { minLength: 1, maxLength: 3 })
  .map((words) => ({
    kebab: words.join("-"),
    pascal: words
      .map((word) => word.slice(0, 1).toUpperCase() + word.slice(1))
      .join(""),
  }));

describe("commandEventName", () => {
  it.each([
    ["invoices", "create", "Invoice", "invoices.created"],
    ["invoices", "update", "Invoice", "invoices.updated"],
    ["invoices", "delete", "Invoice", "invoices.deleted"],
    ["invoices", "create", "LineItem", "invoices.line-item-created"],
    ["invoices", "update", "LineItem", "invoices.line-item-updated"],
    ["billing", "delete", "Invoice", "billing.invoice-deleted"],
    ["invoice", "create", "Invoice", "invoice.created"],
    ["boxes", "create", "Box", "boxes.created"],
    ["line-items", "delete", "LineItem", "line-items.deleted"],
    ["invoices", "create", "Invoices", "invoices.created"],
    ["invoices", "create", "InvoiceLine", "invoices.invoice-line-created"],
    ["invoice", "create", "Invoices", "invoice.invoices-created"],
  ] as const)("%s %s %s gives %s", (feature, kind, model, expected) => {
    expect(commandEventName({ feature, kind, model, event: undefined })).toBe(
      expected,
    );
  });

  it.each([
    ["custom", null],
    ["custom", "Invoice"],
    ["create", null],
  ] as const)(
    "gives %s with the model %s no event by default",
    (kind, model) => {
      expect(
        commandEventName({
          feature: "invoices",
          kind,
          model,
          event: undefined,
        }),
      ).toBeNull();
    },
  );

  it.each([
    ["custom", null],
    ["create", "Invoice"],
    ["update", "Invoice"],
    ["delete", "Invoice"],
  ] as const)("takes the given name for %s", (kind, model) => {
    expect(
      commandEventName({
        feature: "invoices",
        kind,
        model,
        event: "invoices.reminder-sent",
      }),
    ).toBe("invoices.reminder-sent");
  });

  test.prop([kebabWords, kebabWords])(
    "names the model unless the feature is the model or its plural",
    (feature, model) => {
      fc.pre(
        ![model.kebab, `${model.kebab}s`, `${model.kebab}es`].includes(
          feature.kebab,
        ),
      );
      expect(
        commandEventName({
          feature: feature.kebab,
          kind: "create",
          model: model.pascal,
          event: undefined,
        }),
      ).toBe(`${feature.kebab}.${model.kebab}-created`);
    },
  );

  test.prop([kebabWords, fc.constantFrom("", "s", "es")])(
    "drops the model when the feature is the model or its plural",
    (model, plural) => {
      expect(
        commandEventName({
          feature: `${model.kebab}${plural}`,
          kind: "create",
          model: model.pascal,
          event: undefined,
        }),
      ).toBe(`${model.kebab}${plural}.created`);
    },
  );
});

describe("case helpers", () => {
  it("camelCase joins kebab words", () => {
    expect(camelCase("list-notes")).toBe("listNotes");
    expect(camelCase("notes")).toBe("notes");
    expect(camelCase("get-api-key2")).toBe("getApiKey2");
  });

  it("pascalCase capitalises every kebab word", () => {
    expect(pascalCase("create-note")).toBe("CreateNote");
    expect(pascalCase("notes")).toBe("Notes");
  });

  it("displayName replaces hyphens with spaces and capitalises the first letter", () => {
    expect(displayName("time-off")).toBe("Time off");
    expect(displayName("notes")).toBe("Notes");
    expect(displayName("api-key-usage")).toBe("Api key usage");
  });
});
