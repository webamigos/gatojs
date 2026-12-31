import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";
import type { ModuleKey } from "@/extension-points.generated";
import {
  defineListExport,
  defineListSource,
  ListExportError,
  type ListExport,
} from "@/shared/lib/list/list-export";

vi.mock("@/shared/lib/prisma", () => {
  throw new Error("a definition must not load the database client");
});

interface Person {
  name: string;
  city: string | null;
}

const people = defineListSource<Person>({
  module: "organizations",
  groups: () => [
    { count: () => Promise.resolve(0), find: () => Promise.resolve([]) },
  ],
});

const auditEntries = defineListSource<Person>({
  module: "audit-logs" as string as ModuleKey,
  groups: () => [
    { count: () => Promise.resolve(0), find: () => Promise.resolve([]) },
  ],
});

const peopleExport: ListExport<Person> = {
  key: "organizations.members",
  source: people,
  permission: "organizations.view-members",
  columns: [
    { key: "name", type: "text", value: (person) => person.name },
    { key: "city", type: "text", value: (person) => person.city },
  ],
};

function refusal(change: Partial<ListExport<Person>>): unknown {
  try {
    defineListExport({ ...peopleExport, ...change });
  } catch (error) {
    return error;
  }
  return "accepted";
}

function expectRefusal(change: Partial<ListExport<Person>>, name: string) {
  const error = refusal(change);

  expect(error).toBeInstanceOf(ListExportError);
  expect((error as Error).message).toContain(name);
}

describe("a source of a list", () => {
  it("is returned with its module and its groups", () => {
    const groups = () =>
      [
        { count: () => Promise.resolve(1), find: () => Promise.resolve([]) },
      ] as const;

    const source = defineListSource<Person>({
      module: "organizations",
      groups,
    });

    expect(source.module).toBe("organizations");
    expect(source.groups).toBe(groups);
  });
});

describe("a definition of an export", () => {
  it("keeps the key, the source, the permission and the columns", () => {
    const definition = defineListExport(peopleExport);

    expect(definition.key).toBe("organizations.members");
    expect(definition.source).toBe(people);
    expect(definition.permission).toBe("organizations.view-members");
    expect(definition.columns.map((column) => column.key)).toEqual([
      "name",
      "city",
    ]);
  });

  it("has a limit of 10 000 rows when it names none", () => {
    expect(defineListExport(peopleExport).maxRows).toBe(10_000);
  });

  it.each([1, 10_001, 50_000])("may have a limit of %d rows", (maxRows) => {
    expect(defineListExport({ ...peopleExport, maxRows }).maxRows).toBe(
      maxRows,
    );
  });

  it.each([0, -1, 1.5, 50_001, Number.NaN, Number.POSITIVE_INFINITY])(
    "is refused with a limit of %d rows",
    (maxRows) => {
      expectRefusal({ maxRows }, "organizations.members");
    },
  );

  it("is refused without columns", () => {
    expectRefusal({ columns: [] }, "organizations.members");
  });

  it("is refused when two columns that are not neighbours have the same key", () => {
    expectRefusal(
      {
        columns: [
          { key: "name", type: "text", value: (person) => person.name },
          { key: "city", type: "text", value: (person) => person.city },
          { key: "name", type: "yes-no", value: () => true },
        ],
      },
      "organizations.members",
    );
  });

  it("may have one column", () => {
    const columns = [
      { key: "name", type: "text", value: () => "Anna" },
    ] as const;

    expect(defineListExport({ ...peopleExport, columns }).columns).toHaveLength(
      1,
    );
  });
});

describe("the key of an export", () => {
  it.each([
    "organizations",
    "organizations.",
    "organizations.Members",
    "organizations.all members",
    "organizations.all_members",
    "organizations..members",
    "organizations.members.active",
    "organizations.members-",
    "organizations.-members",
    "organizations/members",
    "organizations.members\n",
    " organizations.members",
  ])("is refused when it is %j, and the error names it", (key) => {
    expectRefusal({ key }, key);
  });

  it("is refused when it is empty", () => {
    expect(refusal({ key: "" })).toBeInstanceOf(ListExportError);
  });

  it.each([
    "users.members",
    "organization.members",
    "organizations-old.members",
    "members.organizations",
  ])("is refused when it is %s and the module is organizations", (key) => {
    expectRefusal({ key }, key);
  });

  it("may have dashes in both parts", () => {
    expect(
      defineListExport({
        ...peopleExport,
        key: "audit-logs.last-entries",
        source: auditEntries,
      }).key,
    ).toBe("audit-logs.last-entries");
  });

  test.prop([fc.stringMatching(/^[a-z][a-z0-9]{0,8}(?:-[a-z0-9]{1,8}){0,2}$/)])(
    "may have any name in lower case with dashes",
    (name) => {
      const key = `organizations.${name}`;

      expect(defineListExport({ ...peopleExport, key }).key).toBe(key);
    },
  );

  test.prop([fc.stringMatching(/^[a-z]{0,5}[A-Z _./]{1,5}[a-z]{0,5}$/)])(
    "is refused with any other character in the name",
    (name) => {
      expect(refusal({ key: `organizations.${name}` })).toBeInstanceOf(
        ListExportError,
      );
    },
  );
});

describe("the message of a refusal", () => {
  const name = {
    key: "name",
    type: "text",
    value: (person: Person) => person.name,
  } as const;

  it.each<[string, Partial<ListExport<Person>>, string]>([
    ["shows a right key", { key: "members" }, "organizations.my-list"],
    ["says that there are no columns", { columns: [] }, "has no columns"],
    [
      "says that a key of a column is repeated",
      { columns: [name, name] },
      "has two columns with the same key",
    ],
    [
      "says which limits are right",
      { maxRows: 0 },
      "a whole number from 1 to 50000",
    ],
  ])("%s", (_name, change, message) => {
    expectRefusal(change, message);
  });
});

describe("ListExportError", () => {
  it("is an error with its own name and the message", () => {
    const error = new ListExportError("customers.list has no columns");

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("ListExportError");
    expect(error.message).toBe("customers.list has no columns");
  });
});
